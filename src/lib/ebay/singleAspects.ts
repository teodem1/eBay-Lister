/**
 * Item specifics eBay takes only one value for (cardinality SINGLE in the music categories). Sending two,
 * e.g. Record Label ["BMG", "RCA Victor"], makes eBay refuse the whole item ("Label company information
 * must be a single id"). Names are matched without case.
 */
const SINGLE = new Set(
  [
    "Artist",
    "Release Title",
    "Record Label",
    "Release Year",
    "Country/Region of Manufacture",
    "Catalog Number",
    "Case Type",
    "Number of Discs",
    "Brand",
    "MPN",
  ].map((n) => n.toLowerCase()),
);

/** eBay's longest item specific value. */
const VALUE_MAX = 65;

/**
 * The aspects with each single-value specific cut to one value: the values joined with " / " when that fits
 * in 65 characters (so "BMG / RCA Victor" keeps both labels), else the first.
 */
export function withSingleValueAspects(aspects: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [name, values] of Object.entries(aspects)) {
    if (!SINGLE.has(name.trim().toLowerCase()) || !Array.isArray(values) || values.length <= 1) {
      out[name] = values;
      continue;
    }
    const kept = [...new Set(values.map((v) => v.trim()).filter(Boolean))];
    const joined = kept.join(" / ");
    out[name] = kept.length ? [joined.length <= VALUE_MAX ? joined : kept[0]] : [];
  }
  return out;
}
