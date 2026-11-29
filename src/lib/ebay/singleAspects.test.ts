import { describe, expect, it } from "vitest";
import { withSingleValueAspects } from "./singleAspects";

describe("withSingleValueAspects", () => {
  it("joins two record labels into one value", () => {
    expect(withSingleValueAspects({ "Record Label": ["BMG", "RCA Victor"] })).toEqual({ "Record Label": ["BMG / RCA Victor"] });
  });

  it("keeps the first value when the joined one is too long for eBay", () => {
    const long = "A".repeat(40);
    expect(withSingleValueAspects({ "record label": [long, "B".repeat(40)] })).toEqual({ "record label": [long] });
  });

  it("leaves multi-value specifics and single values alone", () => {
    const a = { Genre: ["Rock", "Pop"], "Record Label": ["BMG"], Features: ["Remastered", "Booklet"] };
    expect(withSingleValueAspects(a)).toEqual(a);
  });

  it("drops duplicate and blank values", () => {
    expect(withSingleValueAspects({ "Release Year": ["1991", " 1991 ", ""] })).toEqual({ "Release Year": ["1991"] });
  });
});
