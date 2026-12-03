"use client";

import type { MapMouseEvent } from "maplibre-gl";
import { Box, LocateFixed } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { haversine } from "@/lib/geo";
import { MODE_COLOR } from "@/lib/map/runtime";
import type { Destination } from "@/lib/settings";
import type { LatLon, Stop } from "@/lib/types";
import type { PickedPlace } from "./PlacePicker";
import { ReachButton } from "./ReachButton";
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

interface Props {
  center: LatLon;
  user: LatLon | null;
  stops: Stop[];
  destinations: Destination[];
  stop: Stop | null;
  onDestination: (d: Destination) => void;
  /** klepnutí do mapy / na zastávku → hledat spoje sem */
  onPickPlace: (p: PickedPlace) => void;
  className?: string;
  /** horní lišta přes mapu (počasí, offline) */
  top?: ReactNode;
  /** kolik px mapy zespodu zakrývá panel – střed mapy (a poloha) se drží ve viditelné části */
  bottomInset?: number;
}

/**
 * Živá mapa okolí na úvodní obrazovce: vozy (klepnutím karta vozu), zastávky a moje cíle.
 * Klepnutí na zastávku nebo kamkoli do mapy hledá spoje tam.
 */
export function HomeMap({ center, user, stops, destinations, stop, onDestination, onPickPlace, className = "", top, bottomInset = 0 }: Props) {
  const { liveVehicles } = useMapPrefs();
  const ctx = useRef<ReadyCtx | null>(null);
  const [is3d, setIs3d] = useState(false);
  const pickRef = useRef(onPickPlace);
  pickRef.current = onPickPlace;
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const points: MapPoint[] = useMemo(
    () => [
      ...destinations.map((d) => ({ id: `d:${d.id}`, lat: d.lat, lon: d.lon, short: SHORT[d.icon], label: d.label, color: COLOR[d.icon] })),
      // barva podle druhu dopravy – popisek je v barvě bodu a musí být čitelný ve dne i v noci
      ...(stop ? [{ id: "stop", lat: stop.lat, lon: stop.lon, short: "Z", label: stop.name, color: MODE_COLOR[stop.modes[0] ?? "bus"] }] : []),
    ],
    [destinations, stop],
  );
  const origin = user ?? stop ?? center;
  // první GPS poloha přijde často až po načtení mapy → jednou na ni mapu přesuň
  // (jen když s mapou ještě nikdo nehýbal)
  const centeredOnUser = useRef(!!user);
  const moved = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  useEffect(() => {
    if (!user || centeredOnUser.current || !mapReady || !ctx.current) return;
    centeredOnUser.current = true;
    if (!moved.current) ctx.current.map.easeTo({ center: [user.lon, user.lat], duration: 700 });
  }, [user, mapReady]);
  const insetRef = useRef(bottomInset);
  insetRef.current = bottomInset;
  // panel se vysune/stáhne → kamera plynule doladí střed, mapa se nepřekresluje na jinou velikost
  useEffect(() => {
    ctx.current?.map.easeTo({ padding: { top: 0, left: 0, right: 0, bottom: bottomInset }, duration: 400 });
  }, [bottomInset]);
  return (
    <VectorMap
      className={className}
      center={center}
      zoom={15}
      stops={stops}
      user={user}
      points={points}
      liveVehicles={liveVehicles}
      toggle3d={false}
      label="Mapa okolí s živými vozy a mými cíli. Klepnutím na místo hledáš spoje tam."
      onPointClick={(id) => {
        const d = destinations.find((x) => `d:${x.id}` === id);
        if (d) onDestination(d);
      }}
      onReady={(c) => {
        ctx.current = c;
        setIs3d(false);
        c.map.on("dragstart", () => (moved.current = true));
        setMapReady(true);
        c.map.setPadding({ top: 0, left: 0, right: 0, bottom: insetRef.current });
        const onClick = (e: MapMouseEvent) => {
          const m = c.map;
          const box: [[number, number], [number, number]] = [
            [e.point.x - 10, e.point.y - 10],
            [e.point.x + 10, e.point.y + 10],
          ];
          const has = (ids: string[]) => ids.filter((l) => m.getLayer(l));
          // vůz (karta vozu) a vlastní body mají vlastní obsluhu
          if (m.queryRenderedFeatures(box, { layers: has(["vozy", "body", "body-zkratka"]) }).length) return;
          const hit = m.queryRenderedFeatures(box, { layers: has(["zastavky", "zastavky-nazvy"]) })[0];
          const name = hit?.properties?.name as string | undefined;
          const ll = { lat: e.lngLat.lat, lon: e.lngLat.lng };
          const st = name ? stopsRef.current.filter((s) => s.name === name).sort((a, b) => haversine(a, ll) - haversine(b, ll))[0] : undefined;
          if (st) pickRef.current({ name: st.name, lat: st.lat, lon: st.lon, stopId: st.id });
          else {
            // místo bez zastávky: pojmenuj podle nejbližší zastávky
            let best: { s: Stop; d: number } | null = null;
            for (const s of stopsRef.current) {
              const d = haversine(s, ll);
              if (!best || d < best.d) best = { s, d };
            }
            pickRef.current({ ...ll, name: best ? `Bod na mapě · ${Math.round(best.d)} m od ${best.s.name}` : "Bod na mapě" });
          }
        };
        c.map.on("click", onClick);
        return () => {
          c.map.off("click", onClick);
        };
      }}
    >
      {/* vše v jednom řádku: počasí · 2D/3D · dosah · poloha */}
      <div className="pointer-events-none absolute inset-x-2 top-[max(0.5rem,env(safe-area-inset-top))] z-10 flex items-start gap-1.5">
        <div className="pointer-events-auto min-w-0 flex-1">{top}</div>
        <button
          type="button"
          onClick={() => {
            const next = !is3d;
            setIs3d(next);
            ctx.current?.set3d(next);
          }}
          aria-pressed={is3d}
          className="pointer-events-auto flex h-8 shrink-0 items-center gap-0.5 rounded-full bg-card/95 px-2 text-[11px] font-extrabold shadow-card active:scale-95"
          aria-label={is3d ? "Přepnout mapu do 2D" : "Přepnout mapu do 3D"}
        >
          <Box className={`h-3.5 w-3.5 ${is3d ? "text-accent" : "text-muted"}`} /> {is3d ? "3D" : "2D"}
        </button>
        <ReachButton compact className="pointer-events-auto shrink-0" getMap={() => ctx.current?.map ?? null} origin={origin} />
        <button
          type="button"
          onClick={() => ctx.current?.map.flyTo({ center: [origin.lon, origin.lat], zoom: 15.5, duration: 900 })}
          className="pointer-events-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-card/95 shadow-card active:scale-95"
          aria-label="Zpět na mou polohu"
        >
          <LocateFixed className="h-4 w-4 text-bus" />
        </button>
      </div>
    </VectorMap>
  );
}
