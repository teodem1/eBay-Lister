"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AppBar, Icon, Spinner, TabBar } from "@/components/ui";
import { formatMoney } from "@/app/listing/priceRequest";
import EditPublishedSheet from "@/app/auto/EditPublishedSheet";
import SoldComparison from "./SoldComparison";
import BatchReviewSection from "./BatchReviewSection";
import { AskClaude, type Asked } from "./ProposalExtras";
import { request } from "@/app/update-listings/batchView";
import { reviseAutoListing } from "@/app/auto/reviseAuto";
import { askRequest, autoState, compareToComparables, draftWithAnswer, needsMoreInfo, priceGrade } from "@/lib/auto/auto";
import { batchItemName, type BatchItem } from "@/lib/batch/queue";
import { autoStore, useAuto } from "@/lib/batch/store";

const noop = () => () => {};

/**
 * "Review": the listings the Auto tab published, newest first, to check what
 * Claude wrote and priced. "Edit" changes title, price or description and
 * pushes the change to the live eBay listing; "Done" takes it off this screen.
 */
export default function ReviewScreen() {
  const items = useAuto();
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const [editing, setEditing] = useState<string | null>(null);
  const published = items
    .filter((x) => autoState(x).stage === "published")
    .sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  const editItem = published.find((x) => x.id === editing);

  return (
    <>
      <AppBar title="Review" subtitle="What the Auto tab published. Ask Claude when a price needs more details." />
      <main className="page page-tabs pt-3">

        {!hydrated ? (
          <div className="skeleton h-32" />
        ) : published.length === 0 ? (
          <section className="card flex flex-col items-center gap-2 py-8 text-center">
            <Icon name="check" size={36} strokeWidth={1.5} className="text-subtle" />
            <p className="t-title">Nothing to review yet</p>
            <p className="t-small max-w-xs text-muted">CDs listed from the Auto tab show here once they are published.</p>
            <Link href="/auto" className="link t-small mt-1 px-1 py-1">
              Go to Auto
            </Link>
          </section>
        ) : (
          <section className="flex flex-col gap-2" aria-label="Published listings">
            <div className="flex items-center justify-between px-1">
              <h2 className="t-headline">{published.length} published</h2>
              <button
                type="button"
                className="link t-small px-1 py-1"
                onClick={() => autoStore.replace(autoStore.all().filter((x) => autoState(x).stage !== "published"))}
              >
                Clear list
              </button>
            </div>
            <ul className="flex flex-col gap-3">
              {published.map((item) => (
                <ReviewCard key={item.id} item={item} onEdit={() => setEditing(item.id)} onDone={() => autoStore.remove(item.id)} />
              ))}
            </ul>
            <p className="t-small px-1 text-muted">Done and Clear list only remove listings from this screen; they stay on eBay.</p>
          </section>
        )}
        <BatchReviewSection />

        <nav className="card flex flex-col divide-y divide-line p-0" aria-label="More">
          <ToolLink href="/update-listings" icon="edit" title="Update live listings" />
          <ToolLink href="/buyer-messages" icon="bolt" title="Buyer messages" />
        </nav>
        {editItem && <EditPublishedSheet item={editItem} onClose={() => setEditing(null)} />}
      </main>
      <TabBar active="review" />
    </>
  );
}

/** A row of the "More" card at the bottom: another screen reached from Review. */
function ToolLink({ href, icon, title }: { href: string; icon: "edit" | "bolt"; title: string }) {
  return (
    <Link href={href} className="flex min-h-12 items-center gap-3 px-3 py-2">
      <Icon name={icon} size={20} className="text-brand-ink" />
      <span className="t-title flex-1">{title}</span>
      <Icon name="chevron" size={18} className="text-subtle" />
    </Link>
  );
}

/**
 * One published listing: cover, title and price, a one-line summary of the sales behind the price, and
 * "Ask Claude" (open on its own when few copies sold, so the seller can add details or photos for a more
 * accurate price; the answer goes to eBay with "Update eBay"). Edit, eBay and Done (removes it from Review).
 */
