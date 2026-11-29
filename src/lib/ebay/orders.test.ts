import { describe, expect, it } from "vitest";
import { getEbayConfig } from "./config";
import { EbaySellClient, type FetchLike } from "./sell";

const config = getEbayConfig({ EBAY_ENV: "production", EBAY_CLIENT_ID: "id", EBAY_CLIENT_SECRET: "s", EBAY_REFRESH_TOKEN: "r" });

function fake(answer: (url: string, init?: RequestInit) => Response) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/identity/v1/oauth2/token")) return Response.json({ access_token: "T", expires_in: 7200 });
    return answer(url, init);
  };
  return { fetchImpl, calls };
}

describe("getUnshippedOrders", () => {
  it("asks for orders not shipped since the date, with the fulfillment scope", async () => {
    const { fetchImpl, calls } = fake(() => Response.json({ orders: [{ orderId: "O1" }], total: 1 }));
    const orders = await new EbaySellClient(config, fetchImpl).getUnshippedOrders("2026-11-28T00:00:00.000Z");
    expect(orders).toEqual([{ orderId: "O1" }]);
    expect(String(calls[0].init?.body)).toContain("sell.fulfillment");
    const url = new URL(calls[1].url);
    expect(url.pathname).toBe("/sell/fulfillment/v1/order");
    expect(url.searchParams.get("filter")).toBe("creationdate:[2026-11-28T00:00:00.000Z..],orderfulfillmentstatus:{NOT_STARTED|IN_PROGRESS}");
  });
});

describe("messageBuyer", () => {
  it("sends AddMemberMessageAAQToPartner on the Canada site, escaped", async () => {
    const { fetchImpl, calls } = fake(() => new Response("<AddMemberMessageAAQToPartnerResponse><Ack>Success</Ack></AddMemberMessageAAQToPartnerResponse>"));
    await new EbaySellClient(config, fetchImpl).messageBuyer({ itemId: "123", buyer: "cd&fan", subject: "Room", body: "A <b> & c" });
    const call = calls[1];
    expect(call.url).toBe("https://api.ebay.com/ws/api.dll");
    const headers = call.init?.headers as Record<string, string>;
    expect(headers["X-EBAY-API-CALL-NAME"]).toBe("AddMemberMessageAAQToPartner");
    expect(headers["X-EBAY-API-SITEID"]).toBe("2");
    expect(headers["X-EBAY-API-IAF-TOKEN"]).toBe("T");
    expect(String(call.init?.body)).toContain("<RecipientID>cd&amp;fan</RecipientID>");
    expect(String(call.init?.body)).toContain("<Body>A &lt;b&gt; &amp; c</Body>");
  });

  it("reports eBay's error", async () => {
    const { fetchImpl } = fake(() => new Response("<R><Ack>Failure</Ack><Errors><LongMessage>Not a partner</LongMessage></Errors></R>"));
    await expect(new EbaySellClient(config, fetchImpl).messageBuyer({ itemId: "1", buyer: "b", subject: "s", body: "b" })).rejects.toThrow(/Not a partner/);
  });
});

describe("putInventoryItemRaw", () => {
  it("sends a live listing's two record labels as one value", async () => {
    const { fetchImpl, calls } = fake(() => new Response(null, { status: 204 }));
    await new EbaySellClient(config, fetchImpl).putInventoryItemRaw("BC-1", {
      sku: "BC-1",
      product: { title: "T", aspects: { "Record Label": ["BMG", "RCA Victor"], Genre: ["Rock", "Pop"] } },
    });
    const body = JSON.parse(String(calls[1].init?.body));
    expect(body.sku).toBeUndefined();
    expect(body.product.aspects).toEqual({ "Record Label": ["BMG / RCA Victor"], Genre: ["Rock", "Pop"] });
  });
});
