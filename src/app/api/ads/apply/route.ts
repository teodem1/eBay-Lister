/**
 * POST /api/ads/apply {changes: [{listingId, percent}]} (phone only): puts each live listing at its new ad
 * rate, in the campaign it is in (or promotes it when it is in none). Only the ad rate changes.
 */
import { z } from "zod";
import { refuseKeyHeader } from "@/app/api/batch/shared";
import { sellClient, errorResponse } from "@/app/api/listing/refresh/shared";
import { applyAdRates, currentAds } from "@/lib/ebay/adRates";

export const maxDuration = 300;

const Body = z.object({
  changes: z.array(z.object({ listingId: z.string().regex(/^\d{6,20}$/), percent: z.number().min(2).max(100) })).min(1).max(2000),
});

export async function POST(request: Request) {
  const refused = refuseKeyHeader(request);
  if (refused) return refused;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid ad rate changes." }, { status: 400 });
  const ebay = sellClient();
  if (ebay instanceof Response) return ebay;
  try {
    const results = await applyAdRates(ebay.client, parsed.data.changes, await currentAds(ebay.client));
    return Response.json({ results });
  } catch (err) {
    console.error("applying ad rates failed", err);
    return errorResponse(err);
  }
}