function ReviewCard({ item, onEdit, onDone }: { item: BatchItem; onEdit: () => void; onDone: () => void }) {
  const a = autoState(item);
  const d = a.draft;
  const why = needsMoreInfo(item);
  const [asking, setAsking] = useState(!!why);
  const [sales, setSales] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const cmp = d ? compareToComparables(d.price, a.priceCheck) : null;
  const cover = a.photos[0] ?? item.coverUrl;

  function keep(asked: Asked) {
    setMessage(null);
    autoStore.update(item.id, (x) => ({ ...x, auto: { ...autoState(x), asked } }));
  }

  async function sendAnswer(asked: Asked) {
    if (!d) return;
    setSending(true);
    setMessage(null);
    try {
      await reviseAutoListing(item, draftWithAnswer(d, asked), { asked, priceBasis: `Ask Claude: ${asked.answer}` });
      setMessage({ ok: true, text: "Updated on eBay." });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setSending(false);
    }
  }

  const changes = (x: Asked) => d && ((x.price !== null && Math.abs(x.price - d.price) >= 0.005) || (x.title !== null && x.title !== d.title));

  return (
    <li className="card flex flex-col gap-3 p-3">
      <div className="flex gap-3">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- eBay-hosted photo
          <img src={cover} alt="Front cover" className="h-20 w-20 shrink-0 rounded-lg border border-line bg-surface-2 object-cover" />
        ) : (
          <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-muted">
            <Icon name="disc" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">{d?.title ?? batchItemName(item)}</p>
          <p className="t-small mt-1">
            <b className="tabular-nums">{d ? formatMoney(d.price, "CAD") : ""}</b>
            {a.revisedAt && <span className="chip ml-2 bg-brand-soft py-0 text-brand-ink">Edited</span>}
          </p>
          <button type="button" className="link t-caption mt-0.5 py-1 text-left" aria-expanded={sales} onClick={() => setSales((o) => !o)}>
            {cmp
              ? `${cmp.count} ${cmp.basis === "sold" ? "sold" : "listed"}, median ${formatMoney(cmp.median, "CAD")}`
              : "No eBay copies found"}
            {" · "}
            {sales ? "hide" : "see them"}
          </button>
        </div>
      </div>
      {d && sales && <SoldComparison price={d.price} check={a.priceCheck} discogs={a.discogs} grade={priceGrade(item.condition)} />}
      {a.promotionError && <p className="notice notice-warn t-small">{a.promotionError}</p>}
      {d && asking && (
        <AskClaude
          asked={a.asked}
          intro={why ?? undefined}
          send={(note, photos) => request("/api/listing/ask", askRequest(item, note, photos))}
          onAnswer={keep}
          actions={(x) =>
            changes(x) ? (
              <button type="button" className="btn btn-primary mt-1" disabled={sending} onClick={() => sendAnswer(x)}>
                {sending ? <Spinner /> : <Icon name="check" size={18} />} Update eBay
                {x.price !== null && Math.abs(x.price - d.price) >= 0.005 ? ` to ${formatMoney(x.price, "CAD")}` : ""}
                {x.title !== null && x.title !== d.title ? " with the new title" : ""}
              </button>
            ) : null
          }
        />
      )}
      {message && <p className={`notice t-small ${message.ok ? "notice-ok" : "notice-bad"}`}>{message.text}</p>}
      {d && !asking && (
        <button type="button" className="btn btn-secondary w-full" onClick={() => setAsking(true)}>
          <Icon name="search" size={18} /> Ask Claude about this price
        </button>
      )}
      <div className="flex gap-2">
        <button type="button" className="btn btn-secondary flex-1" onClick={onEdit}>
          Edit
        </button>
        {item.listingUrl && (
          <a href={item.listingUrl} target="_blank" rel="noreferrer" className="btn btn-secondary flex-1" aria-label="Open on eBay">
            eBay <Icon name="external" size={16} />
          </a>
        )}
        <button type="button" className="btn btn-primary flex-1" onClick={onDone}>
          <Icon name="check" size={18} /> Done
        </button>
      </div>
    </li>
  );
}
