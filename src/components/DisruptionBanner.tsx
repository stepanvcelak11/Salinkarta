"use client";

import { AlertTriangle, ChevronRight } from "lucide-react";
import type { Disruption } from "@/lib/types";

/** Výstražný banner – zobrazí se jen při mimořádnosti na linkách relevantních pro uživatele. */
export function DisruptionBanner({ items, onOpen }: { items: Disruption[]; onOpen: () => void }) {
  if (items.length === 0) return null;
  const lines = [...new Set(items.flatMap((i) => i.lines))].slice(0, 6);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full animate-slide-down items-center gap-2 bg-warn px-4 py-2 text-left text-sm font-semibold text-black"
      aria-label="Zobrazit mimořádnosti"
    >
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">
        {items.length === 1 ? items[0].title : `${items.length} mimořádnosti na tvých linkách`}
        {lines.length > 0 && <span className="font-normal"> · linky {lines.join(", ")}</span>}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0" />
    </button>
  );
}
