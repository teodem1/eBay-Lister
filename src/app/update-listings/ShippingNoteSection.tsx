"use client";

import { useState } from "react";
import { Icon, Spinner } from "@/components/ui";
import { COMBINED_SHIPPING_TEXT } from "@/lib/listing/shippingNote";
import type { ShippingNoteResult } from "@/lib/ebay/refreshListings";

/**
 * Puts the combined-shipping line at the top of every live listing's description, on one tap.
 * Only the description changes; listings that already open with it are left alone.
 */
export default function ShippingNoteSection() {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<ShippingNoteResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    const all: ShippingNoteResult[] = [];
    setResults([]);
    try {
      for (let offset: number | undefined = 0; offset !== undefined; ) {
        const res: Response = await fetch("/api/listing/shipping-note", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offset }),
        });
        const data: { results: ShippingNoteResult[]; total: number; nextOffset?: number; error?: string } = await res.json();
        if (!res.ok) throw new Error(data.error ?? "The listings could not be updated.");
        all.push(...data.results);
        offset = data.nextOffset;
        setProgress({ done: Math.min(offset ?? data.total, data.total), total: data.total });
        setResults([...all]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const count = (s: ShippingNoteResult["status"]) => (results ?? []).filter((r) => r.status === s).length;
  const failed = (results ?? []).filter((r) => r.status === "failed");

  return (
    <section className="card flex flex-col gap-3 p-3">
      <p className="t-title">Combined shipping line</p>
      <p className="t-small text-muted">
        Puts this line at the top of every live listing&apos;s description: <b>{COMBINED_SHIPPING_TEXT}</b>. Only the
        description changes. New listings get it automatically.
      </p>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={run}>
        {busy ? <Spinner /> : <Icon name="check" size={18} />}{" "}
        {busy && progress ? `Checked ${progress.done} of ${progress.total}` : "Add it to all live listings"}
      </button>
      {error && <p className="notice notice-warn t-small">{error}</p>}
      {results && !busy && results.length > 0 && (
        <p className="notice t-small">
          {count("updated")} updated on eBay, {count("unchanged")} already had it
          {failed.length > 0 ? `, ${failed.length} failed (shown below). Tap again to retry them.` : "."}
        </p>
      )}
      {failed.length > 0 && (
        <ul className="flex flex-col gap-1">
          {failed.map((r) => (
            <li key={r.sku} className="t-caption border-t border-line pt-1">
              <span className="font-medium">{r.title || r.sku}</span> <span className="text-warn-ink">{r.error}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
