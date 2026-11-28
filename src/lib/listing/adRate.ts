/**
 * Promoted Listings ad rate for one listing (seller, 2026-11-28). It used to be a flat 11% on every
 * listing, which on a $4 CD left $0.16 after fees, shipping and a $1.41 ad fee. Now the rate starts at
 * 9% and moves with the price, the interest in the CD and how many copies compete with it:
 *   - cheap CDs get a low rate (3% under $8): the ad fee is charged on price + shipping, so it eats a cheap sale;
 *   - high interest (sales come fast against the copies listed) or few competing copies need less ad;
 *   - low interest or a crowded search on a CD worth more can use more.
 * All the numbers are here, so this is the one place to tune them. Pure (no browser or server APIs),
 * so the listing screen, Auto, Sort a pile and the publish route share it.
 */
import { engagementLevel } from "../learning/outcomes";
import type { EngagementLevel } from "../liveBatch/types";
import type { PriceCheck } from "../pricing/priceCheck";

export const AD_RATE = {
  /** The usual rate, % of the sale (price + shipping). */
  base: 9,
  /** Under this price (CAD) the cheapest rate, whatever the interest (seller, 2026-11-28). */
  cheapestBelow: 8,
  cheapestRate: 3,
  /** From `cheapestBelow` up to this price, the low rate is used. */
  lowRateBelow: 15,
  lowRate: 5,
  /** Added for interest (copies listed now against the sales pace, as for learned prices). */
  interest: { high: -3, normal: 0, low: 2 } satisfies Record<EngagementLevel, number>,
  /** Few other copies listed: buyers find this one anyway. */
  fewCopies: { atMost: 1, change: -2 },
  /** A crowded search: more ad to be seen. */
  manyCopies: { atLeast: 15, change: 1 },
  /** eBay's lowest accepted rate: every listing is promoted at least this much. */
  min: 2,
  max: 12,
} as const;

export interface AdRate {
  /** % of the sale (2-12). */
  percent: number;
  /** Short reason for the seller, e.g. "$22, high interest, 2 copies listed". */
  reason: string;
}

/** What the rate is worked out from. `check` is the CD's price check, when there is one. */
export function adRate(price: number | undefined, check?: Pick<PriceCheck, "soldItems" | "currentItems"> | null): AdRate {
  if (price === undefined || !Number.isFinite(price) || price <= 0) return { percent: AD_RATE.base, reason: "usual rate" };
  const money = `$${price % 1 ? price.toFixed(2) : price}`;
  if (price < AD_RATE.cheapestBelow) return { percent: AD_RATE.cheapestRate, reason: `${money}, a very cheap CD: lowest rate` };

  const cheap = price < AD_RATE.lowRateBelow;
  let percent: number = cheap ? AD_RATE.lowRate : AD_RATE.base;
  const parts = [cheap ? `${money}, a cheap CD` : money];

  if (check) {
    const listed = check.currentItems?.length ?? 0;
    const level = engagementLevel(check.soldItems ?? [], new Date().toISOString(), listed);
    // Low interest only earns more ad on a CD worth it.
    const interest = level === "low" && cheap ? 0 : AD_RATE.interest[level];
    percent += interest;
    parts.push(`${level} interest`);
    if (listed <= AD_RATE.fewCopies.atMost) percent += AD_RATE.fewCopies.change;
    else if (listed >= AD_RATE.manyCopies.atLeast) percent += AD_RATE.manyCopies.change;
    parts.push(listed === 0 ? "no other copy listed" : `${listed} ${listed === 1 ? "copy" : "copies"} listed`);
  }

  percent = Math.min(AD_RATE.max, Math.max(AD_RATE.min, percent));
  return { percent, reason: parts.join(", ") };
}
