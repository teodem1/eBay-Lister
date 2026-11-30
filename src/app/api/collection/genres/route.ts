/**
 * POST /api/collection/genres { cds: [{ id, artist, title, year?, hints? }] } (up to 40)
 * -> { picks: [{ id, genre }] }. Claude picks each Collection CD's category (phone only).
 */
import { errorResponse } from "@/lib/api-errors";
import { parseGenreRequest } from "@/lib/collection/genres";
import { pickGenres } from "@/lib/collection/pickGenres";

export async function POST(request: Request) {
  const cds = parseGenreRequest(await request.json().catch(() => null));
  if (!cds) return Response.json({ error: "Send 1 to 40 CDs with an id and an album name." }, { status: 400 });
  try {
    return Response.json({ picks: await pickGenres(cds) });
  } catch (err) {
    return errorResponse(err);
  }
}
