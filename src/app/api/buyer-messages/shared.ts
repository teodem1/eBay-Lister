/** Shared by the buyer message routes. */
import { KEY_HEADER } from "@/lib/auth/access";
import { blobBackend, type Backend } from "@/lib/comps/store";
import { EbayApiError } from "@/lib/ebay/sell";

export function messageStore(): Backend | Response {
  return blobBackend() ?? Response.json({ error: "Buyer messages are not set up (no Blob store)." }, { status: 503 });
}

/** Phone only: a request carrying the key header (a Claude session) is refused. */
export function refuseKeyHeader(request: Request): Response | null {
  return request.headers.has(KEY_HEADER)
    ? Response.json({ error: "Only the phone can change or run buyer messages." }, { status: 401 })
    : null;
}

/** A short message for the phone; the eBay sign-in missing the order scope gets its own. */
export function checkError(err: unknown): Response {
  console.error("buyer message check failed", err);
  if (err instanceof EbayApiError && err.step === "oauth token") {
    return Response.json(
      {
        error:
          "eBay sign-in has no access to orders yet. Open /api/ebay/connect, sign in, and put the new refresh token in EBAY_REFRESH_TOKEN on Vercel.",
      },
      { status: 502 },
    );
  }
  return Response.json({ error: (err as Error).message || "The check failed." }, { status: 502 });
}
