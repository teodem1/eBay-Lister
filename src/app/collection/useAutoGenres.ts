"use client";
/**
 * Claude picks each Collection CD's category. When Collection opens, CDs it has not
 * named yet (new ones, and the whole collection the first time) go to
 * /api/collection/genres, 40 per call, one call at a time. A failure stops it
 * until the screen opens again, so a broken key never loops.
 */
import { useEffect, useRef, useState } from "react";
import type { CollectionItem } from "@/lib/collection/collection";
import { genreBatch } from "@/lib/collection/genres";
import { collectionStore } from "@/lib/collection/store";

export function useAutoGenres(items: CollectionItem[], ready: boolean): { working: boolean } {
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const stopped = useRef(false);
  // CDs already sent this visit that Claude skipped: never resent in a loop.
  const tried = useRef(new Set<string>());

  useEffect(() => {
    if (!ready || busy.current || stopped.current) return;
    const batch = genreBatch(items.filter((i) => !tried.current.has(i.id)));
    if (!batch.length) return;
    busy.current = true;
    setWorking(true);
    batch.forEach((c) => tried.current.add(c.id));
    (async () => {
      try {
        const res = await fetch("/api/collection/genres", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cds: batch }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { picks?: { id: string; genre: string }[] };
        collectionStore.setGenres(data.picks ?? []);
      } catch {
        stopped.current = true;
      } finally {
        busy.current = false;
        setWorking(false);
      }
    })();
  }, [items, ready, working]);

  return { working };
}
