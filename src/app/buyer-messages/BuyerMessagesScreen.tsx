"use client";

import { useEffect, useState } from "react";
import { AppBar, Icon, Spinner } from "@/components/ui";
import { BODY_MAX, SUBJECT_MAX, type MessageSettings, type SentEntry } from "@/lib/buyerMessages/messages";

interface State {
  settings: MessageSettings;
  recent: SentEntry[];
  scheduled: boolean;
}

interface CheckResult {
  on: boolean;
  checked: number;
  sent: string[];
  failed: { orderId: string; error: string }[];
}

async function readState(): Promise<State> {
  const res = await fetch("/api/buyer-messages");
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Buyer messages could not be read.");
  return data;
}

const STATUS: Record<SentEntry["status"], string> = { sent: "Sent", sending: "Sending", failed: "Failed" };

/**
 * Buyer messages: when a buyer pays for one CD, the app sends them the seller's eBay message about adding more CDs to
 * the same box with free shipping. On/off, the message itself, a "Check now" and the latest messaged orders.
 */
export default function BuyerMessagesScreen() {
  const [state, setState] = useState<State | null>(null);
  const [on, setOn] = useState(false);
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"saving" | "checking" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const show = (data: State) => {
    setState(data);
    setOn(data.settings.on);
    setSubject(data.settings.subject);
    setText(data.settings.text);
  };
  const load = () => readState().then(show);

  useEffect(() => {
    let alive = true;
    readState().then(
      (data) => alive && show(data),
      (e: Error) => alive && setError(e.message),
    );
    return () => {
      alive = false;
    };
  }, []);

  const changed = !!state && (on !== state.settings.on || subject !== state.settings.subject || text !== state.settings.text);

  async function save() {
    setBusy("saving");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/buyer-messages", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on, subject, text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save.");
      await load();
      setNotice(on ? "Saved. New one-CD orders get this message." : "Saved. Messages are off.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function check() {
    setBusy("checking");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/buyer-messages/check", { method: "POST" });
      const data: CheckResult & { error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error ?? "The check failed.");
      await load();
      setNotice(
        !data.on
          ? "Messages are off, so nothing was sent."
          : `${data.checked} order${data.checked === 1 ? "" : "s"} not shipped yet. ${data.sent.length} message${data.sent.length === 1 ? "" : "s"} sent${data.failed.length ? `, ${data.failed.length} failed` : ""}.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <AppBar title="Buyer messages" back={{ href: "/review", label: "Back to Review" }} />
      <main className="page flex flex-col gap-4 pt-3">
        <p className="t-small px-1 text-muted">
          When a buyer pays for one CD, they get this eBay message before you ship, once per order and at most once a
          month per buyer. Orders with several CDs, older than 48 hours, shipped or cancelled are left alone.
        </p>

        {error && <p className="notice notice-bad t-small">{error}</p>}
        {notice && <p className="notice notice-ok t-small">{notice}</p>}

        {!state ? (
          !error && <div className="skeleton h-64" />
        ) : (
          <>
            <section className="card flex flex-col gap-3 p-4">
              <button
                type="button"
                role="switch"
                aria-checked={on}
                onClick={() => setOn((v) => !v)}
                className="flex min-h-12 w-full items-center justify-between gap-3 text-left font-medium"
              >
                Message one-CD buyers
                <span className="switch" aria-hidden />
              </button>
              <label className="flex flex-col gap-1">
                <span className="t-small font-medium">Subject</span>
                <input className="field" value={subject} maxLength={SUBJECT_MAX} onChange={(e) => setSubject(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="t-small font-medium">Message</span>
                <textarea className="field min-h-72" value={text} maxLength={BODY_MAX} onChange={(e) => setText(e.target.value)} />
                <span className="t-caption text-muted">
                  {text.length} / {BODY_MAX}. Leave out links, emails and phone numbers: eBay blocks messages with them.
                </span>
              </label>
              <button type="button" className="btn btn-primary" disabled={!changed || busy !== null} onClick={save}>
                {busy === "saving" ? <Spinner /> : "Save"}
              </button>
            </section>

            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="t-headline">Messaged orders</h2>
                <button type="button" className="link t-small px-1 py-1" disabled={busy !== null || changed} onClick={check}>
                  {busy === "checking" ? "Checking…" : "Check now"}
                </button>
              </div>
              {!state.scheduled && (
                <p className="notice notice-warn t-small">
                  Automatic checks are not set up yet (CRON_SECRET). Until then, orders are only checked when you tap Check now.
                </p>
              )}
              {state.recent.length === 0 ? (
                <p className="card t-small p-4 text-muted">No buyer messaged yet.</p>
              ) : (
                <ul className="card flex flex-col divide-y divide-line px-4">
                  {state.recent.map((e) => (
                    <li key={e.orderId} className="flex items-start gap-3 py-3">
                      <Icon name={e.status === "sent" ? "check" : e.status === "failed" ? "alert" : "clock"} size={18} className="mt-0.5 text-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="t-small block truncate font-medium">{e.title}</span>
                        <span className="t-caption block text-muted">
                          {e.buyer} · {STATUS[e.status]} {new Date(e.at).toLocaleString()}
                        </span>
                        {e.error && <span className="t-caption block text-muted">{e.error}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}
