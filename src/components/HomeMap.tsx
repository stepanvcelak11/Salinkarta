"use client";

import { LocateFixed } from "lucide-react";
import { useMemo, useRef } from "react";
import type { Destination } from "@/lib/settings";
import type { LatLon, Stop } from "@/lib/types";
import { useMapPrefs } from "./MapPrefs";
import { VectorMap, type MapPoint, type ReadyCtx } from "./VectorMap";

const COLOR: Record<Destination["icon"], string> = {
  home: "#f43f5e",
  work: "#0ea5e9",
  school: "#8b5cf6",
  station: "#6366f1",
  shop: "#f59e0b",
  heart: "#ec4899",
  star: "#10b981",
  sport: "#65a30d",
};
// písmena (emoji mapová písma nemají)
const SHORT: Record<Destination["icon"], string> = { home: "D", work: "P", school: "Š", station: "N", shop: "K", heart: "S", star: "C", sport: "Sp" };

/** Živá mapa okolí na úvodní obrazovce: vozy, zastávky, moje cíle (klepnutím spoje). */
export function HomeMap({ center, user, stops, destinations, stop, onDestination, className = "" }: { center: LatLon; user: LatLon | null; stops: Stop[]; destinations: Destination[]; stop: Stop | null; onDestination: (d: Destination) => void; className?: string }) {
  const { liveVehicles } = useMapPrefs();
  const ctx = useRef<ReadyCtx | null>(null);
  const points: MapPoint[] = useMemo(
    () => [
      ...destinations.map((d) => ({ id: `d:${d.id}`, lat: d.lat, lon: d.lon, short: SHORT[d.icon], label: d.label, color: COLOR[d.icon] })),
      ...(stop ? [{ id: "stop", lat: stop.lat, lon: stop.lon, short: "Z", label: stop.name, color: "#111827" }] : []),
    ],
    [destinations, stop],
  );
  return (
    <VectorMap
      className={className}
      center={center}
      zoom={15}
      stops={stops}
      user={user}
      points={points}
      liveVehicles={liveVehicles}
      label="Mapa okolí s živými vozy a mými cíli"
      onPointClick={(id) => {
        const d = destinations.find((x) => `d:${x.id}` === id);
        if (d) onDestination(d);
      }}
      onReady={(c) => {
        ctx.current = c;
      }}
    >
      <button
        type="button"
        onClick={() => ctx.current?.map.flyTo({ center: [(user ?? center).lon, (user ?? center).lat], zoom: 15.5, pitch: 0, duration: 900 })}
        className="absolute right-2 top-[max(0.5rem,env(safe-area-inset-top))] z-10 flex h-10 w-10 items-center justify-center rounded-full bg-card/95 shadow-card active:scale-95"
        aria-label="Zpět na mou polohu"
      >
        <LocateFixed className="h-5 w-5 text-bus" />
      </button>
    </VectorMap>
  );
}
