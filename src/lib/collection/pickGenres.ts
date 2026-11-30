/**
 * One Haiku call names the genre of up to 40 Collection CDs from the fixed list
 * in ./genres.ts (a few hundred tokens each way, well under a cent a batch).
 */
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { GENRES, type GenreRequestCd } from "./genres";

export const GENRE_MODEL = "claude-haiku-5-5";

const PicksSchema = z.object({
  picks: z.array(
    z.object({
      id: z.string(),
      genre: z.enum(GENRES),
    }),
  ),
});

const SYSTEM = `You sort a record collector's CDs by genre. For each CD (id, artist, album, year, sometimes genre hints from MusicBrainz or an eBay listing) pick the ONE genre from the list that a record shop would file it under.
Go by the artist's best-known style: John Lee Hooker is Blues, Miles Davis is Jazz, Genesis is Rock. Hints can be noisy or too broad; trust what you know about the artist first.
Compilations of many artists: use the style they share ("Soundtrack" for film and TV music, "Christmas" for holiday albums). Use "Other" only when you really cannot tell.
Return one pick for every id you were given.`;

export async function pickGenres(cds: GenreRequestCd[], client: Anthropic = new Anthropic()): Promise<{ id: string; genre: string }[]> {
  if (!cds.length) return [];
  const lines = cds.map((c) =>
    [`id=${c.id}`, `artist=${c.artist || "?"}`, `album=${c.title}`, c.year ? `year=${c.year}` : "", c.hints?.length ? `hints=${c.hints.join(", ")}` : ""]
      .filter(Boolean)
      .join(" | "),
  );
  const response = await client.beta.messages.parse({
    model: GENRE_MODEL,
    max_tokens: 4000,
    output_config: { format: betaZodOutputFormat(PicksSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `Genres: ${GENRES.join(", ")}\n\nCDs:\n${lines.join("\n")}` }],
  });
  const ids = new Set(cds.map((c) => c.id));
  return (response.parsed_output?.picks ?? []).filter((p) => ids.has(p.id));
}
