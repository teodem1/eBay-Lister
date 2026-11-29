"use client";

import { liveChangeForSku } from "@/lib/auto/auto";
import { autoStore } from "@/lib/batch/store";
import { itemsForSku } from "@/lib/collection/collection";
import { collectionStore } from "@/lib/collection/store";
import type { ApplyOutcome } from "@/lib/listing/types";

/**
 * After "Send to eBay" / "Yes, update": copies the new price onto the CD in Collection (as the seller's own
 * price, so a later estimate never replaces it) and the new title and price onto the Auto draft (Review's
 * "Edit" re-sends the whole draft). Never throws: eBay is already updated.
 */
export function syncSent(results: ApplyOutcome[] | undefined): void {
  try {
    for (const r of results ?? []) {
      if (r.status !== "applied" || !r.sent) continue;
      const { title, price } = r.sent;
      if (price !== undefined) {
        for (const item of itemsForSku(collectionStore.all(), r.sku)) {
          collectionStore.update(item.id, { price, priceSource: "manual", ...(item.sku ? {} : { sku: r.sku }) });
        }
      }
      for (const { id, item } of liveChangeForSku(autoStore.all(), r.sku, { title, price })) autoStore.update(id, () => item);
    }
  } catch (err) {
    console.error("copying the eBay change to the phone failed", err);
  }
}
