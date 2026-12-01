"use client";

import { ArrowRight, Clock, Footprints, Map as MapIcon, Repeat } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { formatClock, formatIn } from "@/lib/time";
import type { Connection, LatLon } from "@/lib/types";
import { CatchBadge } from "./CatchBadge";
import { LineBadge } from "./LineBadge";

const PlatformMap = dynamic(() => import("./PlatformMap").then((m) => m.PlatformMap), {
  ssr: false,
  loading: () => <div className="h-52 animate-pulse rounded-xl bg-card-2" />,
});

/** Jeden spoj: linka, směr, odjezd, případný přestup, příchod do cíle a štítek „Stíhám to?“. */
export function ConnectionCard({ connection, walkMin, now, user, fastest = false, showCatch = true }: { connection: Connection; walkMin: number; now: number; user: LatLon | null; fastest?: boolean; showCatch?: boolean }) {
  const [showMap, setShowMap] = useState(false);
  const first = connection.legs[0];
  const platform = first.fromPlatform;
  const delay = first.delayMin;
  const realDeparture = first.departure + Math.max(0, delay ?? 0) * 60_000;
  const minutesTo = (realDeparture - now) / 60_000;

  return (
    <article className="card p-3.5">
      <div className="flex items-start gap-3">
        <LineBadge line={first.line} mode={first.mode} night={first.night} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 text-sm text-muted">
            <ArrowRight className="h-4 w-4 shrink-0" />
            <span className="truncate font-semibold text-ink">{first.headsign}</span>
            {fastest && <span className="chip ml-auto shrink-0 bg-accent/10 px-2 py-0.5 text-[10px] text-accent">⚡ nejrychlejší</span>}
            {!fastest && connection.transfers === 0 && <span className="chip ml-auto shrink-0 bg-card-2 px-2 py-0.5 text-[10px] text-muted">bez přestupu</span>}
          </div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
            <span className="text-xl font-extrabold tabular-nums">{formatClock(first.departure)}</span>
            {delay !== null && delay > 0 && <span className="text-sm font-bold text-accent">+{delay} min</span>}
            {delay === 0 && <span className="text-xs font-semibold text-ok">včas</span>}
            <span className="text-sm text-muted">{minutesTo <= 0.5 ? (minutesTo < -1 ? "" : "odjíždí") : minutesTo > 24 * 60 ? new Intl.DateTimeFormat("cs-CZ", { timeZone: "Europe/Prague", weekday: "short", day: "numeric", month: "numeric" }).format(first.departure) : `za ${formatIn(minutesTo)}`}</span>
          </div>
        </div>
      </div>

      {connection.legs.length > 1 && (
        <div className="mt-3 space-y-2 rounded-xl bg-card-2 p-3 text-sm">
          {connection.legs.map((leg, i) => (
            <div key={`${leg.line}-${i}`} className="flex items-center gap-2">
              {i > 0 && <Repeat className="h-4 w-4 shrink-0 text-muted" aria-label="přestup" />}
              {i === 0 && <span className="w-4" />}
              <LineBadge line={leg.line} mode={leg.mode} night={leg.night} size="sm" />
              <span className={`min-w-0 flex-1 ${i === 0 ? "truncate" : ""}`}>
                {i === 0 ? (
                  <>
                    do <b>{leg.toStopName}</b> ({formatClock(leg.arrival)})
                  </>
                ) : (
                  <>
                    {formatClock(leg.departure)}
                    {leg.fromPlatform?.code ? ` (nást. ${leg.fromPlatform.code})` : ""} → <b>{leg.toStopName}</b>
                    <TransferGap leg={leg} minutes={Math.round((leg.departure - connection.legs[i - 1].arrival) / 60_000)} />
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {showCatch ? (
          <span className="flex flex-col gap-0.5">
            <CatchBadge departure={first.departure} delayMin={delay} walkMin={walkMin} now={now} />
            <span className="pl-1 text-[11px] text-muted">odhad ~{Math.max(1, Math.ceil(walkMin))} min na zastávku</span>
          </span>
        ) : (
          <span className="text-xs font-semibold text-muted">z {first.fromStopName}</span>
        )}
        <span className="flex items-center gap-1 text-sm text-muted">
          <Clock className="h-4 w-4" /> v cíli {formatClock(connection.arrival)}
          {connection.walkToTargetMin > 0 && (
            <span className="ml-1 flex items-center gap-0.5">
              <Footprints className="h-3.5 w-3.5" />
              {connection.walkToTargetMin}′
            </span>
          )}
        </span>
      </div>

      {platform && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowMap((v) => !v)}
            className="btn-soft min-h-9 w-full text-[13px]"
            aria-expanded={showMap}
          >
            <MapIcon className="h-4 w-4" />
            {platform.code ? `Nástupiště ${platform.code}` : "Nástupiště"} · {showMap ? "skrýt mapu" : "ukázat na mapě"}
          </button>
          {showMap && (
            <div className="mt-2 animate-fade-in">
              <PlatformMap platform={platform} stopName={first.fromStopName} line={first.line} mode={first.mode} night={first.night} user={user} />
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function TransferGap({ leg, minutes }: { leg: Connection["legs"][number]; minutes: number }) {
  const walk = leg.transferWalkMin;
  const same = leg.transferDistanceM !== null && leg.transferDistanceM !== undefined && leg.transferDistanceM < 15;
  // přeběhni = méně času než normální docházka; těsný = rezerva pod minutu
  const run = walk !== undefined ? minutes < walk : minutes < 1;
  const tight = !run && walk !== undefined && minutes - walk < 1;
  const walkText = walk === undefined ? null : same ? "stejné nástupiště" : `chůze ~${Math.max(1, Math.round(walk))} min${leg.transferDistanceM ? ` · ${leg.transferDistanceM} m` : ""}`;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1">
      <span className={`rounded-md px-1.5 text-[11px] font-bold ${run ? "bg-accent/15 text-accent" : tight ? "bg-warn/20 text-warn" : "bg-card text-ink"}`}>
        {minutes} min na přestup{run ? " · přeběhni!" : tight ? " · těsný" : ""}
      </span>
      {walkText && <span className="text-[11px] text-muted">{walkText}</span>}
    </span>
  );
}

export function ConnectionSkeleton() {
  return (
    <div className="card animate-pulse p-4" aria-hidden>
      <div className="flex gap-3">
        <div className="h-12 w-14 rounded-lg bg-card-2" />
        <div className="flex-1 space-y-2">
          <div className="h-3 w-2/3 rounded bg-card-2" />
          <div className="h-6 w-1/3 rounded bg-card-2" />
        </div>
      </div>
      <div className="mt-4 h-6 w-1/2 rounded-full bg-card-2" />
    </div>
  );
}
