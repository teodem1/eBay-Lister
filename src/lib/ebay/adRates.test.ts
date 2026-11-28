import { describe, expect, it, vi } from "vitest";
import type { Backend } from "../comps/store";
import { applyAdRates, currentAds, planAdRates } from "./adRates";
import type { EbaySellClient } from "./sell";

const item = (sku: string, title: string) => ({ sku, product: { title, aspects: { Artist: ["A"], "Release Title": [title] } } });
const offer = (listingId: string, price: string) => ({ status: "PUBLISHED", listing: { listingId }, pricingSummary: { price: { value: price, currency: "CAD" } } });

function fakeClient(over: Partial<Record<keyof EbaySellClient, unknown>> = {}) {
  return {
    listInventoryItems: vi.fn(async () => ({ items: [item("S1", "Cheap"), item("S2", "Dear")], total: 2 })),
    getOffersRaw: vi.fn(async (sku: string) => [sku === "S1" ? offer("111111", "5") : offer("222222", "25")]),
    listCostPerSaleCampaigns: vi.fn(async () => [{ campaignId: "C11", campaignName: "eBay Lister - Standard 11.0%" }]),
    listCampaignAds: vi.fn(async () => [{ listingId: "111111", percent: 11 }]),
    updateAdRates: vi.fn(async () => ({})),
    promoteListing: vi.fn(async () => ({ campaignId: "C9" })),
    ...over,
  } as unknown as EbaySellClient;
}

describe("currentAds", () => {
  it("maps each promoted listing to its campaign and rate", async () => {
    expect(await currentAds(fakeClient())).toEqual({ "111111": { campaignId: "C11", percent: 11 } });
  });
});

describe("planAdRates", () => {
  it("proposes the per-listing rate from the live price, with no saved sales", async () => {
    const client = fakeClient();
    const empty: Backend = { read: async () => null, write: async () => {} };
    const competing = vi.fn(async () => []);
    const { rows } = await planAdRates({ client, store: empty, competing }, await currentAds(client));
    expect(rows.map((r) => [r.listingId, r.current, r.proposed])).toEqual([
      ["111111", 11, 3],
      ["222222", null, 9],
    ]);
    expect(rows[1].reason).toMatch(/no saved sales/);
    // No saved sales, so no Browse search is spent on interest.
    expect(competing).not.toHaveBeenCalled();
  });
});

describe("applyAdRates", () => {
  it("changes rates in the listing's campaign and promotes listings in none", async () => {
    const client = fakeClient({ updateAdRates: vi.fn(async () => ({})) });
    const out = await applyAdRates(
      client,
      [
        { listingId: "111111", percent: 3 },
        { listingId: "222222", percent: 9 },
      ],
      { "111111": { campaignId: "C11", percent: 11 } },
    );
    expect(client.updateAdRates).toHaveBeenCalledWith("C11", [{ listingId: "111111", percent: 3 }]);
    expect(client.promoteListing).toHaveBeenCalledWith("222222", 9);
    expect(out.every((r) => r.ok)).toBe(true);
  });

  it("reports what eBay refused", async () => {
    const client = fakeClient({ updateAdRates: vi.fn(async () => ({ "111111": "Bid too low" })) });
    const out = await applyAdRates(client, [{ listingId: "111111", percent: 3 }], { "111111": { campaignId: "C11", percent: 11 } });
    expect(out).toEqual([{ listingId: "111111", ok: false, error: "Bid too low" }]);
  });
});
