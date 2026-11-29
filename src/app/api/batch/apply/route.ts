/**
 * POST /api/batch/apply {skus, acceptPending} (phone only; src/proxy.ts refuses the key header):
 * applies the chosen open or Review proposals one by one and records each outcome.
 */
import { z } from "zod";
import { errorResponse, sellClient } from "@/app/api/listing/refresh/shared";
import { applyProposal } from "@/lib/liveBatch/apply";
import { updateIndex, updateProposals } from "@/lib/liveBatch/store";
import { isPending, type ApplyOutcome, type Proposal } from "@/lib/liveBatch/types";

/** A send older than this is taken as dropped (the function timed out), so the proposal can be sent again. */
const SENDING_MS = 5 * 60_000;
import { batchStore, storageError, refuseKeyHeader } from "../shared";

const Body = z.object({ skus: z.array(z.string().min(1).max(100)).min(1).max(50), acceptPending: z.array(z.string().max(100)).max(50) });

export async function POST(request: Request) {
  const refused = refuseKeyHeader(request);
  if (refused) return refused;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose the proposals to send." }, { status: 400 });
  const b = batchStore();
  if (b instanceof Response) return b;
  const ebay = sellClient();
  if (ebay instanceof Response) return ebay;
  const results: ApplyOutcome[] = [];
  try {
    for (const sku of parsed.data.skus) {
      // Claimed first (a conditional write), so a double tap or a retry while this one is sending skips it
      // instead of re-reading a listing this request just changed and marking it stale.
      const claimedAt = new Date();
      let p: Proposal | undefined;
      await updateProposals(b, claimedAt, (all) => {
        const cur = all[sku];
        const busy = cur?.sendingAt && claimedAt.getTime() - new Date(cur.sendingAt).getTime() < SENDING_MS;
        if (!cur || !isPending(cur.status) || busy) return (p = undefined);
        p = { ...cur, sendingAt: claimedAt.toISOString() };
        return { ...all, [sku]: p };
      });
      if (!p) {
        results.push({ sku, status: "skipped", result: { text: "skipped", price: "skipped", reason: "No open proposal for this listing (or it is being sent)." } });
        continue;
      }
      const claimed = p;
      let outcome;
      try {
        outcome = await applyProposal(ebay.client, claimed, parsed.data.acceptPending.includes(sku), {
          bestOfferMinPercent: ebay.config.bestOfferMinPercent,
          currency: ebay.config.currency,
        });
      } catch (err) {
        await updateProposals(b, new Date(), (all) => (all[sku] ? { ...all, [sku]: { ...all[sku], sendingAt: undefined } } : undefined)).catch(() => {});
        return errorResponse(err);
      }
      // Saved on the files as stored now, so proposals a session saved meanwhile are kept.
      const now = new Date();
      const done: Proposal = { ...claimed, sendingAt: undefined, status: outcome.status, result: outcome.result, doneAt: now.toISOString() };
      await updateProposals(b, now, (all) => ({ ...all, [sku]: done }));
      await updateIndex(b, (index) => ({ ...index, [sku]: { status: outcome.status, runId: claimed.runId, updatedAt: now.toISOString() } }));
      results.push({ sku, status: outcome.status, result: outcome.result, ...(outcome.sent && { sent: outcome.sent }) });
    }
    return Response.json({ results });
  } catch (err) {
    return storageError(err);
  }
}
