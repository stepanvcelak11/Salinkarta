"use client";

import { ArrowRight, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { useApi } from "@/hooks/useApi";
import { byDirection, withDelays, type LiveDep } from "@/lib/liveDepartures";
import { formatClock } from "@/lib/time";
import type { DeparturesResponse, Stop } from "@/lib/types";
import { LineBadge } from "./LineBadge";

/** „teď“, „2 min“, nebo čas u vzdálenějších odjezdů */
export function depLabel(d: LiveDep, now: number): string {
  const min = (d.expected - now) / 60_000;
  if (min < 0.5) return "teď";
  if (min < 60) return `${Math.round(min)} min`;
  return formatClock(d.expected);
}

/** Tečka „živě“: zpoždění je odhadnuté z poloh vozů. */
export function LiveDot({ delay }: { delay: number | null }) {
  if (delay === null) return null;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${delay >= 2 ? "text-warn" : "text-ok"}`} title="Odhad podle živých poloh vozů">
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60 motion-reduce:hidden" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" />
      </span>
      {delay >= 1 ? `+${delay}` : "včas"}
    </span>
  );
}

interface Props {
  stop: Stop | null;
  now: number;
  delays: Map<string, number> | null;
  /** kolik směrů ukázat */
  max?: number;
  onAll?: () => void;
  title?: string;
  compact?: boolean;
}

/** Nejbližší odjezdy ze zastávky podle směru (linka → cíl), s živým zpožděním. */
export function NextDepartures({ stop, now, delays, max = 5, onAll, title = "Odjíždí odsud", compact = false }: Props) {
  const { data, loading, error } = useApi<DeparturesResponse>(stop ? `/api/departures?stop=${encodeURIComponent(stop.id)}&limit=50&horizon=90` : null, 60_000, stop?.id);
  // minutu po minutě stačí přepočítat při změně `now`/zpoždění
  const groups = useMemo(() => byDirection(withDelays(data?.departures ?? [], delays, now)), [data, delays, now]);
  const shown = groups.slice(0, max);
  if (!stop) return null;

  return (
    <section className={compact ? "" : "card overflow-hidden"} aria-label={`${title} – ${stop.name}`}>
      <div className={`flex items-center justify-between gap-2 ${compact ? "mb-1.5" : "px-4 pb-1 pt-3"}`}>
        <h2 className="text-[13px] font-extrabold uppercase tracking-wider text-muted">{title}</h2>
        {delays && <span className="text-[11px] font-semibold text-muted">živě podle poloh vozů</span>}
      </div>
      {loading && !data && <div className={`${compact ? "" : "mx-4 mb-4"} h-24 animate-pulse rounded-xl bg-card-2`} />}
      {error && !data && <p className={`${compact ? "" : "px-4 pb-4"} text-sm text-muted`}>{error}</p>}
      {data && (
        <ul className={compact ? "divide-y divide-line/60" : "divide-y divide-line/60 px-4"}>
          {shown.map((g) => {
            const [a, b] = g.next;
            return (
              <li key={g.key} className="flex items-center gap-3 py-2.5">
                <LineBadge line={g.line} mode={g.mode} night={g.night} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-sm font-semibold">
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted" />
                    <span className="truncate">{g.headsign}</span>
                  </span>
                  <span className="flex items-center gap-2 text-[11px] text-muted">
                    {g.platform && <span>nást. {g.platform}</span>}
                    <LiveDot delay={a.delayMin} />
                    {a.delayMin !== null && a.delayMin >= 1 && <span className="line-through opacity-70">{formatClock(a.departure)}</span>}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={`block text-base font-extrabold tabular-nums leading-tight ${(a.expected - now) / 60_000 < 1.5 ? "text-accent" : ""}`}>{depLabel(a, now)}</span>
                  {b && <span className="block text-[11px] font-semibold tabular-nums text-muted">pak {depLabel(b, now)}</span>}
                </span>
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-3 text-sm text-muted">V nejbližší hodině a půl odsud nic nejede.</li>}
        </ul>
      )}
      {onAll && data && groups.length > 0 && (
        <button type="button" onClick={onAll} className={`flex w-full items-center justify-center gap-1 text-xs font-bold text-accent ${compact ? "mt-1 py-2" : "border-t border-line/60 py-2.5"}`}>
          Všechny odjezdy{groups.length > max ? ` (+${groups.length - max} směrů)` : ""} <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}
    </section>
  );
}
