"use client";

import { Monitor, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { formatClock, formatIn } from "@/lib/time";
import type { DeparturesResponse, Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { LineBadge } from "../LineBadge";
import { SourceNote } from "../SourceNote";

const collator = new Intl.Collator("cs", { numeric: true });

/** Odjezdová tabule: všechny nejbližší odjezdy z vybrané zastávky. */
export function DeparturesSheet({ open, onClose, stop, now, onBoard }: { open: boolean; onClose: () => void; stop: Stop | null; now: number; onBoard?: () => void }) {
  const [line, setLine] = useState<string>("all");
  useEffect(() => setLine("all"), [stop?.id]);
  const { data, error, loading, reload } = useApi<DeparturesResponse>(open && stop ? `/api/departures?stop=${encodeURIComponent(stop.id)}&limit=60&horizon=120` : null, 60_000);

  const lines = useMemo(() => [...new Set((data?.departures ?? []).map((d) => d.line))].sort(collator.compare), [data]);
  const items = (data?.departures ?? []).filter((d) => d.departure >= now - 30_000 && (line === "all" || d.line === line)).slice(0, 30);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      tall
      title={stop ? `Odjezdy · ${stop.name}` : "Odjezdy"}
      subtitle="Podle jízdního řádu na nejbližší 2 hodiny"
      footer={
        <div className="flex gap-2">
          <button type="button" className="btn-soft flex-1" onClick={reload} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Obnovit
          </button>
          {onBoard && stop && (
            <button type="button" className="btn-soft flex-1" onClick={onBoard}>
              <Monitor className="h-4 w-4" /> Tabule přes celou obrazovku
            </button>
          )}
        </div>
      }
    >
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
      {loading && !data && <div className="h-40 animate-pulse rounded-2xl bg-card-2" />}
      {error && !data && <p className="card p-4 text-sm text-muted">{error}</p>}
      {data && (
        <ul className="card divide-y divide-line/70 overflow-hidden">
          {items.map((d) => {
            const min = (d.departure - now) / 60_000;
            return (
              <li key={d.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <LineBadge line={d.line} mode={d.mode} night={d.night} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{d.headsign}</span>
                  {d.platform?.code && <span className="block text-[11px] text-muted">nástupiště {d.platform.code}</span>}
                </span>
                <span className="text-right">
                  <span className="block text-sm font-extrabold tabular-nums">{formatClock(d.departure)}</span>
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
