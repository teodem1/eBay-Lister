/**
 * The combined-shipping line the seller wants at the very top of every listing description,
 * so a buyer sees at once that several CDs ship together. Added by code (never left to
 * Claude), so new, revised and rewritten listings all carry it exactly once.
 */
export const COMBINED_SHIPPING_TEXT =
  "Interested in several CDs? Shipping can be combined (following shipping company's package limitations)";

export const COMBINED_SHIPPING_HTML = `<p><strong>${COMBINED_SHIPPING_TEXT.replace("'", "&#39;")}</strong></p>`;

/** A paragraph (any markup inside) that holds the line, as this app or an earlier run put it. */
const NOTE_PARAGRAPH = /<p[^>]*>(?:(?!<\/p>)[\s\S])*?Interested in several CDs\?\s*Shipping can be combined(?:(?!<\/p>)[\s\S])*?<\/p>\s*/gi;

/** True when the description already starts with the line. */
export function hasCombinedShippingNote(html: string): boolean {
  return html.trimStart().startsWith(COMBINED_SHIPPING_HTML);
}

/** The description with the line first, and no other copy of it further down. */
export function withCombinedShippingNote(html: string): string {
  const rest = html.replace(NOTE_PARAGRAPH, "").trim();
  return rest ? `${COMBINED_SHIPPING_HTML}\n${rest}` : COMBINED_SHIPPING_HTML;
}
