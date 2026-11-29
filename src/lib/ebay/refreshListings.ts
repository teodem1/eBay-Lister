/**
 * Rewrites the seller's live listings with the current listing rules
 * (title, item specifics, description), without touching anything else.
 *
 * 1. listLiveListings: the inventory items that have a published offer.
 * 2. previewRefresh: Claude rewrites one listing from what eBay has (album, barcode,
 *    the seller's grades in the condition text); nothing is sent to eBay.
 * 3. applyRefresh: puts the previewed title, item specifics and description on the
 *    live listing. Price, Best Offer, policies (shipping), promotion, photos,
 *    condition, category and quantity are read back from eBay and sent unchanged.
 */
import { barcodeFromSku } from "../identify/barcode";
import { GRADES, type Grade } from "../listing/condition";
import type { SellerCondition } from "../listing/conditionSchema";
import { generateListing, type GenerateDeps } from "../listing/generate";
import { TITLE_MAX } from "../listing/limits";
import { hasCombinedShippingNote, withCombinedShippingNote } from "../listing/shippingNote";
import type { Edition } from "../pricing/edition";
import { CONDITIONS, rescaleBestOfferTerms, type Condition, type EbaySellClient } from "./sell";

export interface LiveListing {
  sku: string;
  listingId?: string;
  title: string;
  price?: number;
  imageUrl?: string;
  barcode?: string;
  /** "Artist Album", as the stored sales are keyed by name. */
  query: string;
}

export interface ListingContent {
  title: string;
  /** eBay's shape: name -> values. */
  aspects: Record<string, string[]>;
  descriptionHtml: string;
}

export interface RefreshPreview {
  sku: string;
  listingId?: string;
  imageUrl?: string;
  before: ListingContent;
  after: ListingContent;
  /** Item specifics Claude added, by name. */
  changedAspects: string[];
  /** Values the listing has that Claude thinks are wrong (left unchanged). */
  conflicts: string[];
  /** Open questions from Claude (values it could not confirm). */
  checks: string[];
  /** The copy's special edition, when Claude found one (prices it from that edition's sales on the phone). */
  edition?: Exclude<Edition, "none">;
}

export type ApplyResult =
  | { status: "updated"; sku: string; listingId?: string }
  | { status: "skipped"; sku: string; reason: string };

type Raw = Record<string, unknown>;

const product = (item: Raw) => (item.product as Raw | undefined) ?? {};
const published = (offers: Raw[]) => offers.find((o) => o.status === "PUBLISHED");
/** The offer's price, NaN when it has none. */
const offerPrice = (offer: Raw) => Number((offer.pricingSummary as { price?: { value?: string } } | undefined)?.price?.value);
const listingIdOf = (offer: Raw) => (offer.listing as { listingId?: string } | undefined)?.listingId;

/** One page of live listings (inventory items with a published offer). */
export async function listLiveListings(
  client: EbaySellClient,
  offset = 0,
  limit = 50,
): Promise<{ listings: LiveListing[]; total: number; nextOffset?: number }> {
  const { items, total } = await client.listInventoryItems(offset, limit);
  const listings: LiveListing[] = [];
  // A few at a time: one offer lookup per item.
  for (let i = 0; i < items.length; i += 5) {
    const batch = items.slice(i, i + 5);
    const found = await Promise.all(
      batch.map(async (item) => {
        const sku = String(item.sku ?? "");
        if (!sku) return null;
        const offer = published(await client.getOffersRaw(sku));
        if (!offer) return null;
        const p = product(item);
        const price = offerPrice(offer);
        return {
          sku,
          listingId: listingIdOf(offer),
          title: String(p.title ?? ""),
          price: Number.isFinite(price) ? price : undefined,
          imageUrl: (p.imageUrls as string[] | undefined)?.[0],
          barcode: barcodeOf(item),
          query: queryFromListing(item),
        } satisfies LiveListing;
      }),
    );
    for (const l of found) if (l) listings.push(l);
  }
  const next = offset + items.length;
  return { listings, total, nextOffset: items.length === limit && next < total ? next : undefined };
}

const PART_LABELS: Record<string, "disc" | "booklet" | "case"> = {
  disc: "disc",
  "inlay / booklet": "booklet",
  inlay: "booklet",
  booklet: "booklet",
  case: "case",
};

/** Reads a grade as the app writes it ("near mint", "Near Mint", "very good+"). */
function readGrade(text: string): Grade | "Missing" | undefined {
  const t = text.trim().toLowerCase();
  if (t === "missing") return "Missing";
  return GRADES.find((g) => g.toLowerCase() === t);
}

