"use client";

import { CalendarDays, Monitor, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { formatClock, formatIn, serviceNote } from "@/lib/time";
import type { DeparturesResponse, Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { LineBadge } from "../LineBadge";
import { SourceNote } from "../SourceNote";
import { LiveDot, depLabel } from "../NextDepartures";
import { byDirection, withDelays, type LiveDep } from "@/lib/liveDepartures";

/** „8, 14, 22 min“ – nebo plné popisky, když jsou mezi nimi i časy */
function laterLabel(ds: LiveDep[], now: number): string {
  const l = ds.map((d) => depLabel(d, now));
  return l.every((x) => x.endsWith(" min")) ? `${l.map((x) => x.slice(0, -4)).join(", ")} min` : l.join(", ");
}

const collator = new Intl.Collator("cs", { numeric: true });

/** Odjezdová tabule: všechny nejbližší odjezdy z vybrané zastávky. */
export function DeparturesSheet({ open, onClose, stop, now, onBoard, delays = null }: { open: boolean; onClose: () => void; stop: Stop | null; now: number; onBoard?: () => void; delays?: Map<string, number> | null }) {
  const [line, setLine] = useState<string>("all");
  const [view, setView] = useState<"time" | "dir">("time");
  useEffect(() => setLine("all"), [stop?.id]);
  const { data, error, loading, reload } = useApi<DeparturesResponse>(open && stop ? `/api/departures?stop=${encodeURIComponent(stop.id)}&limit=60&horizon=120` : null, 60_000);

  const lines = useMemo(() => [...new Set((data?.departures ?? []).map((d) => d.line))].sort(collator.compare), [data]);
  const live = useMemo(() => withDelays(data?.departures ?? [], delays, now), [data, delays, now]);
  const items = live.filter((d) => line === "all" || d.line === line).slice(0, 30);
  const groups = useMemo(() => byDirection(live.filter((d) => line === "all" || d.line === line), 4), [live, line]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      tall
      title={stop ? `Odjezdy · ${stop.name}` : "Odjezdy"}
      subtitle={live[0] && live[0].expected - now > 100 * 60_000 ? "Nejbližší odjezdy podle jízdního řádu" : delays ? "Nejbližší 2 hodiny · zpoždění živě podle poloh vozů" : "Podle jízdního řádu na nejbližší 2 hodiny"}
      footer={
        <div className="flex gap-2">
          <button type="button" className="btn-soft flex-1" onClick={reload} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Obnovit
          </button>
          {onBoard && stop && (
            <button type="button" className="btn-soft flex-1" onClick={onBoard}>
              <Monitor className="h-4 w-4 shrink-0" /> Velká tabule
            </button>
          )}
        </div>
      }
    >
      {live[0] && live[0].expected - now > 100 * 60_000 && (
        <p role="note" className="mb-3 rounded-xl bg-card-2 px-3 py-2 text-[13px] font-medium">Teď odsud nic nejede – nejbližší odjezd v {formatClock(live[0].expected)} (za {formatIn((live[0].expected - now) / 60_000)}).</p>
      )}
      {serviceNote(now) && <p role="note" className="mb-3 flex items-start gap-2 rounded-xl bg-warn/10 px-3 py-2 text-[13px] font-medium"><CalendarDays aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warn" /> {serviceNote(now)}</p>}
      {lines.length > 1 && (
        <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
          <button type="button" onClick={() => setLine("all")} className={`chip shrink-0 py-1.5 ${line === "all" ? "bg-ink text-bg" : "bg-card-2 text-muted"}`}>
            Vše
          </button>
          {lines.map((l) => {
            const d = data!.departures.find((x) => x.line === l)!;
            return (
              <button key={l} type="button" onClick={() => setLine(l)} className={`shrink-0 rounded-lg p-0.5 ${line === l ? "ring-2 ring-ink" : "opacity-80"}`}>
                <LineBadge line={l} mode={d.mode} night={d.night} size="sm" />
              </button>
            );
          })}
        </div>
      )}
      <div role="radiogroup" aria-label="Řazení" className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-card-2 p-1 text-xs font-bold">
        {([["time", "Podle času"], ["dir", "Podle směru"]] as const).map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={`rounded-lg py-1.5 ${view === v ? "bg-card text-ink shadow-sm" : "text-muted"}`}>
            {l}
          </button>
        ))}
      </div>
      {data && view === "dir" && (
        <ul className="card divide-y divide-line/70 overflow-hidden">
          {groups.map((g) => (
            <li key={g.key} className="flex items-center gap-3 px-3.5 py-2.5">
              <LineBadge line={g.line} mode={g.mode} night={g.night} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{g.headsign}</span>
                <span className="flex items-center gap-2 text-[11px] text-muted">
                  {g.platform && <span>nástupiště {g.platform}</span>}
                  <LiveDot delay={g.next[0].delayMin} />
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className={`block text-base font-extrabold tabular-nums leading-tight ${(g.next[0].expected - now) / 60_000 < 1.5 ? "text-accent" : ""}`}>{depLabel(g.next[0], now)}</span>
                {g.next.length > 1 && (
                  <span className="block text-[11px] font-semibold tabular-nums text-muted">
                    pak {laterLabel(g.next.slice(1), now)}
                  </span>
                )}
              </span>
            </li>
          ))}
          {groups.length === 0 && <li className="p-4 text-sm text-muted">V nejbližších 2 hodinách odsud nic nejede.</li>}
        </ul>
      )}
      {loading && !data && <div className="h-40 animate-pulse rounded-2xl bg-card-2" />}
      {error && !data && <p className="card p-4 text-sm text-muted">{error}</p>}
      {data && view === "time" && (
        <ul className="card divide-y divide-line/70 overflow-hidden">
          {items.map((d) => {
            const min = (d.expected - now) / 60_000;
            return (
              <li key={d.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <LineBadge line={d.line} mode={d.mode} night={d.night} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{d.headsign}</span>
                  <span className="flex items-center gap-2 text-[11px] text-muted">
                    {d.platform?.code && <span>nástupiště {d.platform.code}</span>}
                    <LiveDot delay={d.delayMin} />
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-sm font-extrabold tabular-nums">
                    {d.delayMin ? <span className="mr-1 text-[11px] font-semibold text-muted line-through">{formatClock(d.departure)}</span> : null}
                    {formatClock(d.expected)}
                  </span>
                  <span className={`block text-[11px] font-semibold ${min < 3 ? "text-warn" : "text-muted"}`}>{min < 0.5 ? "odjíždí" : `za ${formatIn(min)}`}</span>
                </span>
              </li>
            );
          })}
          {items.length === 0 && <li className="p-4 text-sm text-muted">V nejbližších 2 hodinách odsud nic nejede.</li>}
        </ul>
      )}
      {data && (
        <div className="mt-3">
          <SourceNote source={data.source} />
        </div>
      )}
    </BottomSheet>
  );
}
