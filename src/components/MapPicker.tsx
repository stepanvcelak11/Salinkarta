"use client";

import "leaflet/dist/leaflet.css";
import { Check, LocateFixed, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { haversine } from "@/lib/geo";
import type { LatLon, Stop } from "@/lib/types";

const BRNO_CENTER: LatLon = { lat: 49.1951, lon: 16.6068 };

interface Props {
  initial: LatLon | null;
  position: LatLon | null;
  onPick: (p: LatLon) => void;
  onCancel: () => void;
  /** zobrazit zastávky MHD jako tečky (pro orientaci) */
  stops?: Stop[];
  /** text potvrzovacího tlačítka */
  confirmText?: string;
  /** vysvětlivka pod mapou */
  hint?: string;
  /** vyšší mapa */
  tall?: boolean;
  /** přiblížení, když není zadané výchozí místo */
  zoom?: number;
}

const MODE_COLOR: Record<string, string> = { tram: "#D8232A", trolleybus: "#00913F", bus: "#0A6CB7" };

/**
 * Výběr bodu na mapě: špendlík je pevně uprostřed, mapou se posouvá pod ním
 * (klepnutím na mapu se na místo přesune). Pohodlné ovládání jedním prstem.
 */
export function MapPicker({ initial, position, onPick, onCancel, stops, confirmText = "Použít toto místo", hint, tall, zoom }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const [center, setCenter] = useState<LatLon>(initial ?? position ?? BRNO_CENTER);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    import("leaflet")
      .then((L) => {
        if (disposed || !ref.current) return;
        const start = initial ?? position ?? BRNO_CENTER;
        const map = L.map(ref.current, { zoomControl: false, attributionControl: true }).setView([start.lat, start.lon], initial ? 18 : (zoom ?? (position ? 18 : 14)));
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map);
        L.control.zoom({ position: "bottomright" }).addTo(map);
        if (stops?.length) {
          const renderer = L.canvas({ padding: 0.3 });
          const layer = L.layerGroup();
          for (const st of stops) {
            const mode = st.modes.includes("tram") ? "tram" : st.modes.includes("trolleybus") ? "trolleybus" : "bus";
            L.circleMarker([st.lat, st.lon], { renderer, radius: 4.5, color: "#fff", weight: 1.5, fillColor: MODE_COLOR[mode], fillOpacity: 0.95, interactive: false }).addTo(layer);
          }
          // tečky až od přiblížení, ať město z dálky nepřekrývají
          const toggle = () => (map.getZoom() >= 14 ? layer.addTo(map) : layer.remove());
          map.on("zoomend", toggle);
          toggle();
        }
        if (position) L.circleMarker([position.lat, position.lon], { radius: 7, color: "#fff", weight: 3, fillColor: "#1E88E5", fillOpacity: 1 }).addTo(map);
        const sync = () => {
          const c = map.getCenter();
          setCenter({ lat: c.lat, lon: c.lng });
        };
        map.on("move", sync);
        map.on("click", (e: import("leaflet").LeafletMouseEvent) => map.panTo(e.latlng));
        mapRef.current = map;
      })
      .catch(() => setFailed(true));
    return () => {
      disposed = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const near = useMemo(() => {
    if (!stops?.length) return null;
    let best: { stop: Stop; d: number } | null = null;
    for (const st of stops) {
      const d = haversine(center, st);
      if (!best || d < best.d) best = { stop: st, d };
    }
    return best && best.d <= 1500 ? best : null;
  }, [stops, center]);

  if (failed) return <p className="rounded-xl bg-card-2 p-3 text-sm text-muted">Mapu se nepodařilo načíst.</p>;

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-2xl">
        <div ref={ref} className={`platform-map w-full bg-card-2 ${tall ? "h-[46dvh] min-h-72" : "h-72"}`} role="application" aria-label="Mapa – posuň špendlík na místo" />
        {/* pevný špendlík uprostřed */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-[500] -translate-x-1/2 -translate-y-full" aria-hidden>
          <svg width="34" height="44" viewBox="0 0 34 44">
            <path d="M17 43s15-14.5 15-26A15 15 0 0 0 2 17c0 11.5 15 26 15 26z" fill="rgb(var(--accent))" stroke="#fff" strokeWidth="2.5" />
            <circle cx="17" cy="17" r="5.5" fill="#fff" />
          </svg>
        </div>
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-[500] h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/30" aria-hidden />
        {position && (
          <button
            type="button"
            onClick={() => mapRef.current?.setView([position.lat, position.lon], 18)}
            className="absolute left-2 top-2 z-[500] flex items-center gap-1 rounded-full bg-card px-2.5 py-1.5 text-xs font-bold shadow-card"
          >
            <LocateFixed className="h-3.5 w-3.5 text-bus" /> Moje poloha
          </button>
        )}
      </div>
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