/**
 * The seller's grades back from a live listing: the condition text the app wrote
 * ("Disc: near mint. Inlay / booklet: near mint. Case: good. Tested: ... Small crack."),
 * else the title's "(Disc: Near Mint / Inlay: Near Mint)". Undefined when neither has them.
 */
export function sellerConditionFromListing(item: Raw): SellerCondition | undefined {
  const ebayCondition = CONDITIONS.includes(item.condition as Condition) ? (item.condition as Condition) : undefined;
  const text = String(item.conditionDescription ?? "").trim();
  const title = String(product(item).title ?? "");
  const sc: Partial<SellerCondition> = {};
  const notes: string[] = [];

  if (/\bnew, factory sealed\b/i.test(text) || /\(Sealed\)\s*$/i.test(title)) sc.condition = "NEW";
  for (const sentence of text.split(/(?<=\.)\s+/)) {
    const s = sentence.trim();
    if (!s || /^new, factory sealed\.?$/i.test(s)) continue;
    if (/^tested: plays through without skips\.?$/i.test(s)) {
      sc.tested = true;
      continue;
    }
    const m = /^([a-z /]+):\s*(.+?)\.?$/i.exec(s);
    const part = m ? PART_LABELS[m[1].trim().toLowerCase()] : undefined;
    const grade = m ? readGrade(m[2]) : undefined;
    if (part && grade && !(part === "disc" && grade === "Missing")) {
      if (part === "disc") sc.disc = grade as Grade;
      else sc[part] = grade;
      continue;
    }
    notes.push(s);
  }
  // Older listings: grades only in the title.
  const t = /\(Disc:\s*([^/)]+?)\s*(?:\/\s*Inlay:\s*([^)]+?)\s*)?\)\s*$/i.exec(title);
  if (t) {
    const disc = readGrade(t[1]);
    if (!sc.disc && disc && disc !== "Missing") sc.disc = disc;
    const inlay = t[2] ? readGrade(t[2]) : undefined;
    if (!sc.booklet && inlay) sc.booklet = inlay;
  }
  if (notes.length) sc.notes = notes.join(" ").slice(0, 600);
  if (sc.condition !== "NEW") {
    if (!sc.disc) return undefined;
    sc.condition = ebayCondition && ebayCondition !== "NEW" ? ebayCondition : "USED_VERY_GOOD";
  }
  return sc as SellerCondition;
}

/** "Artist Album" for Claude: from the item specifics, else the title without " CD (...)". */
export function queryFromListing(item: Raw): string {
  const p = product(item);
  const aspects = (p.aspects as Record<string, string[]> | undefined) ?? {};
  const get = (...names: string[]) =>
    Object.entries(aspects).find(([k]) => names.includes(k.trim().toLowerCase()))?.[1]?.[0]?.trim();
  const artist = get("artist", "artiste");
  const album = get("release title", "album", "album name");
  if (artist && album) return `${artist} ${album}`;
  return String(p.title ?? "")
    .replace(/\s*\((?:Disc:[^)]*|Sealed)\)\s*$/i, "")
    .replace(/\s+\bCD\b\s*$/i, "")
    .trim();
}

function barcodeOf(item: Raw): string | undefined {
  const p = product(item);
  const first = (k: string) => (p[k] as string[] | undefined)?.[0];
  return first("upc") ?? first("ean") ?? first("isbn") ?? barcodeFromSku(String(item.sku ?? ""));
}

/** Aspect names that mean the same field, spelled differently. */
function aspectKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/catalogue/g, "catalog")
    // "Country/Region of Manufacture" and "Country of Origin" are two eBay aspects: only spellings of one merge.
    .replace(/\bcountry of manufacture\b/g, "country/region of manufacture")
    .replace(/[^a-z0-9]/g, "");
}

/** Aspects Claude may fill but that don't help a CD buyer. */
const SKIP = /^(brand|mpn|unit quantity|unit type)$/i;

/**
 * Adds the item specifics a live listing is missing, from Claude's certain values.
 * A value the listing already has is never changed (it may be the seller's own fix);
 * when Claude disagrees with it, that goes to `conflicts` for the seller to look at.
 */
