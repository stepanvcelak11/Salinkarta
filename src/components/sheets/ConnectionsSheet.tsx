"use client";

import { offlineWhy } from "@/lib/offline/lazy";
import { Footprints, RefreshCw, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useMapPrefs } from "../MapPrefs";
import { useApi } from "@/hooks/useApi";
import { haversine, walkMinutes } from "@/lib/geo";
import { formatClock } from "@/lib/time";
import { atStopWalk, catchable, catchVerdict, leaveDelay, shownWalkMinutes } from "@/lib/catch";
import type { Destination } from "@/lib/settings";
import type { Connection, ConnectionsResponse, LatLon, Stop, Weather } from "@/lib/types";
import type { SheltersResponse } from "@/app/api/shelters/route";
import { badWeather, leastWalking } from "@/lib/weatherAdvice";
import { BottomSheet } from "../BottomSheet";
import { ConnectionCard, ConnectionSkeleton } from "../ConnectionCard";
import { DestinationIcon } from "../DestinationIcon";
import { SourceNote } from "../SourceNote";
import { TravelStyleSlider } from "../TravelStyleSlider";
import type { TravelStyle } from "@/lib/travelStyle";

interface Props {
  open: boolean;
  onClose: () => void;
  destination: Destination | null;
  stop: Stop | null;
  user: LatLon | null;
  /** zastávky uloženého místa, kde právě jsi (obě zastávky u domu…) – start ze všech */
  originStops?: string[];
  walkMin: number;
  now: number;
  walkSpeedKmh: number;
  detour: number;
  onLines: (lines: string[]) => void;
  style: TravelStyle;
  onStyleChange: (s: TravelStyle) => void;
  exitBufferMin: number;
  weather?: Weather | null;
  /** zohlednit počasí (méně chůze v dešti, budky) */
  weatherAware?: boolean;
  onRide?: (c: Connection) => void;
}

/** Má nástupiště budku? (z OpenStreetMap, do 25 m) */
function shelterAt(points: SheltersResponse["points"] | undefined, p: LatLon | null | undefined): boolean | null {
  if (!points || !p) return null;
  let best: [number, 0 | 1] | null = null;
  for (const [lat, lon, has] of points) {
    const d = haversine(p, { lat, lon });
    if (d <= 25 && (!best || d < best[0])) best = [d, has];
  }
  return best ? best[1] === 1 : null;
}

