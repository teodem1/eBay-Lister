import { describe, expect, it } from "vitest";
import { POST } from "./route";

const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://x/api/listing/ask", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
const listing = { sku: "BC-1", title: "Genesis Wind CD (Disc: Near Mint / Inlay: Near Mint)", price: 20 };

describe("POST /api/listing/ask", () => {
  it("is phone only: the key header is refused", async () => {
    expect((await POST(req({ listing, note: "LED" }, { "x-elister-key": "k" }))).status).toBe(401);
  });

  it("needs a note or a photo, and at most 3 photos", async () => {
    expect((await POST(req({ listing, note: "" }))).status).toBe(400);
    const photo = { mediaType: "image/jpeg", data: "AAAA" };
    expect((await POST(req({ listing, photos: [photo, photo, photo, photo] }))).status).toBe(400);
    expect((await POST(req({ note: "x" }))).status).toBe(400);
  });
});