export function mergeAspects(
  before: Record<string, string[]>,
  fresh: { name: string; value: string; guessed?: boolean }[],
): { aspects: Record<string, string[]>; changed: string[]; conflicts: string[] } {
  const aspects: Record<string, string[]> = { ...before };
  const changed: string[] = [];
  const conflicts: string[] = [];
  for (const a of fresh) {
    const name = a.name.trim();
    const values = a.value.split("|").map((v) => v.trim()).filter(Boolean);
    // A live listing gets no guessed value (it goes to the open questions instead).
    if (!name || values.length === 0 || a.guessed || SKIP.test(name)) continue;
    const key = Object.keys(aspects).find((k) => aspectKey(k) === aspectKey(name));
    if (key) {
      const old = aspects[key].map((v) => v.toLowerCase());
      const differs = values.some((v) => !old.some((o) => o.includes(v.toLowerCase()) || v.toLowerCase().includes(o)));
      if (differs && /^(release year|record label|release title|artist|number of discs|country)/i.test(key)) {
        conflicts.push(`${key}: listing says ${aspects[key].join(", ")}, Claude says ${values.join(", ")}`);
      }
      continue;
    }
    aspects[name] = values.map((v) => v.slice(0, 65)); // eBay's limit per value
    changed.push(name);
  }
  return { aspects, changed, conflicts };
}

/** Everything the plugin needs from one live listing, read from eBay as it is (no Claude call). */
export interface LiveDetail {
  sku: string;
  listingId?: string;
  title: string;
  price?: number;
  currency?: string;
  barcode?: string;
  /** "Artist Album", as Update live listings searches for it. */
  query: string;
  aspects: Record<string, string[]>;
  descriptionHtml: string;
  conditionDescription?: string;
  /** The seller's grades, read back from the condition text or title. */
  sellerCondition?: SellerCondition;
  imageUrls: string[];
}

/** One live listing in full, or null when it is not live (no inventory item or no published offer). Writes nothing. */
export async function readListing(client: EbaySellClient, sku: string): Promise<LiveDetail | null> {
  const item = await client.getInventoryItemRaw(sku);
  if (!item) return null;
  const offer = published(await client.getOffersRaw(sku));
  if (!offer) return null;
  const p = product(item);
  const price = offerPrice(offer);
  const currency = (offer.pricingSummary as { price?: { currency?: string } } | undefined)?.price?.currency;
  return {
    sku,
    listingId: listingIdOf(offer),
    title: String(p.title ?? ""),
    price: Number.isFinite(price) ? price : undefined,
    currency: currency || undefined,
    barcode: barcodeOf(item),
    query: queryFromListing(item),
    aspects: (p.aspects as Record<string, string[]> | undefined) ?? {},
    descriptionHtml: String(offer.listingDescription ?? p.description ?? ""),
    conditionDescription: typeof item.conditionDescription === "string" ? item.conditionDescription : undefined,
    sellerCondition: sellerConditionFromListing(item),
    imageUrls: (p.imageUrls as string[] | undefined) ?? [],
  };
}

/** Claude rewrites one live listing with the current rules. Reads eBay, writes nothing. */
export async function previewRefresh(
  client: EbaySellClient,
  sku: string,
  deps: Omit<GenerateDeps, "ebay">,
  opts: { canadianVersion?: boolean } = {},
): Promise<RefreshPreview> {
  const item = await client.getInventoryItemRaw(sku);
  if (!item) throw new Error("eBay has no inventory item for this SKU.");
  const offer = published(await client.getOffersRaw(sku));
  if (!offer) throw new Error("This listing is not live (it sold or ended).");
  const sellerCondition = sellerConditionFromListing(item);
  if (!sellerCondition) throw new Error("The listing has no disc grade in its title or condition text, so it was left alone.");

  const p = product(item);
  const before: ListingContent = {
    title: String(p.title ?? ""),
    aspects: (p.aspects as Record<string, string[]> | undefined) ?? {},
    descriptionHtml: String(offer.listingDescription ?? p.description ?? ""),
  };
  const generated = await generateListing(
    {
      query: queryFromListing(item),
      barcode: barcodeOf(item),
      sellerCondition,
      // The seller's own edition words ("RARE CANADIAN VERSION") must survive the rewrite.
      notes: before.title
        ? `My current eBay title: "${before.title}". Keep any edition words it has (rare, Canadian, promo, limited...), written without caps or asterisks.`
        : undefined,
      canadianVersion: opts.canadianVersion,
      // Without a barcode, Claude looks at the photos for a no-barcode pressing.
      imageUrls: ((p.imageUrls as string[] | undefined) ?? []).slice(0, 3),
      categoryId: typeof offer.categoryId === "string" ? offer.categoryId : undefined,
    },
    { ...deps, ebay: client },
  );
  const { aspects, changed, conflicts } = mergeAspects(before.aspects, generated.draft.aspects);
  return {
    sku,
    listingId: listingIdOf(offer),
    imageUrl: (p.imageUrls as string[] | undefined)?.[0],
    before,
    after: { title: generated.draft.title, aspects, descriptionHtml: generated.draft.descriptionHtml },
    changedAspects: changed,
    conflicts,
    checks: generated.checks,
    edition: generated.edition,
  };
}

