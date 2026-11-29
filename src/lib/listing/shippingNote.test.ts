import { describe, expect, it } from "vitest";
import { COMBINED_SHIPPING_HTML, hasCombinedShippingNote, withCombinedShippingNote } from "./shippingNote";

describe("withCombinedShippingNote", () => {
  const body = "<p>Genesis Wind &amp; Wuthering CD.</p>\n<h2>Shipping</h2><p>Ships to Canada and the US.</p>";

  it("puts the line first", () => {
    const out = withCombinedShippingNote(body);
    expect(out.startsWith(COMBINED_SHIPPING_HTML)).toBe(true);
    expect(out).toContain(body);
    expect(COMBINED_SHIPPING_HTML).toContain("Interested in several CDs? Shipping can be combined (following shipping company&#39;s package limitations)");
  });

  it("is idempotent and moves a copy lower down to the top", () => {
    const once = withCombinedShippingNote(body);
    expect(withCombinedShippingNote(once)).toBe(once);
    const moved = withCombinedShippingNote(`${body}\n<p>Interested in several CDs? Shipping can be combined (following shipping company's package limitations)</p>`);
    expect(moved).toBe(once);
    expect(hasCombinedShippingNote(once)).toBe(true);
    expect(hasCombinedShippingNote(body)).toBe(false);
  });

  it("handles an empty description", () => {
    expect(withCombinedShippingNote("")).toBe(COMBINED_SHIPPING_HTML);
  });
});
