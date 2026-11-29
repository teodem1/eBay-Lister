/**
 * Buyer messages: after a buyer pays for an order of exactly one CD, the seller's eBay message invites them to add
 * more CDs to the same box with free shipping (they already paid for it) and to make offers. Pure logic here;
 * storage in `store.ts`, the eBay run in `run.ts`.
 */
import type { EbayOrder } from "../ebay/sell";

export const DEFAULT_MESSAGE = `Hi! Thanks a lot for your order, it ships out shortly.

Quick heads-up before I seal the box: you already paid shipping, and there's room in the package for a few more CDs. If anything else in my store catches your eye, tell me which ones and I'll set them up for you with free shipping, so they travel in the same box at no extra cost.

I'm also open to offers on any of them, so feel free to suggest a price.

Just reply in the next 24 hours so I can hold the package. Happy listening!`;

export const DEFAULT_SUBJECT = "Room for more CDs in your package";

/** eBay's limits on a member message. */
export const BODY_MAX = 2000;
export const SUBJECT_MAX = 100;

/** Orders older than this when first seen are never messaged (the box may be packed). */
export const MAX_ORDER_AGE_HOURS = 48;
/** A buyer gets the message at most once in this many days. */
export const BUYER_COOLDOWN_DAYS = 30;
/** A failed send is tried again on later checks, up to this many tries in all. */
export const MAX_TRIES = 3;
const KEEP_DAYS = 120;

export interface MessageSettings {
  on: boolean;
  subject: string;
  text: string;
  /** When the messages were last turned on: orders from before are never messaged. */
  enabledAt?: string;
  updatedAt?: string;
}

export const DEFAULT_SETTINGS: MessageSettings = { on: false, subject: DEFAULT_SUBJECT, text: DEFAULT_MESSAGE };

export type SentStatus = "sending" | "sent" | "failed";

export interface SentEntry {
  orderId: string;
  buyer: string;
  itemId: string;
  title: string;
  status: SentStatus;
  /** When this order was last tried (or sent). */
  at: string;
  tries: number;
  error?: string;
  /** Marks the check that holds the order while it sends, so two checks never both send. */
  runId?: string;
}

export type SentLog = Record<string, SentEntry>;

const CD = /(^|[^a-z])\d*\s?cds?([^a-z]|$)/i;

/** One line item, quantity 1, and its title says CD (a 2CD set counts as one CD). */
export function isSingleCdOrder(order: EbayOrder): boolean {
  const items = order.lineItems ?? [];
  return items.length === 1 && items[0].quantity === 1 && CD.test(items[0].title ?? "");
}

/** Settings as saved, with missing or broken fields put back to the defaults. */
export function readSettings(v: unknown): MessageSettings {
  if (!v || typeof v !== "object") return { ...DEFAULT_SETTINGS };
  const o = v as Partial<MessageSettings>;
  return {
    on: o.on === true,
    subject: typeof o.subject === "string" && o.subject.trim() ? o.subject : DEFAULT_SUBJECT,
    text: typeof o.text === "string" && o.text.trim() ? o.text : DEFAULT_MESSAGE,
    enabledAt: typeof o.enabledAt === "string" ? o.enabledAt : undefined,
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : undefined,
  };
}

/** The settings after the seller saves `next`; turning the messages on starts the clock for which orders count. */
export function savedSettings(current: MessageSettings, next: Pick<MessageSettings, "on" | "subject" | "text">, now: Date): MessageSettings {
  const at = now.toISOString();
  return {
    on: next.on,
    subject: next.subject.trim(),
    text: next.text.trim(),
    enabledAt: next.on ? (current.on && current.enabledAt ? current.enabledAt : at) : current.enabledAt,
    updatedAt: at,
  };
}

/** Where the order search starts: the later of 48 hours ago and when the messages were turned on. */
export function searchFrom(settings: MessageSettings, now: Date): string {
  const floor = now.getTime() - MAX_ORDER_AGE_HOURS * 3_600_000;
  const enabled = settings.enabledAt ? new Date(settings.enabledAt).getTime() : floor;
  return new Date(Math.max(floor, enabled)).toISOString();
}

export interface Target {
  orderId: string;
  buyer: string;
  itemId: string;
  title: string;
}

