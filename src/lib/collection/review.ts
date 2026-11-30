/**
 * Collection > "Review with Claude": Ask Claude about a CD's live eBay listing, the same way the Review tab
 * does for an Auto listing. Pure helpers (no browser APIs), tested on their own.
 */
import type { LiveDetail } from "../ebay/refreshListings";
import type { Comparable } from "../ebay/types";
import type { PriceCheck } from "../pricing/priceCheck";
import type { CollectionItem } from "./collection";

/** The live listing as GET /api/listing/live sends it. */
export type LiveListing = Pick<LiveDetail, "sku" | "listingId" | "title" | "price" | "aspects" | "imageUrls" | "sellerCondition">;

type Asked = NonNullable<CollectionItem["asked"]>;

/**
 * The sales Claude weighs: the CD's own saved check (sold copies, else what was listed), else the sales
 * stored for this listing when it was priced. Never a new lookup.
 */
export function reviewSales(check: PriceCheck | undefined, stored: Comparable[]): { sales: Comparable[]; basis: "sold" | "listed" | "stored" | "none" } {
  if (check?.soldItems.length) return { sales: check.soldItems, basis: "sold" };
  if (stored.length) return { sales: stored, basis: "stored" };
  if (check?.currentItems.length) return { sales: check.currentItems, basis: "listed" };
  return { sales: [], basis: "none" };
}

/** The check the sales strip shows: the CD's own, or one holding only the stored sold copies. */
export function comparisonCheck(check: PriceCheck | undefined, stored: Comparable[]): PriceCheck | undefined {
  const { sales, basis } = reviewSales(check, stored);
  if (basis !== "stored") return check;
  return { current: null, sold: null, currentItems: [], soldItems: sales, unavailable: {}, keywords: check?.keywords ?? "" };
}

/** What "Ask Claude" posts to /api/listing/ask for a Collection CD's live listing. */
export function collectionAskRequest(
  live: LiveListing,
  check: PriceCheck | undefined,
  stored: Comparable[],
  asked: Asked | undefined,
  note: string,
  photos: { mediaType: string; data: string }[],
) {
  const { sales, basis } = reviewSales(check, stored);
  const evidence =
    basis === "sold"
      ? `Price check saved on the phone: ${sales.length} sold copies.`
      : basis === "stored"
        ? `Sold copies stored when this CD was priced: ${sales.length}.`
        : basis === "listed"
          ? "No sold copies: the sales below are current asking prices."
          : "No sales are saved for this CD.";
  return {
    listing: {
      sku: live.sku,
      title: live.title,
      price: live.price!,
      aspects: Object.entries(live.aspects)
        .flatMap(([name, values]) => values.slice(0, 1).map((value) => ({ name, value })))
        .slice(0, 80),
      evidence,
      previousPrice: asked?.previousPrice ?? undefined,
    },
    sales: sales.slice(0, 200).map((c) => ({ itemId: c.itemId, title: c.title, price: c.price, soldDate: c.soldDate, condition: c.condition })),
    // Back cover and extras first: they show the pressing; the front cover is last.
    photoUrls: [...live.imageUrls.slice(1), ...live.imageUrls.slice(0, 1)].filter((u) => /^https:\/\/\S+$/.test(u)).slice(0, 4),
    note,
    photos,
  };
}

/** What "Update eBay" would change: Claude's price and title, only where they differ from the live listing. */
export function revisionFromAnswer(live: LiveListing, asked: Asked): { title?: string; price?: number } | null {
  const out: { title?: string; price?: number } = {};
  if (asked.price !== null && (live.price === undefined || Math.abs(asked.price - live.price) >= 0.005)) out.price = asked.price;
  if (asked.title !== null && asked.title !== live.title) out.title = asked.title;
  return out.title !== undefined || out.price !== undefined ? out : null;
}
