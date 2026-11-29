/**
 * One check: reads the orders not shipped yet, picks the one-CD ones to message (`ordersToMessage`), holds them
 * in the log, sends each message and records the result. Safe to run often and from several places at once
 * (the cron, the phone): an order held or sent by one check is never sent by another.
 */
import type { Backend } from "../comps/store";
import type { EbaySellClient } from "../ebay/sell";
import { heldBy, ordersToMessage, recordResult, reserve, searchFrom, type Skip } from "./messages";
import { readMessageSettings, readSentLog, updateSentLog } from "./store";

export interface CheckResult {
  on: boolean;
  checked: number;
  sent: string[];
  failed: { orderId: string; error: string }[];
  skipped: Skip[];
}

type Client = Pick<EbaySellClient, "getUnshippedOrders" | "messageBuyer">;

export async function checkBuyerMessages(client: Client, b: Backend, now = new Date()): Promise<CheckResult> {
  const settings = await readMessageSettings(b);
  if (!settings.on) return { on: false, checked: 0, sent: [], failed: [], skipped: [] };
  const orders = await client.getUnshippedOrders(searchFrom(settings, now));
  const log = await readSentLog(b);
  const { targets, skipped } = ordersToMessage(orders, log, settings, now);
  const result: CheckResult = { on: true, checked: orders.length, sent: [], failed: [], skipped };
  if (!targets.length) return result;

  const runId = `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  const held = heldBy(await updateSentLog(b, (cur) => reserve(cur, targets, runId, now)), runId);
  for (const entry of held) {
    let outcome: { ok: true } | { ok: false; error: string };
    try {
      await client.messageBuyer({ itemId: entry.itemId, buyer: entry.buyer, subject: settings.subject, body: settings.text });
      outcome = { ok: true };
      result.sent.push(entry.orderId);
    } catch (err) {
      outcome = { ok: false, error: (err as Error).message };
      result.failed.push({ orderId: entry.orderId, error: outcome.error });
    }
    await updateSentLog(b, (cur) => recordResult(cur, entry.orderId, outcome, new Date()));
  }
  return result;
}
