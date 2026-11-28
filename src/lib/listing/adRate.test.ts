import { describe, expect, it } from "vitest";
import type { Comparable } from "../ebay/types";
import { AD_RATE, adRate } from "./adRate";

const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const items = (n: number, soldDaysApart?: number) =>
  Array.from({ length: n }, (_, i) => ({ soldDate: soldDaysApart === undefined ? null : day(i * soldDaysApart) }) as Comparable);

describe("adRate", () => {
  it("uses the 9% base when nothing else is known", () => {
    expect(AD_RATE.base).toBe(9);
    expect(adRate(22).percent).toBe(9);
    expect(adRate(undefined).percent).toBe(9);
  });

  it("does not promote a cheap CD", () => {
    const r = adRate(4);
    expect(r.percent).toBe(0);
    expect(r.reason).toMatch(/too cheap/);
  });

  it("uses the low rate under $15", () => {
    expect(adRate(10).percent).toBe(5);
  });

  it("lowers the rate for high interest and few copies", () => {
    // 10 sales in about 90 days, 1 copy listed: high interest, few copies -> 9 - 3 - 2
    const r = adRate(25, { soldItems: items(10, 10), currentItems: items(1) });
    expect(r.percent).toBe(4);
    expect(r.reason).toBe("$25, high interest, 1 copy listed");
  });

  it("raises it for a crowded, low-interest CD worth more", () => {
    // 1 sale in a year, 20 copies listed -> 9 + 2 + 1
    const r = adRate(40, { soldItems: items(1, 0).map(() => ({ soldDate: day(300) }) as Comparable), currentItems: items(20) });
    expect(r.percent).toBe(12);
  });

  it("does not add ad for low interest on a cheap CD", () => {
    const r = adRate(12, { soldItems: [], currentItems: items(8) });
    expect(r.percent).toBe(5);
  });

  it("drops the ad when the rate falls under eBay's 2%", () => {
    // $10 low rate 5, high interest -3, no other copy -2 = 0
    const r = adRate(10, { soldItems: items(6, 5), currentItems: [] });
    expect(r.percent).toBe(0);
    expect(r.reason).toMatch(/no ad needed/);
  });
});