/** Nejbližší 3–4 spoje z vybrané zastávky do cíle včetně „Stíhám to?“ a mapy nástupiště. */
export function ConnectionsSheet({ open, onClose, destination, stop, user, originStops = [], walkMin, now, walkSpeedKmh, detour, onLines, style, onStyleChange, exitBufferMin, weather, weatherAware = true, onRide }: Props) {
  const bad = weatherAware ? badWeather(weather) : null;
  const shelters = useApi<SheltersResponse>(open && bad ? "/api/shelters" : null);
  const { accessible } = useMapPrefs();
  const [targetStop, setTargetStop] = useState<string>("all");
  useEffect(() => setTargetStop("all"), [destination?.id]);
  const destStops = destination?.stops ?? [];
  const toStops = targetStop === "all" ? destStops.map((s) => s.id) : [targetStop];

  const url =
    open && destination && stop
      ? `/api/connections?${new URLSearchParams({
          from: stop.id,
          toLat: String(destination.lat),
          toLon: String(destination.lon),
          limit: "4",
          speed: String(walkSpeedKmh),
          detour: String(detour),
          style,
          ...(accessible ? { acc: "1" } : {}),
          ...(toStops.length ? { toStops: toStops.join(",") } : {}),
          // poloha zaokrouhlená na ~10 m, ať se URL (a cache) nemění při každém pohybu GPS
          ...(user ? { fromLat: user.lat.toFixed(4), fromLon: user.lon.toFixed(4) } : {}),
          ...(user && originStops.length ? { fromStops: originStops.join(",") } : {}),
        })}`
      : null;
  const { data, error, loading, offline, reload } = useApi<ConnectionsResponse>(url, 20_000, `${stop?.id}|${destination?.id}|${targetStop}|${style}|${accessible}`);

  useEffect(() => {
    const lines = data?.connections.flatMap((c) => c.legs.map((l) => l.line)) ?? [];
    if (lines.length) onLines(lines);
  }, [data, onLines]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      tall
      title={
        destination ? (
          <span className="flex items-center gap-2">
            <DestinationIcon icon={destination.icon} className="h-5 w-5 text-accent" /> {destination.label}
          </span>
        ) : (
          "Spoje"
        )
      }
      subtitle={stop && destination ? `z ${stop.name} → ${destination.placeName} · ${atStopWalk(walkMin) ? "jsi na zastávce" : `na zastávku odhadem ~${shownWalkMinutes(walkMin)} min`}` : undefined}
      footer={
        <button type="button" className="btn-soft w-full" onClick={reload} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Obnovit
        </button>
      }
    >
      <div className="space-y-3" aria-live="polite">
        <TravelStyleSlider value={style} onChange={onStyleChange} />
        {destStops.length > 0 && (
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5" role="radiogroup" aria-label="Cílová zastávka">
            {[{ id: "all", name: destStops.length > 1 ? "Kterákoliv" : "Automaticky" }, ...destStops].map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={targetStop === s.id}
                onClick={() => setTargetStop(s.id)}
                className={`chip shrink-0 py-1.5 text-[13px] ${targetStop === s.id ? "bg-ink text-bg" : "bg-card-2 text-muted"}`}
              >
                {s.id === "all" ? s.name : `→ ${s.name}`}
              </button>
            ))}
          </div>
        )}
        {bad && (
          <p className="flex items-center gap-2 rounded-xl bg-bus/10 p-3 text-sm font-semibold text-bus">
            <span aria-hidden>{bad.icon}</span> {bad.label} – {bad.kind === "heat" ? "hledám spoje s co nejméně chůze po slunci" : "dávám přednost spojům s kratší chůzí a ukazuji budky na nástupištích"}.
          </p>
        )}
        {offline && (
          <p className="flex items-center gap-2 rounded-xl bg-card-2 p-3 text-sm text-muted">
            <WifiOff className="h-4 w-4 shrink-0" /> {offlineWhy()} – spoje počítám z jízdního řádu uloženého v telefonu (bez živých zpoždění).
          </p>
        )}
        {data && destination && user && (() => {
          // porovnání s chůzí z aktuální polohy
          const walkTotal = Math.ceil(walkMinutes(haversine(user, destination), walkSpeedKmh, detour) + exitBufferMin);
          if (walkTotal > 45) return null;
          const walkArrival = now + walkTotal * 60_000;
          const reachable = data.connections.filter((c) => catchable(catchVerdict(c.legs[0].departure, leaveDelay(c.legs[0]), c.originWalkMin !== undefined ? c.originWalkMin + exitBufferMin : walkMin, now)));
          const bestArrival = reachable.length ? Math.min(...reachable.map((c) => c.arrival)) : Infinity;
          const faster = walkArrival <= bestArrival;
          return (
            <p className={`flex items-center gap-2 rounded-xl p-3 text-sm ${faster ? "bg-ok/10 font-semibold text-ok" : "bg-card-2 text-muted"}`}>
              <Footprints className="h-4 w-4 shrink-0" />
              {faster ? `Pěšky to máš rychleji – asi ${walkTotal} min, v cíli v ${formatClock(walkArrival)}.` : `Pěšky asi ${walkTotal} min (v cíli v ${formatClock(walkArrival)}).`}
            </p>
          );
        })()}
        {loading && !data && [0, 1, 2].map((i) => <ConnectionSkeleton key={i} />)}
        {error && !data && (
          <div className="card p-4 text-sm">
            <p className="font-semibold">Spoje se nepodařilo načíst.</p>
            <p className="mt-1 text-muted">{error}</p>
          </div>
        )}
        {data && data.connections.length > 0 && data.message && <p role="note" className="rounded-xl bg-warn/10 px-3 py-2 text-[13px] font-medium">{data.message}</p>}
        {data && (() => {
          // co už nestihneš, jde na konec (ztlumeně) – nahoře má být spoj, na který opravdu jdeš
          const walkFor = (c: (typeof data.connections)[number]) => (c.originWalkMin !== undefined ? c.originWalkMin + exitBufferMin : walkMin);
          const ok = (c: (typeof data.connections)[number]) => catchable(catchVerdict(c.legs[0].departure, leaveDelay(c.legs[0]), walkFor(c), now));
          let live = data.connections.filter(ok);
          const gone = data.connections.filter((c) => !ok(c));
          const best = live.length > 1 ? Math.min(...live.map((x) => x.arrival)) : null;
          // ve špatném počasí nahoru spoj s nejmenší chůzí (když moc nezdrží)
          const dry = bad ? leastWalking(live, walkMin) : null;
          if (dry) live = [...live.filter((c) => c.id === dry.id), ...live.filter((c) => c.id !== dry.id)];
          const extraFor = (c: Connection) => {
            if (!bad) return null;
            const sh = shelterAt(shelters.data?.points, c.legs[0].fromPlatform);
            return (
              <>
                {dry?.id === c.id && (
                  <span className="chip bg-bus/10 px-2 py-0.5 text-[11px] text-bus">
                    {bad.icon} o {dry.savedMin} min méně venku{dry.laterMin ? ` · +${dry.laterMin} min` : ""}
                  </span>
                )}
                {sh !== null && <span className={`chip px-2 py-0.5 text-[11px] ${sh ? "bg-ok/10 text-ok" : "bg-card-2 text-muted"}`}>{sh ? "🚏 nástupiště s budkou" : "bez budky"}</span>}
              </>
            );
          };
          return [...live, ...gone].map((c) => (
            <div key={c.id} className={ok(c) ? undefined : "opacity-60"}>
              <ConnectionCard
                connection={c}
                walkMin={walkMin}
                now={now}
                user={user}
                fastest={best !== null && c.arrival === best}
                target={destination ? { lat: destination.lat, lon: destination.lon, name: destination.placeName } : null}
                exitBufferMin={exitBufferMin}
                extra={extraFor(c)}
                onRide={onRide && ok(c) ? () => onRide(c) : undefined}
              />
            </div>
          ));
        })()}
        {data && data.connections.length === 0 && data.message && <p className="card p-4 text-sm text-muted">{data.message}</p>}
        {data && <SourceNote source={data.source} />}
      </div>
    </BottomSheet>
  );
}
