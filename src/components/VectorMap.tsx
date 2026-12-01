"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MlMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { buildStyle, type MapVariant } from "@/lib/map/style";
import { addStopsLayer, addUserDot, GLYPHS_BASE, hasWebGL, loadMapLib, mapVariant, PMTILES_URL } from "@/lib/map/runtime";
import type { LatLon, Stop } from "@/lib/types";

export type MapLib = typeof import("maplibre-gl");

export interface ReadyCtx {
  map: MlMap;
  lib: MapLib;
  variant: MapVariant;
}

interface Props {
  className?: string;
  /** výchozí pohled (když není `bounds`) */
  center: LatLon;
  zoom: number;
  /** body, na které se mapa po načtení přiblíží */
  bounds?: LatLon[];
  maxBoundsZoom?: number;
  padding?: number;
  /** zastávky MHD jako vrstva */
  stops?: Stop[];
  user?: LatLon | null;
  /** mapa jen na koukání (bez otáčení), jinak plně ovladatelná */
  label: string;
  role?: "img" | "application";
  onReady?: (ctx: ReadyCtx) => void | (() => void);
  children?: React.ReactNode;
}

/**
 * Vektorová mapa (MapLibre + PMTiles) ve stylu AR Geodetu, doladěná pro MHD.
 * Den/noc podle motivu systému. Bez WebGL nebo dat ukáže hlášku místo prázdné plochy.
 */
export function VectorMap({ className = "h-64", center, zoom, bounds, maxBoundsZoom = 17, padding = 32, stops, user, label, role = "img", onReady, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    if (!hasWebGL()) {
      setFailed(true);
      return;
    }
    let disposed = false;
    let map: MlMap | null = null;
    let cleanupReady: void | (() => void);
    loadMapLib()
      .then((lib) => {
        if (disposed || !ref.current) return;
        const variant = mapVariant();
        map = new lib.Map({
          container: ref.current,
          style: buildStyle(variant, PMTILES_URL, new URL(GLYPHS_BASE, window.location.origin).href),
          center: [center.lon, center.lat],
          zoom,
          maxZoom: 19.5,
          minZoom: 9,
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          fadeDuration: 150,
        });
        map.touchZoomRotate.disableRotation();
        map.addControl(new lib.NavigationControl({ showCompass: false }), "bottom-right");
        map.once("style.load", () => {
          if (disposed || !map) return;
          if (stops?.length) addStopsLayer(map, stops, variant);
          if (user) addUserDot(map, user);
          if (bounds && bounds.length > 1) {
            const b = new lib.LngLatBounds();
            bounds.forEach((p) => b.extend([p.lon, p.lat]));
            map.fitBounds(b, { padding, maxZoom: maxBoundsZoom, duration: 0 });
          }
          cleanupReady = onReadyRef.current?.({ map, lib, variant });
          setLoading(false);
        });
        map.on("error", (e) => {
          console.warn("[mapa]", e?.error?.message ?? e);
          // jednotlivé chybějící dlaždice/glyfy nevadí; selhání zdroje hned na začátku ano
          if (!map?.loaded() && /pmtiles|source|Failed to fetch/i.test(String(e?.error?.message ?? ""))) setFailed(true);
        });
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
      if (typeof cleanupReady === "function") cleanupReady();
      map?.remove();
    };
    // mapa se staví jednou; změny dat řeší rodič přes `key`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (failed) return <p className="rounded-xl bg-card-2 p-3 text-sm text-muted">Mapu se nepodařilo načíst (chybí připojení nebo WebGL).</p>;

  return (
    <div className={`vector-map relative w-full overflow-hidden bg-card-2 ${className}`}>
      <div ref={ref} className="absolute inset-0" role={role} aria-label={label} />
      {loading && <div className="pointer-events-none absolute inset-0 animate-pulse bg-card-2" aria-hidden />}
      {children}
    </div>
  );
}
