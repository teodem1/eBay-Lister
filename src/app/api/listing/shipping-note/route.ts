/**
 * POST /api/listing/shipping-note { offset }: puts the combined-shipping line at the top of the description of
 * one page of live listings (`addShippingNotePage`). Phone only (not in HEADER_ROUTES or WRITE_KEY_ROUTES).
 * The phone calls it page by page until there is no `nextOffset`.
 */
import { addShippingNotePage } from "@/lib/ebay/refreshListings";
import { errorResponse, sellClient } from "../refresh/shared";

export const maxDuration = 300;

export async function POST(request: Request) {
  const ebay = sellClient();
  if (ebay instanceof Response) return ebay;
  const body = (await request.json().catch(() => ({}))) as { offset?: unknown };
  const offset = Math.max(0, Math.floor(Number(body.offset)) || 0);
  try {
    return Response.json(await addShippingNotePage(ebay.client, offset));
  } catch (err) {
    console.error("adding the shipping line failed", err);
    return errorResponse(err);
  }
}