/**
 * Puts a previewed title, item specifics and description on the live listing.
 * Skips it when the listing is no longer live or its title changed since the preview.
 */
export async function applyRefresh(
  client: EbaySellClient,
  sku: string,
  expectedTitle: string,
  after: ListingContent,
  /** A higher price for a special edition that sold for more (never lowers the price). */
  raise?: { price: number; bestOfferMinPercent?: number; currency: string },
): Promise<ApplyResult> {
  if (!after.title.trim() || after.title.length > TITLE_MAX) return { status: "skipped", sku, reason: "The new title is empty or too long." };
  if (!after.descriptionHtml.trim()) return { status: "skipped", sku, reason: "The new description is empty." };
  const item = await client.getInventoryItemRaw(sku);
  if (!item) return { status: "skipped", sku, reason: "eBay has no inventory item for this SKU any more." };
  const offer = published(await client.getOffersRaw(sku));
  if (!offer) return { status: "skipped", sku, reason: "The listing is no longer live (it sold or ended)." };
  if (String(product(item).title ?? "") !== expectedTitle) {
    return { status: "skipped", sku, reason: "The listing changed since the preview. Preview it again." };
  }
  // Every live CD opens with the seller's combined-shipping line, whatever the rewrite sent.
  after = { ...after, descriptionHtml: withCombinedShippingNote(after.descriptionHtml) };
  await client.putInventoryItemRaw(sku, {
    ...item,
    product: { ...product(item), title: after.title, description: after.descriptionHtml, aspects: after.aspects },
  });
  const oldPrice = offerPrice(offer);
  let priced: Raw = {};
  if (raise && raise.price > 0 && Number.isFinite(oldPrice) && raise.price > oldPrice + 0.004) {
    const policies = { ...((offer.listingPolicies as Raw) ?? {}) };
    // Keep this listing's own auto-decline (and auto-accept) at the same share of the new price.
    policies.bestOfferTerms = rescaleBestOfferTerms(
      policies.bestOfferTerms as Raw | undefined,
      oldPrice,
      raise.price,
      raise.bestOfferMinPercent,
      raise.currency,
    );
    if (policies.bestOfferTerms === undefined) delete policies.bestOfferTerms;
    const currency = (offer.pricingSummary as { price?: { currency?: string } } | undefined)?.price?.currency ?? raise.currency;
    priced = {
      listingPolicies: policies,
      pricingSummary: { ...(offer.pricingSummary as object), price: { value: raise.price.toFixed(2), currency } },
    };
  }
  await client.putOfferRaw({ ...offer, listingDescription: after.descriptionHtml, ...priced });
  return { status: "updated", sku, listingId: listingIdOf(offer) };
}

export interface ShippingNoteResult {
  sku: string;
  listingId?: string;
  title: string;
  status: "updated" | "unchanged" | "failed";
  error?: string;
}

/**
 * Puts the combined-shipping line at the top of the description of one page of live listings
 * (inventory items with a published offer). Only the description changes: the rest of the item
 * and offer are read back from eBay and sent unchanged. A listing that already opens with the
 * line is left alone, so running it again costs only reads.
 */
export async function addShippingNotePage(
  client: EbaySellClient,
  offset = 0,
  limit = 20,
): Promise<{ results: ShippingNoteResult[]; total: number; nextOffset?: number }> {
  const { items, total } = await client.listInventoryItems(offset, limit);
  const results: ShippingNoteResult[] = [];
  for (let i = 0; i < items.length; i += 5) {
    const done = await Promise.all(
      items.slice(i, i + 5).map(async (item): Promise<ShippingNoteResult | null> => {
        const sku = String(item.sku ?? "");
        if (!sku) return null;
        const title = String(product(item).title ?? "");
        try {
          const offer = published(await client.getOffersRaw(sku));
          if (!offer) return null;
          const listingId = listingIdOf(offer);
          const offerHtml = String(offer.listingDescription ?? product(item).description ?? "");
          const itemHtml = String(product(item).description ?? "");
          if (hasCombinedShippingNote(offerHtml) && (!itemHtml || hasCombinedShippingNote(itemHtml))) {
            return { sku, listingId, title, status: "unchanged" };
          }
          const html = withCombinedShippingNote(offerHtml);
          await client.putInventoryItemRaw(sku, { ...item, product: { ...product(item), description: html } });
          await client.putOfferRaw({ ...offer, listingDescription: html });
          return { sku, listingId, title, status: "updated" };
        } catch (err) {
          return { sku, title, status: "failed", error: err instanceof Error ? err.message : String(err) };
        }
      }),
    );
    for (const r of done) if (r) results.push(r);
  }
  const next = offset + items.length;
  return { results, total, nextOffset: items.length === limit && next < total ? next : undefined };
}
