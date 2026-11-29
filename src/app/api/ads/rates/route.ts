/**
 * GET /api/ads/rates?offset=N: one page of live listings with the ad rate each is promoted at and the rate
 * `adRate` gives it now (price, stored sales, copies listed now). Reads eBay and storage; writes nothing.
 */
import { sellClient, errorResponse } from "@/app/api/listing/refresh/shared";
import { blobBackend } from "@/lib/comps/store";
import { planAdRates } from "@/lib/ebay/adRates";
import { campaignAds, competingCopies, promotionOff } from "../shared";

export const maxDuration = 300;

export async function GET(request: Request) {
  const ebay = sellClient();
  if (ebay instanceof Response) return ebay;
  const off = promotionOff(ebay.config.promotionOn);
  if (off) return off;
  const offset = Math.max(0, Number(new URL(request.url).searchParams.get("offset")) || 0);
  try {
    // The first page reads every campaign; later pages of the same check reuse it.
    const ads = await campaignAds(ebay.client, offset === 0);
    const page = await planAdRates({ client: ebay.client, store: blobBackend(), competing: competingCopies }, ads, offset);
    return Response.json(page);
  } catch (err) {
    console.error("planning ad rates failed", err);
    return errorResponse(err);
  }
}
