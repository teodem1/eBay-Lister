import { describe, expect, it, vi } from "vitest";
import type { Backend } from "../comps/store";
import type { EbayOrder } from "../ebay/sell";
import { checkBuyerMessages } from "./run";

function memory(files: Record<string, string> = {}): Backend {
  return {
    async read(path) {
      return files[path] ?? null;
    },
    async write(path, body) {
      files[path] = body;
    },
  };
}

const order: EbayOrder = {
  orderId: "O1",
  creationDate: "2026-11-29T18:00:00Z",
  orderFulfillmentStatus: "NOT_STARTED",
  orderPaymentStatus: "PAID",
  buyer: { username: "cdfan" },
  lineItems: [{ legacyItemId: "123", title: "Rush Moving Pictures CD", quantity: 1 }],
};
const now = new Date("2026-11-29T20:00:00Z");
const settings = JSON.stringify({ on: true, subject: "Room", text: "Hello", enabledAt: "2026-11-28T00:00:00Z" });

describe("checkBuyerMessages", () => {
  it("does nothing (and never calls eBay) while off", async () => {
    const client = { getUnshippedOrders: vi.fn(), messageBuyer: vi.fn() };
    expect((await checkBuyerMessages(client, memory(), now)).on).toBe(false);
    expect(client.getUnshippedOrders).not.toHaveBeenCalled();
  });

  it("messages the buyer once, even when checked again", async () => {
    const b = memory({ "messages/settings.json": settings });
    const client = { getUnshippedOrders: vi.fn(async () => [order]), messageBuyer: vi.fn(async () => {}) };
    const first = await checkBuyerMessages(client, b, now);
    expect(first.sent).toEqual(["O1"]);
    expect(client.messageBuyer).toHaveBeenCalledWith({ itemId: "123", buyer: "cdfan", subject: "Room", body: "Hello" });
    await checkBuyerMessages(client, b, now);
    expect(client.messageBuyer).toHaveBeenCalledTimes(1);
  });

  it("records a failure and tries again later", async () => {
    const b = memory({ "messages/settings.json": settings });
    const messageBuyer = vi.fn().mockRejectedValueOnce(new Error("eBay down")).mockResolvedValue(undefined);
    const client = { getUnshippedOrders: vi.fn(async () => [order]), messageBuyer };
    expect((await checkBuyerMessages(client, b, now)).failed).toEqual([{ orderId: "O1", error: "eBay down" }]);
    expect((await checkBuyerMessages(client, b, now)).sent).toEqual(["O1"]);
  });
});
