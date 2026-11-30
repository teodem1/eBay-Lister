"use client";
/**
 * The Collection CD's live eBay listing, read once when the edit sheet opens (one eBay read, no sold-comps
 * lookup): its page for "Open eBay listing" and its title for the title field.
 */
import { useEffect, useRef, useState } from "react";
import type { CollectionItem } from "@/lib/collection/collection";
import { collectionStore } from "@/lib/collection/store";

export type LiveState =
  | { state: "none" }
  | { state: "loading" }
  | { state: "live"; sku: string; title: string; url?: string }
  | { state: "gone" };

/** Only in-stock CDs that may be on eBay are looked up. */
export function mayBeLive(item: CollectionItem): boolean {
  return !item.soldAt && !!(item.sku || item.barcode);
}

export function useLiveListing(item: CollectionItem): LiveState {
  const lookup = mayBeLive(item);
  const [live, setLive] = useState<LiveState>(lookup ? { state: "loading" } : { state: "none" });
  // Read once per sheet: saving the SKU found by barcode must not trigger a second read.
  const first = useRef({ id: item.id, sku: item.sku, barcode: item.barcode });

  useEffect(() => {
    if (!lookup) return;
    const { id, sku, barcode } = first.current;
    let cancelled = false;
    const q = new URLSearchParams({ lite: "1" });
    if (sku) q.set("sku", sku);
    if (barcode) q.set("barcode", barcode);
    fetch(`/api/listing/live?${q}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as { listing?: { sku: string; title: string }; url?: string };
        if (cancelled) return;
        if (!res.ok || !data.listing) return setLive({ state: "gone" });
        setLive({ state: "live", sku: data.listing.sku, title: data.listing.title, url: data.url });
        // Remember a listing found by barcode, so the next edit goes straight to it.
        if (data.listing.sku !== sku) collectionStore.update(id, { sku: data.listing.sku });
      })
      .catch(() => !cancelled && setLive({ state: "gone" }));
    return () => {
      cancelled = true;
    };
  }, [lookup]);

  return live;
}
