/** Shared by the ad-rate routes: how many other CDs are listed now for a live listing (Browse, no sold lookup). */
import { getEbayClient } from "@/lib/ebay";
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
