/**
 * POST /api/ads/apply {changes: [{listingId, percent}]} (phone only): puts each live listing at its new ad
 * rate, in the campaign it is in (or promotes it when it is in none). Only the ad rate changes.
 */
import { z } from "zod";
import { refuseKeyHeader } from "@/app/api/batch/shared";
import { sellClient, errorResponse } from "@/app/api/listing/refresh/shared";
import { applyAdRates } from "@/lib/ebay/adRates";
import { AD_RATE } from "@/lib/listing/adRate";
import { campaignAds, promotionOff } from "../shared";

export const maxDuration = 300;

const Body = z.object({
  changes: z.array(z.object({ listingId: z.string().regex(/^\d{6,20}$/), percent: z.number().min(AD_RATE.min).max(AD_RATE.max) })).min(1).max(2000),
});

export async function POST(request: Request) {
  const refused = refuseKeyHeader(request);
  if (refused) return refused;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: `Invalid ad rate changes (each rate ${AD_RATE.min}-${AD_RATE.max}%).` }, { status: 400 });
  }
  const ebay = sellClient();
  if (ebay instanceof Response) return ebay;
  const off = promotionOff(ebay.config.promotionOn);
  if (off) return off;
  try {
    const results = await applyAdRates(ebay.client, parsed.data.changes, await campaignAds(ebay.client, true));
    return Response.json({ results });
  } catch (err) {
    console.error("applying ad rates failed", err);
    return errorResponse(err);
  }
}
