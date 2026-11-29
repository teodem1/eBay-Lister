/**
 * Ad rates for listings already live (seller, 2026-11-28): each one gets the rate `adRate` gives a new
 * listing, from its live price, the stored sales (Blob, never a sold-comps lookup) and the copies listed on
 * eBay now (Browse). Nothing else on the listing changes; only its Promoted Listings ad rate.
 *
 * 1. planAdRates: one page of live listings with their current and proposed rate. Writes nothing.
 * 2. applyAdRates: changes the rate in the campaign the listing is in, or promotes a listing that is in none.
 */
import type { Backend } from "../comps/store";
import { adRate } from "../listing/adRate";
import { listingSales } from "../liveBatch/sales";
import { listLiveListings } from "./refreshListings";
import type { EbaySellClient } from "./sell";
import type { Comparable } from "./types";

export interface AdRateRow {
  sku: string;
  listingId: string;
  title: string;
  price?: number;
  imageUrl?: string;
  /** The rate it is promoted at now; null when it is in no campaign. */
  current: number | null;
  proposed: number;
  reason: string;
}

/** Where each live listing is promoted now: listing id -> campaign and rate. */
export async function currentAds(client: EbaySellClient): Promise<Record<string, { campaignId: string; percent: number }>> {
  const out: Record<string, { campaignId: string; percent: number }> = {};
  for (const c of await client.listCostPerSaleCampaigns()) {
    for (const ad of await client.listCampaignAds(c.campaignId)) out[ad.listingId] = { campaignId: c.campaignId, percent: ad.percent };
  }
  return out;
}

export interface PlanDeps {
  client: EbaySellClient;
  store: Backend | null;
  /** Other CDs listed now for this listing (Browse), its own copy left out. */
  competing: (live: { listingId: string; barcode?: string; query: string }) => Promise<Comparable[]>;
}

/** One page of live listings with the rate each has and the rate it should have. */
export async function planAdRates(
  deps: PlanDeps,
  ads: Record<string, { campaignId: string; percent: number }>,
  offset = 0,
  limit = 25,
): Promise<{ rows: AdRateRow[]; total: number; nextOffset?: number }> {
  const page = await listLiveListings(deps.client, offset, limit);
  const rows: AdRateRow[] = [];
  const live = page.listings.filter((l) => l.listingId);
  for (let i = 0; i < live.length; i += 5) {
    const found = await Promise.all(
      live.slice(i, i + 5).map(async (l) => {
        const listingId = l.listingId!;
        const stored = deps.store ? await listingSales(deps.store, l).catch(() => null) : null;
        const sold = stored?.cds ?? [];
        let rate;
        if (sold.length) {
          const others = await deps.competing({ listingId, barcode: l.barcode, query: l.query }).catch(() => null);
          rate = others ? adRate(l.price, { soldItems: sold, currentItems: others, savedAt: stored?.savedAt }) : adRate(l.price);
        } else {
          // No stored sales: interest can't be measured, so the price alone decides.
          const r = adRate(l.price);
          rate = { ...r, reason: `${r.reason} (no saved sales)` };
        }
        return {
          sku: l.sku,
          listingId,
          title: l.title,
          price: l.price,
          imageUrl: l.imageUrl,
          current: ads[listingId]?.percent ?? null,
          proposed: rate.percent,
          reason: rate.reason,
        } satisfies AdRateRow;
      }),
    );
    rows.push(...found);
  }
  return { rows, total: page.total, nextOffset: page.nextOffset };
}

export type AdChangeResult = { listingId: string; ok: true; percent: number } | { listingId: string; ok: false; error: string };

/** Puts each listing at its new rate: changed in its campaign, or promoted when it is in none. */
export async function applyAdRates(
  client: EbaySellClient,
  changes: { listingId: string; percent: number }[],
  ads: Record<string, { campaignId: string; percent: number }>,
): Promise<AdChangeResult[]> {
  const results: AdChangeResult[] = [];
  const byCampaign = new Map<string, { listingId: string; percent: number }[]>();
  const loose: { listingId: string; percent: number }[] = [];
  for (const c of changes) {
    const at = ads[c.listingId];
    if (at) byCampaign.set(at.campaignId, [...(byCampaign.get(at.campaignId) ?? []), c]);
    else loose.push(c);
  }
  for (const [campaignId, list] of byCampaign) {
    try {
      const failed = await client.updateAdRates(campaignId, list);
      for (const c of list) {
        results.push(failed[c.listingId] ? { listingId: c.listingId, ok: false, error: failed[c.listingId] } : { listingId: c.listingId, ok: true, percent: c.percent });
      }
    } catch (err) {
      for (const c of list) results.push({ listingId: c.listingId, ok: false, error: (err as Error).message });
    }
  }
  for (const c of loose) {
    try {
      await client.promoteListing(c.listingId, c.percent);
      results.push({ listingId: c.listingId, ok: true, percent: c.percent });
    } catch (err) {
      results.push({ listingId: c.listingId, ok: false, error: (err as Error).message });
    }
  }
  return results;
}