export interface Skip {
  orderId: string;
  reason: string;
}

/**
 * The orders to message now: paid, not cancelled, not shipped, one CD, made since the messages were turned on, not
 * messaged yet (a failed one again while tries remain), and a buyer who has no other open order here and was not
 * messaged in the last 30 days. One message per buyer per check.
 */
export function ordersToMessage(orders: EbayOrder[], log: SentLog, settings: MessageSettings, now: Date): { targets: Target[]; skipped: Skip[] } {
  const targets: Target[] = [];
  const skipped: Skip[] = [];
  if (!settings.on) return { targets, skipped };
  const from = new Date(searchFrom(settings, now)).getTime();
  const cooldown = now.getTime() - BUYER_COOLDOWN_DAYS * 86_400_000;
  const openByBuyer = new Map<string, number>();
  for (const o of orders) openByBuyer.set(o.buyer?.username, (openByBuyer.get(o.buyer?.username) ?? 0) + 1);
  const recentlyMessaged = new Set(
    Object.values(log)
      .filter((e) => (e.status === "sent" || e.status === "sending") && new Date(e.at).getTime() >= cooldown)
      .map((e) => e.buyer),
  );
  const picked = new Set<string>();

  for (const o of orders) {
    const buyer = o.buyer?.username;
    const done = log[o.orderId];
    const skip = (reason: string) => skipped.push({ orderId: o.orderId, reason });
    if (done && (done.status !== "failed" || done.tries >= MAX_TRIES)) continue;
    if (!buyer) skip("no buyer name");
    else if (new Date(o.creationDate).getTime() < from) skip("made before the messages were turned on, or over 48 hours ago");
    else if (o.orderPaymentStatus !== "PAID") skip("not paid yet");
    else if (o.cancelStatus?.cancelState && o.cancelStatus.cancelState !== "NONE_REQUESTED") skip("cancel requested");
    else if (o.orderFulfillmentStatus === "FULFILLED") skip("already shipped");
    else if (!isSingleCdOrder(o)) skip("more than one CD, or not a CD");
    else if ((openByBuyer.get(buyer) ?? 0) > 1) skip("buyer has other open orders");
    else if (recentlyMessaged.has(buyer) || picked.has(buyer)) skip("buyer was messaged in the last 30 days");
    else {
      picked.add(buyer);
      const item = o.lineItems[0];
      targets.push({ orderId: o.orderId, buyer, itemId: item.legacyItemId, title: item.title });
    }
  }
  return { targets, skipped };
}

/** The log with these orders held for sending by `runId` (never one another check holds or already sent). */
export function reserve(log: SentLog, targets: Target[], runId: string, now: Date): SentLog | undefined {
  const next = { ...log };
  let changed = false;
  for (const t of targets) {
    const cur = log[t.orderId];
    if (cur && (cur.status !== "failed" || cur.tries >= MAX_TRIES)) continue;
    next[t.orderId] = { ...t, status: "sending", at: now.toISOString(), tries: (cur?.tries ?? 0) + 1, runId };
    changed = true;
  }
  return changed ? next : undefined;
}

/** The orders `runId` holds. */
export function heldBy(log: SentLog, runId: string): SentEntry[] {
  return Object.values(log).filter((e) => e.status === "sending" && e.runId === runId);
}

/** The log with an order's send result, and entries over 120 days old dropped. */
export function recordResult(log: SentLog, orderId: string, result: { ok: true } | { ok: false; error: string }, now: Date): SentLog {
  const cur = log[orderId];
  const cutoff = now.getTime() - KEEP_DAYS * 86_400_000;
  const kept = Object.fromEntries(Object.entries(log).filter(([, e]) => new Date(e.at).getTime() >= cutoff));
  if (!cur) return kept;
  const { runId: _runId, error: _error, ...rest } = cur;
  void _runId;
  void _error;
  kept[orderId] = result.ok
    ? { ...rest, status: "sent", at: now.toISOString() }
    : { ...rest, status: "failed", at: now.toISOString(), error: result.error.slice(0, 300) };
  return kept;
}

/** Newest first, for the screen. */
export function recentEntries(log: SentLog, limit = 30): SentEntry[] {
  return Object.values(log)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
    .map(({ runId: _runId, ...e }) => {
      void _runId;
      return e;
    });
}
