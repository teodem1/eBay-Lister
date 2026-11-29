/**
 * POST /api/listing/ask (phone only): "Ask Claude" on a CD the Auto tab just listed, from the Review tab.
 * The phone sends the listing, the sales from the price check it saved (no new sold lookup), the seller's
 * note and up to 3 new photos; the listing's own eBay photos go too. Nothing is sent to eBay: the seller
 * taps "Update eBay" (the usual /api/listing/revise) to use the answer.
 */
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { claudeErrorMessage, claudeErrorStatus } from "@/lib/claude/errors";
import { ASK_MAX_LISTING_PHOTOS, ASK_MAX_PHOTOS, askAboutNewListing } from "@/lib/liveBatch/ask";
import type { Comparable } from "@/lib/ebay/types";
import { refuseKeyHeader } from "@/app/api/batch/shared";

const Photo = z.object({ mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]), data: z.string().min(1).max(3_000_000) });
const Sale = z.object({
  itemId: z.string().max(100),
  title: z.string().max(300),
  price: z.object({ value: z.number(), currency: z.string().max(5) }),
  soldDate: z.string().max(40).nullish(),
  condition: z.string().max(100).nullish(),
});
const Body = z
  .object({
    listing: z.object({
      sku: z.string().min(1).max(100),
      title: z.string().min(1).max(200),
      price: z.number().positive(),
      aspects: z.array(z.object({ name: z.string().max(100), value: z.string().max(300) })).max(80).default([]),
      evidence: z.string().max(2000).default(""),
      previousPrice: z.number().positive().optional(),
    }),
    sales: z.array(Sale).max(200).default([]),
    photoUrls: z.array(z.string().regex(/^https:\/\/\S+$/).max(1000)).max(ASK_MAX_LISTING_PHOTOS).default([]),
    note: z.string().trim().max(600).default(""),
    photos: z.array(Photo).max(ASK_MAX_PHOTOS).default([]),
  })
  .refine((b) => b.note.length > 0 || b.photos.length > 0);

export async function POST(request: Request) {
  const refused = refuseKeyHeader(request);
  if (refused) return refused;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Write what you know about your copy (up to 600 characters) or add a photo (up to 3)." }, { status: 400 });
  const { listing, sales, photoUrls, note, photos } = parsed.data;
  const comps: Comparable[] = sales.map((s) => ({
    itemId: s.itemId,
    title: s.title,
    price: s.price,
    shippingCost: null,
    itemLocation: { country: null, postalCode: null },
    shippingDestination: null,
    condition: s.condition ?? null,
    soldDate: s.soldDate ?? null,
    quantitySold: 1,
    url: null,
  }));
  try {
    return Response.json({ asked: await askAboutNewListing(listing, note, comps, undefined, photos, photoUrls) });
  } catch (err) {
    const message = claudeErrorMessage(err);
    if (message) return Response.json({ error: message }, { status: err instanceof Anthropic.APIError ? claudeErrorStatus(err) : 502 });
    console.error("asking Claude failed", err);
    return Response.json({ error: err instanceof Error ? err.message : "Claude could not answer." }, { status: 502 });
  }
}
