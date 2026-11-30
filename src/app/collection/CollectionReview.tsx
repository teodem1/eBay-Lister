"use client";

import { useState } from "react";
import { Icon, Spinner } from "@/components/ui";
import SoldComparison from "@/app/review/SoldComparison";
import { AskClaude, type Asked } from "@/app/review/ProposalExtras";
import { formatMoney } from "@/app/listing/priceRequest";
import { request } from "@/app/update-listings/batchView";
import { liveChangeForSku, priceGrade } from "@/lib/auto/auto";
import { autoStore } from "@/lib/batch/store";
import type { CollectionItem } from "@/lib/collection/collection";
import { collectionAskRequest, comparisonCheck, revisionFromAnswer, reviewSales, type LiveListing } from "@/lib/collection/review";
import { collectionStore } from "@/lib/collection/store";
import type { Comparable } from "@/lib/listing/types";
import { savedCheck } from "./CollectionSoldPrices";

type Loaded = { listing: LiveListing; sales: Comparable[] };

/**
 * "Review with Claude" in the Collection edit sheet: the CD's live eBay listing (title, price, photo), the sales
 * behind its price (the CD's saved check, else the sales stored when it was priced; no new lookup) and
 * "Ask Claude" with a note and up to 3 photos, as on the Review tab. "Update eBay" puts Claude's price and
 * title on the live listing and copies the price onto the CD here.
 */
export default function CollectionReview({ item, onPriceSent }: { item: CollectionItem; onPriceSent: (price: number) => void }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [asked, setAsked] = useState(item.asked);
  const [sales, setSales] = useState(false);

  async function load() {
    setOpen(true);
    if (loaded) return;
    setLoading(true);
    setError("");
    const q = new URLSearchParams();
    if (item.sku) q.set("sku", item.sku);
    if (item.barcode) q.set("barcode", item.barcode);
    const res = await request<{ listing?: LiveListing; sales?: Comparable[]; error?: string }>(`/api/listing/live?${q}`);
    setLoading(false);
    if (!res.ok || !res.data.listing) return setError(res.data.error ?? `Error ${res.status}`);
    const listing = res.data.listing;
    setLoaded({ listing, sales: res.data.sales ?? [] });
    // Remember a listing found by barcode, so edits and the next review go straight to it.
    if (listing.sku !== item.sku) collectionStore.update(item.id, { sku: listing.sku });
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-secondary w-full" onClick={load}>
        <Icon name="search" size={18} /> Review eBay listing with Claude
      </button>
    );
  }

  const check = savedCheck(item)?.check;
  const live = loaded?.listing;
  const price = live?.price;
  const basis = loaded ? reviewSales(check, loaded.sales) : null;
  const cover = live?.imageUrls[0] ?? item.coverUrl;

  function keep(a: Asked) {
    setMessage(null);
    setAsked(a);
    collectionStore.update(item.id, { asked: a });
  }

  async function update(a: Asked) {
    if (!live) return;
    const change = revisionFromAnswer(live, a);
    if (!change) return;
    setSending(true);
    setMessage(null);
    const res = await request<{ status?: string; reason?: string; sent?: { title?: string; price?: number }; error?: string }>("/api/listing/live", {
      sku: live.sku,
      expectedTitle: live.title,
      ...change,
    });
    setSending(false);
    if (!res.ok) return setMessage({ ok: false, text: res.data.error ?? `Error ${res.status}` });
    if (res.data.status !== "updated" || !res.data.sent) return setMessage({ ok: false, text: res.data.reason ?? "eBay was not updated." });
    const sent = res.data.sent;
    setLoaded({ ...loaded!, listing: { ...live, title: sent.title ?? live.title, price: sent.price ?? live.price } });
    try {
      if (sent.price !== undefined) {
        collectionStore.update(item.id, { price: sent.price, priceSource: "manual", sku: live.sku });
        onPriceSent(sent.price);
      }
      // Review's "Edit" re-sends an Auto CD's whole draft, so it must hold what eBay now has.
      for (const { id, item: next } of liveChangeForSku(autoStore.all(), live.sku, sent)) autoStore.update(id, () => next);
    } catch (err) {
      console.error("copying the eBay change to the phone failed", err);
    }
    setMessage({ ok: true, text: "Updated on eBay." });
  }

  return (
    <section className="card flex flex-col gap-3 p-3" aria-label="Review the eBay listing">
      <div className="flex items-center justify-between">
        <h3 className="t-headline">eBay listing</h3>
        <button type="button" className="link t-small px-1 py-1" onClick={() => setOpen(false)}>
          Hide
        </button>
      </div>
      {loading && <div className="skeleton h-20" />}
      {error && <p className="notice notice-warn t-small">{error}</p>}
      {live && (
        <>
          <div className="flex gap-3">
            {cover ? (
              // eslint-disable-next-line @next/next/no-img-element -- eBay-hosted photo
              <img src={cover} alt="Front cover" className="h-16 w-16 shrink-0 rounded-lg border border-line bg-surface-2 object-cover" />
            ) : (
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-muted">
                <Icon name="disc" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="t-small font-semibold leading-snug">{live.title}</p>
              <p className="t-small mt-1">
                <b className="tabular-nums">{price !== undefined ? formatMoney(price, "CAD") : "No price"}</b>
                {live.listingId && (
                  <a href={`https://www.ebay.ca/itm/${live.listingId}`} target="_blank" rel="noreferrer" className="link ml-2 inline-flex items-center gap-1 whitespace-nowrap py-1">
                    eBay <Icon name="external" size={14} />
                  </a>
                )}
              </p>
              {basis && (
                <button type="button" className="link t-caption mt-0.5 py-1 text-left" aria-expanded={sales} onClick={() => setSales((o) => !o)}>
                  {basis.basis === "none" ? "No sales saved for this CD" : `${basis.sales.length} ${basis.basis === "listed" ? "listed" : "sold"}`}
                  {basis.basis !== "none" && ` · ${sales ? "hide" : "see them"}`}
                </button>
              )}
            </div>
          </div>
          {sales && price !== undefined && basis && basis.basis !== "none" && (
            <SoldComparison
              price={price}
              check={comparisonCheck(check, loaded!.sales)}
              grade={priceGrade(live.sellerCondition)}
            />
          )}
          {price === undefined ? (
            <p className="notice notice-warn t-small">This listing has no fixed price, so Claude can&apos;t re-price it.</p>
          ) : (
            <AskClaude
              asked={asked}
              intro={basis?.basis === "none" ? "No sales are saved for this CD, so Claude will estimate. Details and photos help." : undefined}
              send={(note, photos) => request("/api/listing/ask", collectionAskRequest(live, check, loaded!.sales, asked, note, photos))}
              onAnswer={keep}
              actions={(a) => {
                const change = revisionFromAnswer(live, a);
                return change ? (
                  <button type="button" className="btn btn-primary mt-1" disabled={sending} onClick={() => update(a)}>
                    {sending ? <Spinner /> : <Icon name="check" size={18} />} Update eBay
                    {change.price !== undefined ? ` to ${formatMoney(change.price, "CAD")}` : ""}
                    {change.title !== undefined ? " with the new title" : ""}
                  </button>
                ) : null;
              }}
            />
          )}
          {message && <p className={`notice t-small ${message.ok ? "notice-ok" : "notice-bad"}`}>{message.text}</p>}
        </>
      )}
    </section>
  );
}
