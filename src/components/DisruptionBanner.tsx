"use client";

import { AlertTriangle, ChevronRight } from "lucide-react";
import type { Disruption } from "@/lib/types";

/** Výstražná karta – jen při mimořádnosti na linkách relevantních pro uživatele. */
export function DisruptionBanner({ items, onOpen }: { items: Disruption[]; onOpen: () => void }) {
  if (items.length === 0) return null;
  const lines = [...new Set(items.flatMap((i) => i.lines))].slice(0, 5);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full animate-fade-in items-center gap-3 rounded-2xl bg-warn/15 px-3 py-2.5 text-left ring-1 ring-warn/30 transition active:scale-[.99]"
      aria-label="Zobrazit mimořádnosti"
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-warn text-black">
        <AlertTriangle className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold">{items.length === 1 ? items[0].title : `${items.length} ${items.length < 5 ? "mimořádnosti" : "mimořádností"} na tvých linkách`}</span>
        {lines.length > 0 && <span className="block truncate text-xs text-muted">linky {lines.join(", ")}</span>}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </button>
  );
}
