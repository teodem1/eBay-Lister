import { describe, expect, it } from "vitest";
import type { Comparable } from "../ebay/types";
import { AD_RATE, adRate } from "./adRate";

const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const items = (n: number, soldDaysApart?: number) =>
  Array.from({ length: n }, (_, i) => ({ soldDate: soldDaysApart === undefined ? null : day(i * soldDaysApart) }) as Comparable);
const slowSale = [{ soldDate: day(300) } as Comparable];

describe("adRate", () => {
  it("uses the 9% base when nothing else is known", () => {
    expect(AD_RATE.base).toBe(9);
    expect(adRate(22).percent).toBe(9);
    expect(adRate(undefined).percent).toBe(9);
  });

  it("goes lower for cheaper CDs and a little higher for dearer ones", () => {
    expect(adRate(4).percent).toBe(6);
    expect(adRate(10).percent).toBe(7);
    expect(adRate(40).percent).toBe(10);
  });

  it("lowers the rate for high interest and few copies, never under 5%", () => {
    // 10 sales in about 90 days, 1 copy listed: 9 - 2 - 1
    const r = adRate(25, { soldItems: items(10, 10), currentItems: items(1) });
    expect(r.percent).toBe(6);
    expect(r.reason).toBe("$25, high interest, 1 copy listed");
    // $4: 9 - 3 - 2 - 1 = 3 -> 5
    expect(adRate(4, { soldItems: items(6, 5), currentItems: [] }).percent).toBe(5);
  });

  it("raises it for a crowded, low-interest CD worth more, never over 11%", () => {
    // 9 + 1 + 2 + 1 = 13 -> 11
    expect(adRate(40, { soldItems: slowSale, currentItems: items(20) }).percent).toBe(11);
  });

  it("uses the check's own interest (any grade, as of the check) over its graded copies", () => {
    // Graded copies alone would read low interest, crowded; the check says high interest, 1 copy: 9 - 2 - 1
    const check = { soldItems: [], currentItems: items(20), interest: { level: "high" as const, listed: 1 } };
    expect(adRate(25, check).percent).toBe(6);
  });

  it("counts the sales pace up to when the sales were saved, not today", () => {
    // 10 sales over 90 days, saved 200 days ago: paced to the save it is high interest.
    const old = (n: number) => new Date(Date.now() - (200 + n) * 86_400_000).toISOString();
    const sold = Array.from({ length: 10 }, (_, i) => ({ soldDate: old(i * 10) }) as Comparable);
    expect(adRate(25, { soldItems: sold, currentItems: items(6), savedAt: old(0) }).reason).toContain("high interest");
    expect(adRate(25, { soldItems: sold, currentItems: items(6) }).reason).not.toContain("high interest");
  });

  it("adds less for low interest on a cheap CD", () => {
    // 9 - 2 + 1 = 8
    expect(adRate(12, { soldItems: [], currentItems: items(8) }).percent).toBe(8);
  });
});
