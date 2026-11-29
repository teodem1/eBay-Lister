"use client";

import { useState, type ReactNode } from "react";
import { Icon, Spinner } from "@/components/ui";
import ComparableSheet from "@/app/listing/ComparableSheet";
import { formatMoney } from "@/app/listing/priceRequest";
import { followUpNote, request } from "@/app/update-listings/batchView";
import type { Comparable, Proposal } from "@/lib/listing/types";
import { takeItemPhoto } from "@/lib/native/camera";
import { resizeImage } from "@/lib/resize-image";

/** Ask Claude takes up to 3 photos of the seller's copy (disc, back cover, matrix...). */
const MAX_PHOTOS = 3;
type AskPhoto = { url: string; mediaType: "image/jpeg"; data: string };

async function toAskPhoto(file: File): Promise<AskPhoto> {
  // 1568 px is the most Claude looks at; JPEG keeps 3 photos well under the request size limit.
  const blob = await resizeImage(file, 1568, 0.85);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { url: URL.createObjectURL(blob), mediaType: "image/jpeg", data: btoa(binary) };
}

export type Asked = NonNullable<Proposal["asked"]>;
type AskReply = { ok: boolean; status: number; data: { asked?: Asked; error?: string } };
type AskSend = (note: string, photos: { mediaType: "image/jpeg"; data: string }[]) => Promise<AskReply>;

/**
 * Under a proposal in Review: the stored sales it was priced from (tap one for photos and details;
 * sales Claude found matching the seller's copy are marked and listed first), and "Ask Claude".
 */
