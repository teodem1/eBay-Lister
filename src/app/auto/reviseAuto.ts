"use client";

import { autoState } from "@/lib/auto/auto";
import type { BatchItem, ListingDraftLike } from "@/lib/batch/queue";
import { autoStore } from "@/lib/batch/store";
import { saveToCollection } from "./useAutoRun";

/**
 * Puts a changed draft of a published Auto CD on its live eBay listing (same SKU, no relisting), then
 * keeps it on the CD and in Collection. Throws the eBay error text when eBay refuses it.
 */
export async function reviseAutoListing(item: BatchItem, draft: ListingDraftLike, extra: Partial<ReturnType<typeof autoState>> = {}) {
  const res = await fetch("/api/listing/revise", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draft),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error([data.error ?? "Couldn't update the listing", ...(data.problems ?? [])].join(" "));
  autoStore.update(item.id, (x) => ({
    ...x,
    auto: { ...autoState(x), ...extra, draft, price: draft.price, revisedAt: new Date().toISOString() },
  }));
  const updated = autoStore.get(item.id);
  if (updated) saveToCollection(updated);
}
