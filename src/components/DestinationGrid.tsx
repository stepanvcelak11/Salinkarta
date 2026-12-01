"use client";

import { Sparkles } from "lucide-react";
import type { Destination } from "@/lib/settings";
import { DestinationIcon } from "./DestinationIcon";

/** Mřížka velkých dlaždic cílů (2 sloupce) pro ovládání palcem. */
export function DestinationGrid({ destinations, promotedId, onPick, disabled }: { destinations: Destination[]; promotedId: string | null; onPick: (d: Destination) => void; disabled: boolean }) {
  return (
    <section aria-label="Cíle" className="grid grid-cols-2 gap-3">
      {destinations.map((d, i) => {
        const promoted = d.id === promotedId && i === 0;
        return (
          <button
            key={d.id}
            type="button"
            disabled={disabled}
            onClick={() => onPick(d)}
            className={`card relative flex min-h-[104px] flex-col items-start justify-between p-4 text-left transition active:scale-[.97] disabled:opacity-60 ${
              promoted ? "ring-2 ring-accent" : ""
            }`}
          >
            <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${promoted ? "bg-accent text-white" : "bg-card-2 text-ink"}`}>
              <DestinationIcon icon={d.icon} />
            </span>
            <span className="mt-2 w-full">
              <span className="block truncate text-lg font-bold leading-tight">{d.label}</span>
              <span className="block truncate text-xs text-muted">{d.placeName}</span>
            </span>
            {promoted && (
              <span className="chip absolute right-2 top-2 bg-accent/10 text-[10px] text-accent">
                <Sparkles className="h-3 w-3" /> Teď
              </span>
            )}
          </button>
        );
      })}
    </section>
  );
}
