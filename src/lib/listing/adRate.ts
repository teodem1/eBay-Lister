/**
 * Promoted Listings ad rate for one listing (seller, 2026-11-28). It used to be a flat 11% on every
 * listing, which on a $4 CD left $0.16 after fees, shipping and a $1.41 ad fee. Now the rate starts at
 * 9% and moves, always between 5% and 11% (seller, 2026-11-28), with the price, the interest in the CD and how many copies compete with it:
 *   - cheaper CDs get less: the ad fee is charged on price + shipping, so it eats a cheap sale;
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
  /** Added by price (CAD): the first band the price is under. */
  price: [
    { under: 8, change: -3, label: "a very cheap CD" },
    { under: 15, change: -2, label: "a cheap CD" },
    { under: 30, change: 0, label: "" },
    { under: Infinity, change: 1, label: "worth more" },
  ],
  /** Added for interest (copies listed now against the sales pace, as for learned prices). */
  interest: { high: -2, normal: 0, low: 2 } satisfies Record<EngagementLevel, number>,
  /** Low interest adds only this much under `cheapUnder`, so a cheap CD's ad fee stays small. */
  lowInterestCheap: 1,
  cheapUnder: 15,
  /** Few other copies listed: buyers find this one anyway. */
  fewCopies: { atMost: 1, change: -1 },
  /** A crowded search: more ad to be seen. */
  manyCopies: { atLeast: 15, change: 1 },
  /** Every listing is promoted within this range (seller, 2026-11-28). */
  min: 5,
  max: 11,
} as const;

export interface AdRate {
  /** % of the sale (5-11). */
  percent: number;
  /** Short reason for the seller, e.g. "$22, high interest, 2 copies listed". */
  reason: string;
}

/**
 * What interest is read from: the check's own `interest` when it has one (worked out by the price check from CD sales
 * and listings in any grade, at the time of the check), else its sales and listings, with the sales pace counted up to
 * `savedAt` (when they were looked up; now when unknown). The same measure the Ad rates screen and learning use.
 */
export type InterestSource = Pick<PriceCheck, "soldItems" | "currentItems"> & Pick<Partial<PriceCheck>, "interest"> & { savedAt?: string | null };

function interestOf(check: InterestSource): { level: EngagementLevel; listed: number } {
  if (check.interest) return check.interest;
  const listed = check.currentItems?.length ?? 0;
  return { level: engagementLevel(check.soldItems ?? [], check.savedAt ?? new Date().toISOString(), listed), listed };
}

/** What the rate is worked out from. `check` is the CD's price check, when there is one. */
export function adRate(price: number | undefined, check?: InterestSource | null): AdRate {
  if (price === undefined || !Number.isFinite(price) || price <= 0) return { percent: AD_RATE.base, reason: "usual rate" };
  const money = `$${price % 1 ? price.toFixed(2) : price}`;
  const band = AD_RATE.price.find((b) => price < b.under)!;
  let percent: number = AD_RATE.base + band.change;
  const parts = [band.label ? `${money}, ${band.label}` : money];

  if (check) {
    const { level, listed } = interestOf(check);
    percent += level === "low" && price < AD_RATE.cheapUnder ? AD_RATE.lowInterestCheap : AD_RATE.interest[level];
    parts.push(`${level} interest`);
    if (listed <= AD_RATE.fewCopies.atMost) percent += AD_RATE.fewCopies.change;
    else if (listed >= AD_RATE.manyCopies.atLeast) percent += AD_RATE.manyCopies.change;
    parts.push(listed === 0 ? "no other copy listed" : `${listed} ${listed === 1 ? "copy" : "copies"} listed`);
  }

  percent = Math.min(AD_RATE.max, Math.max(AD_RATE.min, percent));
  return { percent, reason: parts.join(", ") };
}
