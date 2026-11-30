/**
 * Collection categories are picked by Claude, not by the seller: one genre per CD
 * from a fixed list, so the filter chips stay short and tidy. Pure helpers here
 * (shared by the phone and the server); the Claude call is in ./pickGenres.ts.
 */
import type { CollectionItem } from "./collection";

export const GENRES = [
  "Rock",
  "Pop",
  "Blues",
  "Jazz",
  "Classical",
  "Country",
  "Folk",
  "Electronic",
  "Hip hop",
  "R&B and soul",
  "Metal",
  "Punk",
  "Reggae",
  "Soundtrack",
  "World",
  "Latin",
  "Gospel",
  "Christmas",
  "Children's",
  "Comedy",
  "Easy listening",
  "New age",
  "Other",
] as const;
export type Genre = (typeof GENRES)[number];

/** CDs sent to Claude in one call (one cheap Haiku call names the whole batch). */
export const GENRE_BATCH = 40;

export interface GenreRequestCd {
  id: string;
  artist: string;
  title: string;
  year?: number;
  /** Genre words already known (MusicBrainz tags, the listing's Genre), as hints only. */
  hints?: string[];
}

export function isGenre(g: unknown): g is Genre {
  return typeof g === "string" && (GENRES as readonly string[]).includes(g);
}

/** Claude has not picked this CD's category yet. */
export function needsGenre(item: CollectionItem): boolean {
  return item.categoriesBy !== "claude";
}

/** The next CDs to send, with what is known about each. */
export function genreBatch(items: CollectionItem[], max = GENRE_BATCH): GenreRequestCd[] {
  return items
    .filter(needsGenre)
    .slice(0, max)
    .map((i) => ({
      id: i.id,
      artist: i.artist,
      title: i.title,
      ...(i.year ? { year: i.year } : {}),
      ...(i.categories.length ? { hints: i.categories.slice(0, 5) } : {}),
    }));
}

/** Puts Claude's picks on the CDs; a CD Claude skipped keeps its place in the queue. */
export function applyGenres(items: CollectionItem[], picks: { id: string; genre: string }[]): CollectionItem[] {
  const byId = new Map(picks.filter((p) => isGenre(p.genre)).map((p) => [p.id, p.genre]));
  if (!byId.size) return items;
  return items.map((i) => {
    const genre = byId.get(i.id);
    return genre ? { ...i, categories: [genre], categoriesBy: "claude" as const } : i;
  });
}

/** Checks the request body of POST /api/collection/genres. */
export function parseGenreRequest(body: unknown): GenreRequestCd[] | null {
  const cds = (body as { cds?: unknown } | null)?.cds;
  if (!Array.isArray(cds) || !cds.length || cds.length > GENRE_BATCH) return null;
  const out: GenreRequestCd[] = [];
  for (const c of cds) {
    if (!c || typeof c !== "object") return null;
    const { id, artist, title, year, hints } = c as Record<string, unknown>;
    if (typeof id !== "string" || typeof title !== "string" || !id || !title.trim()) return null;
    out.push({
      id: id.slice(0, 64),
      artist: typeof artist === "string" ? artist.slice(0, 120) : "",
      title: title.slice(0, 160),
      ...(typeof year === "number" && Number.isInteger(year) ? { year } : {}),
      ...(Array.isArray(hints) ? { hints: hints.filter((h): h is string => typeof h === "string").slice(0, 5).map((h) => h.slice(0, 40)) } : {}),
    });
  }
  return out;
}
