import { describe, expect, it } from "vitest";
import type { Comparable } from "../ebay/types";
import type { PriceCheck } from "../pricing/priceCheck";
import { collectionAskRequest, comparisonCheck, revisionFromAnswer, reviewSales, type LiveListing } from "./review";

const sale = (id: string, value: number): Comparable => ({
  itemId: id,
  title: `Sale ${id}`,
  price: { value, currency: "CAD" },
  shippingCost: null,
  itemLocation: { country: null, postalCode: null },
  shippingDestination: null,
  condition: "Very Good",
  soldDate: "2026-11-01",
  quantitySold: 1,
  url: null,
});
const check = (sold: Comparable[], current: Comparable[] = []) => ({ soldItems: sold, currentItems: current }) as unknown as PriceCheck;
const live: LiveListing = {
  sku: "BC-123-A",
  title: "Genesis Wind & Wuthering CD (Disc: Near Mint / Inlay: Near Mint)",
  price: 18,
  aspects: { Artist: ["Genesis"], Genre: ["Rock", "Prog"] },
  imageUrls: ["https://i.ebayimg.com/front.jpg", "https://i.ebayimg.com/back.jpg"],
};
const asked = { note: "", answer: "", matching: [], basis: "estimate" as const, previousPrice: 15, questions: [], target: 20, price: 20, title: null, at: "" };

describe("reviewSales", () => {
  it("uses the CD's sold copies, then stored sales, then current listings", () => {
    expect(reviewSales(check([sale("a", 10)]), [sale("s", 9)]).basis).toBe("sold");
    expect(reviewSales(check([], [sale("c", 12)]), [sale("s", 9)]).basis).toBe("stored");
    expect(reviewSales(check([], [sale("c", 12)]), []).basis).toBe("listed");
    expect(reviewSales(undefined, [])).toEqual({ sales: [], basis: "none" });
  });
});

describe("collectionAskRequest", () => {
  it("sends the live listing, its photos back first, and keeps the first price across asks", () => {
    const body = collectionAskRequest(live, check([sale("a", 10)]), [], asked, "booklet included", []);
    expect(body.listing).toMatchObject({ sku: "BC-123-A", price: 18, previousPrice: 15 });
    expect(body.listing.aspects).toEqual([
      { name: "Artist", value: "Genesis" },
      { name: "Genre", value: "Rock" },
    ]);
    expect(body.photoUrls).toEqual(["https://i.ebayimg.com/back.jpg", "https://i.ebayimg.com/front.jpg"]);
    expect(body.sales).toHaveLength(1);
    expect(body.note).toBe("booklet included");
  });
});

describe("revisionFromAnswer", () => {
  it("only sends what differs from eBay", () => {
    expect(revisionFromAnswer(live, asked)).toEqual({ price: 20 });
    expect(revisionFromAnswer(live, { ...asked, price: 18 })).toBeNull();
    expect(revisionFromAnswer(live, { ...asked, price: null, title: "Genesis Wind & Wuthering CD Canada (Disc: Near Mint / Inlay: Near Mint)" })).toEqual({
      title: "Genesis Wind & Wuthering CD Canada (Disc: Near Mint / Inlay: Near Mint)",
    });
  });
});

describe("comparisonCheck", () => {
  it("shows stored sold copies when the CD has no sold ones of its own", () => {
    const own = check([sale("a", 10)]);
    expect(comparisonCheck(own, [sale("s", 9)])).toBe(own);
    expect(comparisonCheck(undefined, [sale("s", 9)])?.soldItems.map((s) => s.itemId)).toEqual(["s"]);
  });
});
