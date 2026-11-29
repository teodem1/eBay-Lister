/** Shared by the ad-rate routes: how many other CDs are listed now for a live listing (Browse, no sold lookup). */
import { getEbayClient } from "@/lib/ebay";
import { currentAds } from "@/lib/ebay/adRates";
import type { EbaySellClient } from "@/lib/ebay/sell";
import { findCurrentListings } from "@/lib/ebay/comparables";
import { onlyCds, searchName } from "@/lib/pricing/version";

export async function competingCopies(live: { listingId: string; barcode?: string; query: string }) {
  const ebay = getEbayClient();
  const digits = (live.barcode ?? "").replace(/\D/g, "");
  const { items } = await findCurrentListings(ebay, {
    gtin: digits.length >= 8 && digits.length <= 14 ? digits : undefined,
    keywords: searchName(live.query),
    limit: 200,
    destinationCountry: ebay.config.marketplaceId.replace(/^EBAY_/, ""),
  });
  // Browse item ids are "v1|<listing id>|0": the seller's own copy doesn't compete with itself.
  return onlyCds(items, live.query).filter((i) => !i.itemId.split("|").includes(live.listingId));
}

/** When EBAY_PROMOTED_PERCENT is off, nothing is promoted or re-rated (409 with the reason). */
export function promotionOff(promotionOn: boolean): Response | null {
  return promotionOn
    ? null
    : Response.json({ error: "Promotion is off (EBAY_PROMOTED_PERCENT), so ad rates are left as they are." }, { status: 409 });
}

const ADS_FOR_MS = 2 * 60_000;
let cached: { at: number; ads: Awaited<ReturnType<typeof currentAds>> } | null = null;

/**
 * Every campaign's ads, read once for a whole "Check ad rates" (all pages within 2 minutes reuse it, when the same
 * server instance answers). `fresh` reads them again, as applying does.
 */
export async function campaignAds(client: EbaySellClient, fresh = false, now = Date.now()) {
  if (!fresh && cached && now - cached.at < ADS_FOR_MS) return cached.ads;
  const ads = await currentAds(client);
  cached = { at: now, ads };
  return ads;
}
