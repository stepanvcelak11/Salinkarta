"use client";

import { Box, ChevronDown, Clock3, Crosshair, Footprints, LocateFixed, MapPin, RotateCcw } from "lucide-react";
import { useState } from "react";
import { shownWalkMinutes } from "@/lib/catch";
import { formatDistance } from "@/lib/geo";
import type { RankedStop } from "@/lib/scoring";
import type { Mode } from "@/lib/types";
import { LineBadge } from "./LineBadge";
import { ModeIcon, ModeIcons, modeLabel } from "./ModeIcon";

interface Props {
  selected: RankedStop | null;
  alternatives: RankedStop[];
  isManual: boolean;
  /** pravděpodobnost, že stojíš přímo u této zastávky (z polohy a její střední chyby) */
  atStopP?: number | null;
  hasPosition: boolean;
  /** stojíš na vybrané zastávce (podle GPS a obrysů domů) */
  here?: boolean;
  locationLabel: string;
  locationProblem: boolean;
  loading: boolean;
  lineModes: Record<string, Mode>;
  onSelect: (stopId: string) => void;
  onAuto: () => void;
  onLocationClick: () => void;
  onDepartures: () => void;
  on3d?: () => void;
}

const HERO: Record<Mode, string> = {
  tram: "from-tram/15 to-transparent",
  trolleybus: "from-trolley/15 to-transparent",
  bus: "from-bus/15 to-transparent",
};
const ICON_BG: Record<Mode, string> = { tram: "bg-tram", trolleybus: "bg-trolley", bus: "bg-bus" };

/** Karta s automaticky vybranou zastávkou a rychlým přepnutím na okolní. */
export function StopHeader({ selected, alternatives, isManual, atStopP = null, hasPosition, here = false, locationLabel, locationProblem, loading, lineModes, onSelect, onAuto, onLocationClick, onDepartures, on3d }: Props) {
  const [open, setOpen] = useState(false);
  const dayLines = selected ? selected.stop.lines.filter((l) => !l.startsWith("N")) : [];
  const shown = dayLines.slice(0, 10);

  return (
    <section className={`card overflow-hidden bg-gradient-to-br ${selected ? HERO[selected.primaryMode] : ""}`} aria-label="Výchozí zastávka">
      <div className="p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onLocationClick}
            className={`chip ${locationProblem ? "bg-accent/15 text-accent" : "bg-card-2/80 text-muted"}`}
            aria-label={`${locationLabel} – změnit polohu`}
          >
            {locationProblem ? <MapPin className="h-3.5 w-3.5" /> : <LocateFixed className="h-3.5 w-3.5" />}
            {locationLabel}
          </button>
          {isManual && (
            <button type="button" onClick={onAuto} className="chip bg-card-2/80 text-muted" aria-label="Automaticky – vrátit automatický výběr zastávky">
              <RotateCcw className="h-3.5 w-3.5" /> Automaticky
            </button>
          )}
        </div>

        {selected ? (
          <>
            <div className="flex items-center gap-3">
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm ${ICON_BG[selected.primaryMode]}`}>
                <ModeIcon mode={selected.primaryMode} className="h-[22px] w-[22px]" colored={false} />
              </span>
              <div className="min-w-0 flex-1" style={{ containerType: "inline-size" }}>
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
                  {isManual ? "Vybraná zastávka" : atStopP !== null ? (atStopP >= 0.5 ? `Stojíš tady · jistota ${Math.round(atStopP * 100)} %` : "Nejspíš stojíš tady") : `Tvoje zastávka · ${modeLabel(selected.primaryMode).toLowerCase()}`}
                </p>
                {/* v úzkém sloupci (na šířku) se písmo zmenší, aby se název vešel celý */}
                <h1 lang="cs" className="line-clamp-2 hyphens-auto break-words font-extrabold leading-tight tracking-tight" style={{ fontSize: "clamp(1.05rem, 15cqi, 1.5rem)" }}>{selected.stop.name}</h1>
              </div>
              <div className="flex shrink-0 gap-1.5">
                {on3d && (
                  <button type="button" onClick={on3d} className="flex flex-col items-center gap-0.5 rounded-xl bg-card/80 px-2.5 py-1.5 text-[11px] font-bold text-ink shadow-sm active:scale-95" aria-label="3D – zastávka ve 3D">
                    <Box className="h-4 w-4 text-trolley" />
                    3D
                  </button>
                )}
                <button type="button" onClick={onDepartures} className="flex flex-col items-center gap-0.5 rounded-xl bg-card/80 px-2.5 py-1.5 text-[11px] font-bold text-ink shadow-sm active:scale-95" aria-label="Odjezdy – odjezdová tabule">
                  <Clock3 className="h-4 w-4 text-accent" />
                  Odjezdy
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {hasPosition && (
                <span className="chip bg-ink text-bg">
                  <Footprints className="h-3.5 w-3.5" />
                  {here ? "jsi na zastávce" : `${shownWalkMinutes(selected.walkMin)} min · ${formatDistance(selected.distanceM)}`}
                </span>
              )}
              <ModeIcons modes={selected.stop.modes} className="h-4 w-4" />
            </div>
            <div className="mt-3 flex flex-wrap gap-1">
              {shown.map((l) => (
                <LineBadge key={l} line={l} mode={lineModes[l] ?? "bus"} size="xs" />
              ))}
              {dayLines.length > shown.length && <span className="chip bg-card-2 px-1.5 py-0.5 text-[11px] text-muted">+{dayLines.length - shown.length}</span>}
            </div>
          </>
        ) : (
          <div className="py-1">
            <p className="text-lg font-bold">{loading ? "Hledám nejbližší zastávku…" : "Zastávka zatím není vybraná"}</p>
            {!loading && (
              <button type="button" onClick={onLocationClick} className="btn-primary mt-3 w-full">
                <Crosshair className="h-5 w-5" /> Vybrat zastávku nebo polohu
              </button>
            )}
          </div>
        )}
      </div>

      {selected && (
        <>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="flex w-full items-center justify-between border-t border-line/70 px-4 py-2.5 text-sm font-semibold text-muted active:bg-card-2"
            aria-expanded={open}
            aria-controls="nearby-stops"
          >
            <span>{open ? "Skrýt okolní zastávky" : `Další zastávky v okolí (${alternatives.length})`}</span>
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            <ul id="nearby-stops" className="animate-fade-in divide-y divide-line/70 border-t border-line/70">
              {alternatives.length === 0 && <li className="px-4 py-3 text-sm text-muted">V okolí nejsou další zastávky.</li>}
              {alternatives.map((r) => (
                <li key={r.stop.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-card-2"
                    onClick={() => {
                      onSelect(r.stop.id);
                      setOpen(false);
                    }}
                  >
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white ${ICON_BG[r.primaryMode]}`}>
                      <ModeIcon mode={r.primaryMode} className="h-4 w-4" colored={false} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{r.stop.name}</span>
                      <span className="block truncate text-xs text-muted">{r.stop.lines.filter((l) => !l.startsWith("N")).slice(0, 8).join(" · ")}</span>
                    </span>
                    {hasPosition && <span className="shrink-0 text-xs font-semibold tabular-nums text-muted">{shownWalkMinutes(r.walkMin)} min</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
