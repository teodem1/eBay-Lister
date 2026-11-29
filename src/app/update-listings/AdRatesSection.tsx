"use client";

import { useState } from "react";
import { Icon, Spinner } from "@/components/ui";
import { formatMoney } from "@/app/listing/priceRequest";
import type { AdChangeResult, AdRateRow } from "@/lib/ebay/adRates";

/**
 * Ad rates on live listings: reads every live listing with its current Promoted Listings rate and the rate
 * the per-listing rule gives it now, lists the ones that differ, and changes them on eBay on one tap.
 * Only the ad rate changes; nothing else on the listing.
 */
export default function AdRatesSection() {
  const [rows, setRows] = useState<AdRateRow[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState<"checking" | "applying" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, AdChangeResult>>({});
  // Listings in no campaign (taken out by hand, or never promoted) are promoted only when ticked.
  const [promote, setPromote] = useState<Set<string>>(new Set());

  const shown = (rows ?? []).filter((r) => r.current !== r.proposed && !results[r.listingId]?.ok);
  const changes = shown.filter((r) => r.current !== null || promote.has(r.listingId));
  const toggle = (id: string) =>
    setPromote((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function check() {
    setBusy("checking");
    setError(null);
    setResults({});
    setPromote(new Set());
    const all: AdRateRow[] = [];
    try {
      for (let offset: number | undefined = 0; offset !== undefined; ) {
        const res: Response = await fetch(`/api/ads/rates?offset=${offset}`);
        const data: { rows: AdRateRow[]; total: number; nextOffset?: number; error?: string } = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Ad rates could not be read.");
        all.push(...data.rows);
        offset = data.nextOffset;
        setProgress({ done: Math.min(offset ?? data.total, data.total), total: data.total });
        setRows([...all]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    setBusy("applying");
    setError(null);
    try {
      const res = await fetch("/api/ads/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ changes: changes.map((r) => ({ listingId: r.listingId, percent: r.proposed })) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Ad rates could not be changed.");
      const next = { ...results };
      for (const r of data.results as AdChangeResult[]) next[r.listingId] = r;
      setResults(next);
      setRows((rs) => rs && rs.map((r) => (next[r.listingId]?.ok ? { ...r, current: r.proposed } : r)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const failed = Object.values(results).filter((r) => !r.ok).length;
  const changed = Object.values(results).filter((r) => r.ok).length;

  return (
    <section className="card flex flex-col gap-3 p-3">
      <p className="t-title">Ad rates</p>
      <p className="t-small text-muted">
        Puts every live listing at the ad rate a new listing would get, between 5% and 11%: usually 9%, lower for cheap
        CDs, high interest or few other copies, higher for dearer CDs, low interest or a crowded search. Only the ad rate changes.
      </p>
      <button type="button" className="btn btn-secondary" disabled={!!busy} onClick={check}>
        {busy === "checking" ? <Spinner /> : <Icon name="search" size={18} />}{" "}
        {busy === "checking" && progress ? `Checked ${progress.done} of ${progress.total}` : rows ? "Check again" : "Check ad rates"}
      </button>
      {error && <p className="notice notice-warn t-small">{error}</p>}
      {(changed > 0 || failed > 0) && (
        <p className="notice t-small">
          {changed > 0 && `${changed} ad rate${changed === 1 ? "" : "s"} changed on eBay. `}
          {failed > 0 && `${failed} could not be changed (shown below).`}
        </p>
      )}
      {rows && !busy && shown.length === 0 && failed === 0 && (
        <p className="t-small text-muted">All {rows.length} live listings are at the right rate.</p>
      )}
      {shown.length > 0 && (
        <>
          <ul className="flex flex-col gap-2">
            {shown.map((r) => (
              <li key={r.listingId} className="flex gap-2 border-t border-line pt-2">
                {r.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- eBay-hosted photo
                  <img src={r.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-lg border border-line object-cover" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="t-small truncate font-medium">{r.title}</p>
                  <p className="t-small">
                    {r.price !== undefined && <span className="tabular-nums">{formatMoney(r.price, "CAD")} · </span>}
                    <b className="tabular-nums">
                      {r.current === null ? "not promoted" : `${r.current}%`} → {r.proposed}%
                    </b>
                  </p>
                  <p className="t-caption text-muted">{r.reason}</p>
                  {r.current === null && (
                    <button
                      type="button"
                      className="chip-toggle mt-1"
                      aria-pressed={promote.has(r.listingId)}
                      disabled={!!busy}
                      onClick={() => toggle(r.listingId)}
                    >
                      {promote.has(r.listingId) ? <Icon name="check" size={16} /> : null} Promote it
                    </button>
                  )}
                  {results[r.listingId] && !results[r.listingId].ok && (
                    <p className="t-caption text-warn-ink">{(results[r.listingId] as { error: string }).error}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {!busy && changes.length > 0 && (
            <button type="button" className="btn btn-secondary" onClick={apply}>
              Change {changes.length} ad rate{changes.length === 1 ? "" : "s"} on eBay
            </button>
          )}
          {busy === "applying" && (
            <p className="t-small flex items-center gap-2">
              <Spinner /> Changing ad rates…
            </p>
          )}
        </>
      )}
    </section>
  );
}
