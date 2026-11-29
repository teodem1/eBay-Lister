import { describe, expect, it } from "vitest";
import type { EbayOrder } from "../ebay/sell";
import { DEFAULT_SETTINGS, isSingleCdOrder, ordersToMessage, recordResult, reserve, heldBy, savedSettings, searchFrom, type SentLog } from "./messages";

const now = new Date("2026-11-29T20:00:00Z");
const on = { ...DEFAULT_SETTINGS, on: true, enabledAt: "2026-11-28T00:00:00Z" };

function order(id: string, over: Partial<EbayOrder> = {}): EbayOrder {
  return {
    orderId: id,
    creationDate: "2026-11-29T18:00:00Z",
    orderFulfillmentStatus: "NOT_STARTED",
    orderPaymentStatus: "PAID",
    buyer: { username: `buyer-${id}` },
    cancelStatus: { cancelState: "NONE_REQUESTED" },
    lineItems: [{ legacyItemId: `item-${id}`, title: "Genesis Wind & Wuthering CD (Disc: Near Mint / Inlay: Near Mint)", quantity: 1 }],
    ...over,
  };
}

describe("isSingleCdOrder", () => {
  it("takes one CD, a 2CD set too", () => {
    expect(isSingleCdOrder(order("1"))).toBe(true);
    expect(isSingleCdOrder(order("1", { lineItems: [{ legacyItemId: "x", title: "Pink Floyd Pulse 2CD", quantity: 1 }] }))).toBe(true);
  });
  it("leaves out two items, quantity 2, and vinyl", () => {
    const cd = order("1").lineItems[0];
    expect(isSingleCdOrder(order("1", { lineItems: [cd, cd] }))).toBe(false);
    expect(isSingleCdOrder(order("1", { lineItems: [{ ...cd, quantity: 2 }] }))).toBe(false);
    expect(isSingleCdOrder(order("1", { lineItems: [{ ...cd, title: "Abba Gold LP Records" }] }))).toBe(false);
  });
});

describe("ordersToMessage", () => {
  it("sends nothing while off", () => {
    expect(ordersToMessage([order("1")], {}, DEFAULT_SETTINGS, now).targets).toEqual([]);
  });

  it("picks a paid one-CD order", () => {
    const { targets } = ordersToMessage([order("1")], {}, on, now);
    expect(targets).toEqual([{ orderId: "1", buyer: "buyer-1", itemId: "item-1", title: expect.stringContaining("Genesis") }]);
  });

  it("skips unpaid, cancelled, older, shipped, several open orders and recent buyers", () => {
    const orders = [
      order("unpaid", { orderPaymentStatus: "PENDING" }),
      order("cancel", { cancelStatus: { cancelState: "CANCEL_REQUESTED" } }),
      order("old", { creationDate: "2026-11-27T10:00:00Z" }),
      order("a", { buyer: { username: "twice" } }),
      order("b", { buyer: { username: "twice" } }),
      order("repeat", { buyer: { username: "repeat" } }),
    ];
    const log: SentLog = {
      earlier: { orderId: "earlier", buyer: "repeat", itemId: "i", title: "t", status: "sent", at: "2026-11-20T00:00:00Z", tries: 1 },
    };
    const { targets, skipped } = ordersToMessage(orders, log, on, now);
    expect(targets).toEqual([]);
    expect(skipped.map((s) => s.orderId)).toEqual(["unpaid", "cancel", "old", "a", "b", "repeat"]);
  });

  it("never repeats a sent order, and retries a failed one while tries remain", () => {
    const base = { buyer: "buyer-1", itemId: "item-1", title: "t", at: "2026-11-29T19:00:00Z" };
    expect(ordersToMessage([order("1")], { "1": { orderId: "1", ...base, status: "sent", tries: 1 } }, on, now).targets).toEqual([]);
    expect(ordersToMessage([order("1")], { "1": { orderId: "1", ...base, status: "failed", tries: 1 } }, on, now).targets).toHaveLength(1);
    expect(ordersToMessage([order("1")], { "1": { orderId: "1", ...base, status: "failed", tries: 3 } }, on, now).targets).toEqual([]);
  });
});

describe("reserve and recordResult", () => {
  it("holds only what no other check holds", () => {
    const t = { orderId: "1", buyer: "b", itemId: "i", title: "t" };
    const first = reserve({}, [t], "run1", now)!;
    expect(heldBy(first, "run1")).toHaveLength(1);
    expect(reserve(first, [t], "run2", now)).toBeUndefined();
    const sent = recordResult(first, "1", { ok: true }, now);
    expect(sent["1"]).toMatchObject({ status: "sent", tries: 1 });
    expect(sent["1"].runId).toBeUndefined();
  });

  it("drops entries over 120 days old", () => {
    const old: SentLog = { x: { orderId: "x", buyer: "b", itemId: "i", title: "t", status: "sent", at: "2026-06-01T00:00:00Z", tries: 1 } };
    expect(recordResult(old, "y", { ok: true }, now)).toEqual({});
  });
});

describe("settings", () => {
  it("starts the clock when turned on and keeps it while on", () => {
    const first = savedSettings(DEFAULT_SETTINGS, { on: true, subject: "S", text: "T" }, now);
    expect(first.enabledAt).toBe(now.toISOString());
    const later = savedSettings(first, { on: true, subject: "S", text: "New" }, new Date("2026-11-30T00:00:00Z"));
    expect(later.enabledAt).toBe(now.toISOString());
  });

  it("searches from the later of 48 hours ago and turning on", () => {
    expect(searchFrom({ ...on, enabledAt: "2026-11-29T12:00:00Z" }, now)).toBe("2026-11-29T12:00:00.000Z");
    expect(searchFrom({ ...on, enabledAt: "2026-01-01T00:00:00Z" }, now)).toBe("2026-11-27T20:00:00.000Z");
  });
});
