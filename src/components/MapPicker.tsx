"use client";

import type { Map as MlMap } from "maplibre-gl";
import { Check, LocateFixed, Timer, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { haversine } from "@/lib/geo";
import { hideReach, REACH_BANDS, showReach, type ReachData } from "@/lib/map/reachLayer";
import { mapVariant } from "@/lib/map/runtime";
import type { LatLon, Stop } from "@/lib/types";
import { useMapPrefs } from "./MapPrefs";
import { VectorMap } from "./VectorMap";

const BRNO_CENTER: LatLon = { lat: 49.1951, lon: 16.6068 };

interface Props {
  /** živé polohy vozů (velká mapa) */
  showVehicles?: boolean;
  /** další ovládací prvky přes mapu */
  children?: React.ReactNode;
  initial: LatLon | null;
  position: LatLon | null;
  onPick: (p: LatLon) => void;
  onCancel: () => void;
  /** zobrazit zastávky MHD (pro orientaci) */
  stops?: Stop[];
  /** text potvrzovacího tlačítka */
  confirmText?: string;
  /** vysvětlivka pod mapou */
  hint?: string;
  /** vyšší mapa */
  tall?: boolean;
  /** přiblížení, když není zadané výchozí místo (Leaflet/OSM stupnice) */
  zoom?: number;
}

/**
 * Výběr bodu na mapě: špendlík je pevně uprostřed, mapou se posouvá pod ním
 * (klepnutím na mapu se na místo přesune). Pohodlné ovládání jedním prstem.
 */
export function MapPicker({ initial, position, onPick, onCancel, stops, confirmText = "Použít toto místo", hint, tall, zoom, showVehicles = false, children }: Props) {
  const prefs = useMapPrefs();
  const live = prefs.liveVehicles && showVehicles;
  const reachOn = prefs.reachMap && showVehicles;
  const [reach, setReach] = useState<"off" | "loading" | "on" | "error">("off");
  const toggleReach = async () => {
    const map = mapRef.current;
    if (!map) return;
    if (reach === "on") {
      hideReach(map);
      setReach("off");
      return;
    }
    const origin = position ?? center;
    setReach("loading");
    try {
      const url = `/api/reach?${new URLSearchParams({ lat: origin.lat.toFixed(5), lon: origin.lon.toFixed(5), speed: String(prefs.walkSpeedKmh), detour: String(prefs.detour) })}`;
      // bez signálu spočítá dojezdovou mapu telefon z uloženého jízdního řádu
      const fromPhone = () => import("@/lib/offline/timetable").then((m) => m.offlineAnswer(url) as Promise<ReachData | null>);
      let data: ReachData | null = navigator.onLine === false ? await fromPhone() : null;
      if (!data) {
        const r = await fetch(url).catch(() => null);
        data = r?.ok && r.headers.get("X-BrnoGo-Offline") !== "1" ? ((await r.json()) as ReachData) : await fromPhone();
      }
      if (!data) throw new Error();
      if (!mapRef.current) return;
      showReach(mapRef.current, data, origin, mapVariant());
      mapRef.current.easeTo({ center: [origin.lon, origin.lat], zoom: 12, duration: 500 });
      setReach("on");
    } catch {
      setReach("error");
    }
  };
  const mapRef = useRef<MlMap | null>(null);
  const start = initial ?? position ?? BRNO_CENTER;
  const [center, setCenter] = useState<LatLon>(start);
  // MapLibre má dlaždice 512 px → o stupeň menší zoom než Leaflet
  const startZoom = (initial ? 18 : (zoom ?? (position ? 18 : 14))) - 1;

  const near = useMemo(() => {
    if (!stops?.length) return null;
    let best: { stop: Stop; d: number } | null = null;
    for (const st of stops) {
      const d = haversine(center, st);
      if (!best || d < best.d) best = { stop: st, d };
    }
    return best && best.d <= 1500 ? best : null;
  }, [stops, center]);

  return (
    <div className="space-y-2">
      <VectorMap
        className={`rounded-2xl ${tall ? "h-[46dvh] min-h-72" : "h-72"}`}
        center={start}
        zoom={startZoom}
        stops={stops}
        user={position}
        liveVehicles={live}
        role="application"
        label="Mapa – posuň špendlík na místo"
        onReady={({ map }) => {
          mapRef.current = map;
          const sync = () => {
            const c = map.getCenter();
            setCenter({ lat: c.lat, lon: c.lng });
          };
          map.on("move", sync);
          map.on("click", (e) => map.easeTo({ center: e.lngLat, duration: 300 }));
          return () => {
            mapRef.current = null;
          };
        }}
      >
        {reachOn && (
          <div className="absolute right-2 top-2 z-10 flex flex-col items-end gap-1">
            <button type="button" onClick={toggleReach} aria-pressed={reach === "on"} className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold shadow-card ${reach === "on" ? "bg-ink text-bg" : "bg-card"}`}>
              <Timer className="h-3.5 w-3.5" /> {reach === "loading" ? "Počítám…" : reach === "on" ? "Skrýt dojezd" : reach === "error" ? "Zkusit znovu" : "Kam to stihnu?"}
            </button>
            {reach === "on" && (
              <div className="flex gap-1 rounded-full bg-card/95 px-2 py-1 text-[10px] font-bold shadow-card">
                {[...REACH_BANDS].reverse().map((b) => (
                  <span key={b.min} className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color }} /> {b.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        {/* pevný špendlík uprostřed */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-full" aria-hidden>
          <svg width="34" height="44" viewBox="0 0 34 44" className="drop-shadow-md">
            <path d="M17 43s15-14.5 15-26A15 15 0 0 0 2 17c0 11.5 15 26 15 26z" fill="rgb(var(--accent))" stroke="#fff" strokeWidth="2.5" />
            <circle cx="17" cy="17" r="5.5" fill="#fff" />
          </svg>
        </div>
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/30" aria-hidden />
        {position && (
          <button
            type="button"
            onClick={() => mapRef.current?.easeTo({ center: [position.lon, position.lat], zoom: 17, duration: 400 })}
            className="absolute left-2 top-2 z-10 flex items-center gap-1 rounded-full bg-card px-2.5 py-1.5 text-xs font-bold shadow-card"
          >
            <LocateFixed className="h-3.5 w-3.5 text-bus" /> Moje poloha
          </button>
        )}
      </VectorMap>
      <p className="px-1 text-[11px] text-muted">{hint ?? "Posuň mapu tak, aby špendlík ukazoval přesně na místo (nebo na něj klepni)."}</p>
      {near && (
        <p className="px-1 text-xs">
          <span className="text-muted">Nejbližší zastávka:</span> <b>{near.stop.name}</b> <span className="text-muted">· {Math.round(near.d)} m</span>
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className="btn-soft min-h-11 px-4" onClick={onCancel} aria-label="Zrušit výběr na mapě">
          <X className="h-4 w-4" />
        </button>
        <button type="button" className="btn-primary flex-1" onClick={() => onPick(center)}>
          <Check className="h-4 w-4" /> {confirmText}
        </button>
      </div>
    </div>
  );
}
