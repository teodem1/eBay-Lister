/**
 * Collection > "Review with Claude" (phone only).
 *   GET ?sku=&barcode=[&lite=1] : the CD's live eBay listing (by its SKU, else the only live `BC-<barcode>-` one),
 *     its eBay page url and its stored sold sales in the listing's grade (storage only, never a sold-comps lookup;
 *     `lite` skips the sales, for the edit sheet's "Open eBay listing" and title field).
 *     200 { listing, url, sales, savedAt } · 404 { error } when nothing is live · 502 eBay error
 *   POST { sku, expectedTitle, title?, price? } : puts the reviewed title and/or price on the live listing,
 *     nothing else (Best Offer kept at the listing's own share). 200 { status, sent | reason }.
 */
import { z } from "zod";
import { listingUrl } from "@/lib/ebay/config";
import { resolveSku, reviseLiveListing } from "@/lib/ebay/listingEdits";
import { readListing } from "@/lib/ebay/refreshListings";
import { TITLE_MAX } from "@/lib/listing/limits";
import { listingSales } from "@/lib/liveBatch/sales";
import { errorResponse, sellClient } from "../refresh/shared";
import { batchStore, refuseKeyHeader } from "@/app/api/batch/shared";

export async function GET(request: Request) {
  const refused = refuseKeyHeader(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const sku = params.get("sku")?.trim() || undefined;
  const barcode = params.get("barcode")?.trim() || undefined;
  const lite = params.get("lite") === "1";
  if ((!sku && !barcode) || (sku?.length ?? 0) > 100 || (barcode?.length ?? 0) > 20) {
    return Response.json({ error: "Provide a sku or a barcode." }, { status: 400 });
  }
  const ebay = sellClient();
  if (ebay instanceof Response) return ebay;
  try {
    const found = await resolveSku(ebay.client, { sku, barcode });
    if ("reason" in found) return Response.json({ error: found.reason }, { status: 404 });
    const listing = await readListing(ebay.client, found.sku);
    if (!listing) return Response.json({ error: "This listing is not live (it sold or ended)." }, { status: 404 });
    const url = listing.listingId ? listingUrl(ebay.config, listing.listingId) : undefined;
    if (lite) return Response.json({ listing, url, sales: [], savedAt: null });
    // Stored sales are a bonus: without a Blob store, or when it can't be read, Claude still gets the CD's own check.
    let stored: { sales: unknown[]; savedAt: string | null } = { sales: [], savedAt: null };
    const b = batchStore();
    if (!(b instanceof Response)) {
      try {
        stored = await listingSales(b, listing, listing.sellerCondition?.condition);
      } catch (err) {
        console.error("reading stored sales failed", err);
      }
    }
    return Response.json({ listing, url, sales: stored.sales, savedAt: stored.savedAt });
  } catch (err) {
    return errorResponse(err);
  }
}

const Body = z
  .object({
    sku: z.string().min(1).max(100),
    expectedTitle: z.string().max(200),
    title: z.string().min(1).max(TITLE_MAX).optional(),
    price: z.number().positive().max(100_000).optional(),
  })
  .refine((b) => b.title !== undefined || b.price !== undefined);

export async function POST(request: Request) {
  const refused = refuseKeyHeader(request);
  if (refused) return refused;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Send a title (up to 80 characters) or a price above 0." }, { status: 400 });
  const ebay = sellClient();
  if (ebay instanceof Response) return ebay;
  try {
    return Response.json(
      await reviseLiveListing(ebay.client, parsed.data, { bestOfferMinPercent: ebay.config.bestOfferMinPercent, currency: ebay.config.currency }),
    );
  } catch (err) {
    return errorResponse(err);
  }
}