export function SalesList({ sku, matching }: { sku: string; matching: string[] }) {
  const [state, setState] = useState<{ sales: Comparable[]; savedAt: string | null; partial: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Comparable | null>(null);

  async function toggle() {
    if (open) return setOpen(false);
    setOpen(true);
    if (state) return;
    setLoading(true);
    const res = await request<{ sales?: Comparable[]; savedAt?: string | null; partial?: boolean; error?: string }>(
      `/api/batch/sales?sku=${encodeURIComponent(sku)}`,
    );
    setLoading(false);
    if (res.ok) setState({ sales: res.data.sales ?? [], savedAt: res.data.savedAt ?? null, partial: !!res.data.partial });
    else setError(res.data.error ?? `Error ${res.status}`);
  }

  const match = new Set(matching);
  const sales = [...(state?.sales ?? [])].sort((a, b) => Number(match.has(b.itemId)) - Number(match.has(a.itemId)));
  return (
    <div className="flex flex-col gap-2">
      <button type="button" className="link t-small self-start px-1 py-1" onClick={toggle}>
        {open ? "Hide the sales" : `Show the sales${state ? ` (${state.sales.length})` : ""}`}
      </button>
      {open && loading && <Spinner />}
      {open && error && <p className="notice notice-warn t-small">{error}</p>}
      {open && state && (
        <>
          <p className="t-caption text-muted">
            {state.sales.length
              ? `Sold copies in your grade${state.savedAt ? `, saved ${state.savedAt.slice(0, 10)}` : ""}${state.partial ? " (latest sales only)" : ""}. Tap one to compare.`
              : "No stored sales for this listing."}
          </p>
          <ul className="flex flex-col gap-2">
            {sales.map((s) => (
              <li key={s.itemId}>
                <button
                  type="button"
                  className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left ${match.has(s.itemId) ? "border-accent bg-surface-2" : "border-line"}`}
                  onClick={() => setDetail(s)}
                >
                  {s.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- eBay-hosted photo
                    <img src={s.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-lg border border-line bg-surface-2 object-cover" />
                  ) : (
                    <span className="h-12 w-12 shrink-0 rounded-lg border border-line bg-surface-2" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="t-small block truncate">{s.title}</span>
                    <span className="t-caption text-muted">
                      {formatMoney(s.price.value, s.price.currency)}
                      {s.soldDate ? ` · ${s.soldDate.slice(0, 10)}` : ""}
                      {s.condition ? ` · ${s.condition}` : ""}
                      {match.has(s.itemId) ? " · matches your copy" : ""}
                    </span>
                  </span>
                  <Icon name="chevron" size={16} className="text-subtle" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {detail && <ComparableSheet item={detail} sold onClose={() => setDetail(null)} />}
    </div>
  );
}

/**
 * "Ask Claude": the seller's note and up to 3 photos of their copy go to Claude, who re-weighs the price
 * against the stored sales. `send` posts them (a batch proposal or a new Auto listing); the answer's
 * title fills nothing until the seller taps "Use this title" (`onUse`) or the caller's own `actions`.
 */
export function AskClaude({
  sku,
  send,
  asked,
  intro,
  onAnswer,
  onUse,
  actions,
}: {
  /** A batch proposal's SKU: asks through /api/batch/ask. */
  sku?: string;
  /** Or how to ask, for anything else. */
  send?: AskSend;
  asked?: Asked;
  /** Shown above the note box, e.g. why Claude needs more details. */
  intro?: string;
  onAnswer: (a: Asked) => void;
  onUse?: (a: Asked) => void;
  /** Replaces "Use this title" under the answer. */
  actions?: (a: Asked) => ReactNode;
}) {
  const [note, setNote] = useState(asked?.note ?? "");
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [photos, setPhotos] = useState<AskPhoto[]>([]);
  const [shooting, setShooting] = useState(false);
  const money = (n: number | null) => (n === null ? "no change" : formatMoney(n, "CAD"));

  async function addPhoto() {
    setError("");
    setShooting(true);
    try {
      const file = await takeItemPhoto();
      if (file) {
        const photo = await toAskPhoto(file);
        setPhotos((cur) => [...cur, photo].slice(0, MAX_PHOTOS));
      }
    } catch (err) {
      setError(`The photo could not be taken: ${err instanceof Error ? err.message : String(err)}`);
    }
    setShooting(false);
  }

  function removePhoto(url: string) {
    URL.revokeObjectURL(url);
    setPhotos((cur) => cur.filter((p) => p.url !== url));
  }

  async function ask(text = note) {
    if (!text.trim() && !photos.length) return setError("Write what you know about your copy or add a photo first.");
    setBusy(true);
    setError("");
    const sent = photos.map(({ mediaType, data }) => ({ mediaType, data }));
    const res: AskReply = send
      ? await send(text.trim(), sent)
      : await request<{ asked?: Asked; error?: string }>("/api/batch/ask", { sku, note: text.trim(), photos: sent });
    setBusy(false);
    if (res.ok && res.data.asked) {
      setReplies({});
      onAnswer(res.data.asked);
    } else setError(res.data.error ?? `Error ${res.status}`);
  }

  async function answerAndAsk(questions: string[]) {
    const next = followUpNote(note, questions.map((q) => ({ question: q, answer: replies[q] ?? "" })));
    if (next === note.trim()) return setError("Answer at least one question first.");
    setNote(next);
    await ask(next);
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line p-2">
      {intro && <p className="t-small">{intro}</p>}
      <label className="flex flex-col gap-1">
        <span className="t-caption text-muted">Ask Claude: add details about your copy (extras, pressing, defects)</span>
        <textarea className="field min-h-16" maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Working LED spine, booklet included" />
      </label>
      {photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map((ph, i) => (
            <div key={ph.url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ph.url} alt={`Photo ${i + 1} of your copy`} className="h-20 w-20 rounded-lg border border-line object-cover" />
              <button
                type="button"
                className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface"
                aria-label={`Remove photo ${i + 1}`}
                onClick={() => removePhoto(ph.url)}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => ask()}>
          {busy ? <Spinner /> : <Icon name="search" size={18} />} Ask Claude
        </button>
        {photos.length < MAX_PHOTOS && (
          <button type="button" className="btn btn-secondary" disabled={busy || shooting} onClick={addPhoto}>
            {shooting ? <Spinner /> : <Icon name="camera" size={18} />} {photos.length ? "Another photo" : "Add photo"}
          </button>
        )}
      </div>
      <p className="t-caption text-muted">Photos of the disc, back cover or matrix help Claude find your pressing.</p>
      {error && <p className="notice notice-warn t-small">{error}</p>}
      {asked && (
        <div className="flex flex-col gap-1">
          <p className="t-small">{asked.answer}</p>
          <p className="t-caption text-muted">
            New price {money(asked.price)}
            {asked.previousPrice !== null && asked.previousPrice !== asked.price ? ` (was ${money(asked.previousPrice)})` : ""}
            {asked.title ? ` · suggested title: ${asked.title}` : ""}
          </p>
          {actions
            ? actions(asked)
            : asked.title &&
              onUse && (
                <button type="button" className="link t-small self-start px-1 py-1" onClick={() => onUse(asked)}>
                  Use this title
                </button>
              )}
          {(asked.questions?.length ?? 0) > 0 && (
            <div className="flex flex-col gap-2">
              <p className="t-caption text-muted">For a more accurate price, Claude needs to know:</p>
              {asked.questions!.map((q) => (
                <label key={q} className="flex flex-col gap-1">
                  <span className="t-small">{q}</span>
                  <input
                    className="field"
                    maxLength={200}
                    value={replies[q] ?? ""}
                    onChange={(e) => setReplies({ ...replies, [q]: e.target.value })}
                  />
                </label>
              ))}
              <button type="button" className="btn btn-secondary self-start" disabled={busy} onClick={() => answerAndAsk(asked.questions!)}>
                {busy ? <Spinner /> : null} Answer and ask again
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
