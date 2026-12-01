"use client";

import { ChevronDown, Crosshair, Footprints, LocateFixed, MapPin, RotateCcw } from "lucide-react";
import { useState } from "react";
import { formatDistance } from "@/lib/geo";
import type { RankedStop } from "@/lib/scoring";
import type { Mode } from "@/lib/types";
import { LineBadge } from "./LineBadge";
import { ModeIcons, modeLabel } from "./ModeIcon";

interface Props {
  selected: RankedStop | null;
  alternatives: RankedStop[];
  isManual: boolean;
  hasPosition: boolean;
  locationLabel: string;
  locationProblem: boolean;
  loading: boolean;
  onSelect: (stopId: string) => void;
  onAuto: () => void;
  onLocationClick: () => void;
  lineModes: Record<string, Mode>;
}

/** Dominantní hlavička s automaticky vybranou zastávkou a rychlým přepnutím na okolní. */
export function StopHeader({ lineModes, selected, alternatives, isManual, hasPosition, locationLabel, locationProblem, loading, onSelect, onAuto, onLocationClick }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <section className="card p-4" aria-label="Výchozí zastávka">
      <div className="mb-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onLocationClick}
          className={`chip ${locationProblem ? "bg-accent/15 text-accent" : "bg-card-2 text-muted"}`}
          aria-label="Změnit polohu"
        >
          {locationProblem ? <MapPin className="h-3.5 w-3.5" /> : <LocateFixed className="h-3.5 w-3.5" />}
          {locationLabel}
        </button>
        {isManual && (
          <button type="button" onClick={onAuto} className="chip bg-card-2 text-muted" aria-label="Vrátit automatický výběr zastávky">
            <RotateCcw className="h-3.5 w-3.5" /> Auto
          </button>
        )}
      </div>

      {selected ? (
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <ModeIcons modes={selected.stop.modes} className="h-6 w-6" />
              <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                {isManual ? "Vybraná zastávka" : `Nejlepší zastávka · ${modeLabel(selected.primaryMode).toLowerCase()}`}
              </span>
            </div>
            <h1 className="mt-1 break-words text-[1.75rem] font-extrabold leading-tight">{selected.stop.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              {hasPosition && (
                <span className="flex items-center gap-1 font-semibold text-ink">
                  <Footprints className="h-4 w-4" />
                  {formatDistance(selected.distanceM)} · {Math.max(1, Math.ceil(selected.walkMin))} min chůze
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {selected.stop.lines.slice(0, 14).map((l) => (
                <LineBadge key={l} line={l} mode={lineModes[l] ?? "bus"} night={l.startsWith("N")} size="sm" />
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="btn-soft h-12 shrink-0 flex-col gap-0 px-3 text-xs"
            aria-expanded={open}
            aria-controls="nearby-stops"
          >
            <ChevronDown className={`h-5 w-5 transition-transform ${open ? "rotate-180" : ""}`} />
            Okolí
          </button>
        </div>
      ) : (
        <div className="py-2">
          <p className="text-lg font-bold">{loading ? "Hledám nejbližší zastávku…" : "Zastávka zatím není vybraná"}</p>
          {!loading && (
            <button type="button" onClick={onLocationClick} className="btn-primary mt-3 w-full">
              <Crosshair className="h-5 w-5" /> Vybrat zastávku nebo polohu
            </button>
          )}
        </div>
      )}

      {open && selected && (
        <ul id="nearby-stops" className="mt-3 animate-fade-in divide-y divide-line overflow-hidden rounded-xl border border-line">
          {alternatives.length === 0 && <li className="p-3 text-sm text-muted">V okolí nejsou další zastávky.</li>}
          {alternatives.map((r) => (
            <li key={r.stop.id}>
              <button
                type="button"
                className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left active:bg-card-2"
                onClick={() => {
                  onSelect(r.stop.id);
                  setOpen(false);
                }}
              >
                <ModeIcons modes={r.stop.modes} className="h-5 w-5" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{r.stop.name}</span>
                  <span className="block truncate text-xs text-muted">linky {r.stop.lines.filter((l) => !l.startsWith("N")).slice(0, 8).join(", ")}</span>
                </span>
                {hasPosition && (
                  <span className="text-right text-sm tabular-nums text-muted">
                    {formatDistance(r.distanceM)}
                    <span className="block text-xs">{Math.max(1, Math.ceil(r.walkMin))} min</span>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
