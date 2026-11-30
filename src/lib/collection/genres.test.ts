import { describe, expect, it } from "vitest";
import type { CollectionItem } from "./collection";
import { saveReviewed, parseBackup } from "./collection";
import { applyGenres, genreBatch, needsGenre, parseGenreRequest } from "./genres";

const cd = (id: string, extra: Partial<CollectionItem> = {}): CollectionItem => ({
  id,
  title: `Album ${id}`,
  artist: "John Lee Hooker",
  categories: [],
  addedAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  ...extra,
});

describe("genres", () => {
  it("sends only CDs Claude has not named, with their old tags as hints", () => {
    const items = [cd("a", { categories: ["Rock"], year: 1997 }), cd("b", { categories: ["Blues"], categoriesBy: "claude" }), cd("c")];
    expect(genreBatch(items)).toEqual([
      { id: "a", artist: "John Lee Hooker", title: "Album a", year: 1997, hints: ["Rock"] },
      { id: "c", artist: "John Lee Hooker", title: "Album c" },
    ]);
    expect(genreBatch(items, 1)).toHaveLength(1);
    expect(needsGenre(items[1])).toBe(false);
  });

  it("replaces the old tags with Claude's one genre, ignores unknown genres and ids", () => {
    const items = [cd("a", { categories: ["Rock", "Progressive rock"] }), cd("b")];
    const out = applyGenres(items, [
      { id: "a", genre: "Blues" },
      { id: "b", genre: "Polka" },
      { id: "z", genre: "Jazz" },
    ]);
    expect(out[0]).toMatchObject({ categories: ["Blues"], categoriesBy: "claude" });
    expect(out[1]).toBe(items[1]);
    expect(applyGenres(items, [])).toBe(items);
  });

  it("checks the route's body", () => {
    expect(parseGenreRequest({ cds: [{ id: "a", title: "X", artist: "Y", year: 1990, hints: ["Rock", 3] }] })).toEqual([
      { id: "a", title: "X", artist: "Y", year: 1990, hints: ["Rock"] },
    ]);
    expect(parseGenreRequest({ cds: [] })).toBeNull();
    expect(parseGenreRequest({ cds: [{ id: "a" }] })).toBeNull();
    expect(parseGenreRequest({ cds: Array.from({ length: 41 }, (_, i) => ({ id: String(i), title: "x" })) })).toBeNull();
    expect(parseGenreRequest(null)).toBeNull();
  });

  it("keeps Claude's genre when a reviewed listing is saved again, and in backups", () => {
    const old = cd("a", { barcode: "123", categories: ["Blues"], categoriesBy: "claude" });
    const { items } = saveReviewed([old], cd("new", { barcode: "123", categories: ["Rock"] }));
    expect(items[0]).toMatchObject({ categories: ["Blues"], categoriesBy: "claude" });
    expect(parseBackup(JSON.stringify([old]))[0].categoriesBy).toBe("claude");
  });
});
