/**
 * GET /api/buyer-messages (phone only): the buyer message settings and the latest messaged orders.
 * PUT /api/buyer-messages {on, subject, text} (phone only): saves them.
 */
import { z } from "zod";
import { BODY_MAX, recentEntries, savedSettings, SUBJECT_MAX } from "@/lib/buyerMessages/messages";
import { readMessageSettings, readSentLog, updateMessageSettings } from "@/lib/buyerMessages/store";
import { messageStore, refuseKeyHeader } from "./shared";

const Body = z.object({
  on: z.boolean(),
  subject: z.string().trim().min(1).max(SUBJECT_MAX),
  text: z.string().trim().min(1).max(BODY_MAX),
});

function storageError(err: unknown): Response {
  console.error("buyer message storage failed", err);
  return Response.json({ error: "Buyer message records could not be read or written." }, { status: 502 });
}

export async function GET(request: Request) {
  const refused = refuseKeyHeader(request);
  if (refused) return refused;
  const b = messageStore();
  if (b instanceof Response) return b;
  try {
    const [settings, log] = await Promise.all([readMessageSettings(b), readSentLog(b)]);
    return Response.json({ settings, recent: recentEntries(log), scheduled: !!process.env.CRON_SECRET });
  } catch (err) {
    return storageError(err);
  }
}

export async function PUT(request: Request) {
  const refused = refuseKeyHeader(request);
  if (refused) return refused;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: `Give a subject (up to ${SUBJECT_MAX} characters) and a message (up to ${BODY_MAX}).` }, { status: 400 });
  }
  const b = messageStore();
  if (b instanceof Response) return b;
  try {
    const now = new Date();
    const settings = await updateMessageSettings(b, (cur) => savedSettings(cur, parsed.data, now));
    return Response.json({ settings });
  } catch (err) {
    return storageError(err);
  }
}
