"use client";

import { Bus, Footprints, Home, MoonStar, RefreshCw, Repeat } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useApi } from "@/hooks/useApi";
import { formatClock, formatIn } from "@/lib/time";
import type { Destination } from "@/lib/settings";
import type { LatLon, NightOption, NightResponse } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { LineBadge } from "../LineBadge";
import { SourceNote } from "../SourceNote";

const PlatformMap = dynamic(() => import("../PlatformMap").then((m) => m.PlatformMap), { ssr: false });

interface Props {
  open: boolean;
  onClose: () => void;
  home: Destination | null;
  position: LatLon | null;
  stopId: string | null;
  now: number;
  walkSpeedKmh: number;
  detour: number;
}

function Countdown({ leaveBy, now }: { leaveBy: number; now: number }) {
  const min = (leaveBy - now) / 60_000;
  if (min <= 0.5) return <span className="text-4xl font-black text-yellow-300">Vyraz hned!</span>;
  return (
    <span className="block">
      <span className="block text-sm font-semibold text-white/70">Vyraz za</span>
      <span className={`block font-black tabular-nums leading-none ${min >= 60 ? "text-4xl" : "text-5xl"}`}>{formatIn(min)}</span>
    </span>
  );
}

function AccessLine({ option }: { option: NightOption }) {
  if (option.access.kind === "walk") {
    return (
      <span className="flex items-center gap-1.5">
        <Footprints className="h-4 w-4" /> {option.access.minutes} min pěšky na <b>{option.boardStop.name}</b>
      </span>
    );
  }
  const c = option.access.connection;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Repeat className="h-4 w-4" /> dojeď na <b>{option.boardStop.name}</b>:
      {c.legs.map((l, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          <LineBadge line={l.line} mode={l.mode} night={l.night} size="sm" /> {formatClock(l.departure)}
        </span>
      ))}
    </span>
  );
}

/** „Poslední rozjezd domů“ – noční linky N89–N99 a velký odpočet, kdy vyrazit. */
export function NightSheet({ open, onClose, home, position, stopId, now, walkSpeedKmh, detour }: Props) {
  const [showMap, setShowMap] = useState(false);
  const url =
    open && home && position
      ? `/api/night?${new URLSearchParams({
          // poloha zaokrouhlená na ~50 m, ať se dotaz neopakuje při každém drobném pohybu GPS
          lat: (Math.round(position.lat * 2000) / 2000).toFixed(4),
          lon: (Math.round(position.lon * 2000) / 2000).toFixed(4),
          homeLat: String(home.lat),
          homeLon: String(home.lon),
          speed: String(walkSpeedKmh),
          detour: String(detour),
          ...(stopId ? { from: stopId } : {}),
        })}`
      : null;
  const { data, error, loading, reload } = useApi<NightResponse>(url, 60_000, `${home?.id}|${home?.lat}|${home?.lon}`);
  const options = (data?.options ?? []).filter((o) => o.leaveBy >= now - 30_000);
  const best = options[0];

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      tall
      title={
        <span className="flex items-center gap-2">
          <MoonStar className="h-5 w-5 text-indigo-500" /> Poslední rozjezd domů
        </span>
      }
      subtitle={home ? `Domů: ${home.placeName}` : "Nejdřív si v nastavení nastav cíl Domů."}
      footer={
        <button type="button" className="btn-soft w-full" onClick={reload} disabled={loading || !url}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Obnovit
        </button>
      }
    >
      <div className="space-y-3" aria-live="polite">
        {!home && <p className="card p-4 text-sm">V nastavení chybí cíl s rolí „Domů“.</p>}
        {home && !position && <p className="card p-4 text-sm">Pro výpočet potřebuju tvou polohu nebo vybranou zastávku.</p>}
        {loading && !data && <div className="h-48 animate-pulse rounded-3xl bg-card-2" />}
        {error && !data && <p className="card p-4 text-sm text-muted">{error}</p>}

        {best && (
          <section className="rounded-3xl bg-gradient-to-br from-night to-indigo-900 p-5 text-white shadow-card">
            <Countdown leaveBy={best.leaveBy} now={now} />
            <p className="mt-1 text-sm text-white/80">nejpozději v {formatClock(best.leaveBy)}</p>
            <div className="mt-4 flex items-center gap-3">
              <LineBadge line={best.nightLeg.line} mode={best.nightLeg.mode} night size="lg" />
              <div className="min-w-0">
                <p className="text-2xl font-extrabold tabular-nums">
                  {formatClock(best.nightLeg.departure)}
                  {best.nightLeg.fromPlatform?.code && <span className="ml-2 text-base font-semibold text-white/80">nást. {best.nightLeg.fromPlatform.code}</span>}
                </p>
                <p className="truncate text-sm text-white/80">
                  z {best.boardStop.name} → {best.nightLeg.headsign}
                </p>
              </div>
            </div>
            <div className="mt-3 space-y-1 text-sm text-white/90">
              <AccessLine option={best} />
              <span className="flex items-center gap-1.5">
                <Home className="h-4 w-4" /> doma asi v {formatClock(best.arrival)} (vystup {best.nightLeg.toStopName})
              </span>
            </div>
            {best.nightLeg.fromPlatform && (
              <div className="mt-3">
                <button type="button" className="btn min-h-10 w-full bg-white/15 text-sm text-white" onClick={() => setShowMap((v) => !v)} aria-expanded={showMap}>
                  {showMap ? "Skrýt mapu nástupiště" : "Ukázat nástupiště na mapě"}
                </button>
                {showMap && (
                  <div className="mt-2">
                    <PlatformMap platform={best.nightLeg.fromPlatform} stopName={best.boardStop.name} line={best.nightLeg.line} mode={best.nightLeg.mode} night user={position} />
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {options.length > 1 && (
          <section className="card divide-y divide-line">
            <h3 className="px-4 pt-3 pb-2 text-sm font-semibold text-muted">Další noční spoje</h3>
            {options.slice(1).map((o) => (
              <div key={o.id} className="flex items-center gap-3 px-4 py-3">
                <LineBadge line={o.nightLeg.line} mode={o.nightLeg.mode} night />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold">
                    {formatClock(o.nightLeg.departure)} z {o.boardStop.name}
                  </p>
                  <p className="text-muted">vyraz v {formatClock(o.leaveBy)} · doma {formatClock(o.arrival)}</p>
                </div>
              </div>
            ))}
          </section>
        )}

        {data && options.length === 0 && <p className="card p-4 text-sm text-muted">{data.message ?? "Žádný noční spoj už dnes nestihneš."}</p>}

        {data?.lastDayConnection && data.lastDayConnection.departure > now && (
          <section className="card p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-muted">
              <Bus className="h-4 w-4" /> Poslední denní spoj domů
            </h3>
            <div className="mt-2 flex items-center gap-3">
              {data.lastDayConnection.legs.map((l, i) => (
                <LineBadge key={i} line={l.line} mode={l.mode} night={l.night} />
              ))}
              <div className="text-sm">
                <p className="font-semibold">
                  {formatClock(data.lastDayConnection.departure)} z {data.lastDayConnection.legs[0].fromStopName}
                </p>
                <p className="text-muted">
                  za {formatIn((data.lastDayConnection.departure - now) / 60_000)} · doma {formatClock(data.lastDayConnection.arrival)}
                </p>
              </div>
            </div>
          </section>
        )}
        {data && <SourceNote source={data.source} />}
      </div>
    </BottomSheet>
  );
}
