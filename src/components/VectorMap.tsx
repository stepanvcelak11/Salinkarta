"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { Box, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { buildStyle, FONT_B, PALETTES, type MapVariant } from "@/lib/map/style";
import { addStopsLayer, addUserDot, GLYPHS_BASE, hasWebGL, loadMapLib, mapVariant, tilesUrl } from "@/lib/map/runtime";
import type { LatLon, Stop } from "@/lib/types";

export type MapLib = typeof import("maplibre-gl");

export interface ReadyCtx {
  map: MlMap;
  lib: MapLib;
  variant: MapVariant;
}

/** Bod na mapě (WC, pítko, parkoviště, vlastní místo…). */
export interface MapPoint extends LatLon {
  id: string;
  /** krátký text do kolečka (např. „WC“, „P“) */
  short: string;
  /** popisek pod bodem */
  label: string;
  color: string;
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
  /** vlastní body (mění se za běhu) */
  points?: MapPoint[];
  /** zvýrazněný bod – mapa na něj přeletí */
  focusId?: string | null;
  onPointClick?: (id: string) => void;
  /** tlačítko 2D/3D (výchozí zapnuto) */
  toggle3d?: boolean;
  label: string;
  role?: "img" | "application";
  onReady?: (ctx: ReadyCtx) => void | (() => void);
  children?: React.ReactNode;
}

const pointsGeo = (points: MapPoint[], focusId: string | null | undefined): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: points.map((p) => ({ type: "Feature", properties: { id: p.id, short: p.short, label: p.label, color: p.color, focus: p.id === focusId ? 1 : 0 }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } })),
});

/** Budovy do výšky pro režim 3D (stejně jako 3D pohled AR Geodetu). */
function add3dBuildings(map: MlMap, variant: MapVariant) {
  if (map.getLayer("budovy-3d")) return;
  map.addLayer(
    {
      id: "budovy-3d",
      type: "fill-extrusion",
      source: "pm",
      "source-layer": "buildings",
      minzoom: 13,
      layout: { visibility: "none" },
      paint: {
        "fill-extrusion-color": PALETTES[variant].budova,
        "fill-extrusion-opacity": 0.92,
        "fill-extrusion-height": ["coalesce", ["get", "height"], 8],
        "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
        "fill-extrusion-vertical-gradient": true,
      },
    },
    map.getLayer("cisla-popisna") ? "cisla-popisna" : undefined,
  );
}

/**
 * Vektorová mapa (MapLibre, dlaždice z /api/tiles) ve stylu AR Geodetu, doladěná pro MHD.
 * Den/noc podle motivu systému, přepínač 2D/3D, vlastní body (WC, pítka, parkoviště…).
 */
export function VectorMap({ className = "h-64", center, zoom, bounds, maxBoundsZoom = 17, padding = 32, stops, user, points, focusId, onPointClick, toggle3d = true, label, role = "img", onReady, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tilesProblem, setTilesProblem] = useState(false);
  const [is3d, setIs3d] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const onPointClickRef = useRef(onPointClick);
  onPointClickRef.current = onPointClick;
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const focusRef = useRef(focusId);
  focusRef.current = focusId;

  useEffect(() => {
    if (!hasWebGL()) {
      setFailed("Tenhle prohlížeč neumí WebGL, mapu nejde vykreslit.");
      return;
    }
    let disposed = false;
    let map: MlMap | null = null;
    let cleanupReady: void | (() => void);
    let tileErrors = 0;
    let watchdog = 0;
    setLoading(true);
    setTilesProblem(false);
    setReady(false);
    loadMapLib()
      .then((lib) => {
        if (disposed || !ref.current) return;
        const variant = mapVariant();
        map = new lib.Map({
          container: ref.current,
          style: buildStyle(variant, tilesUrl(), new URL(GLYPHS_BASE, window.location.origin).href),
          center: [center.lon, center.lat],
          zoom,
          maxZoom: 19.5,
          minZoom: 9,
          maxPitch: 70,
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          fadeDuration: 150,
        });
        mapRef.current = map;
        map.touchZoomRotate.disableRotation();
        map.addControl(new lib.NavigationControl({ showCompass: false }), "bottom-right");
        map.once("style.load", () => {
          if (disposed || !map) return;
          add3dBuildings(map, variant);
          if (stops?.length) addStopsLayer(map, stops, variant);
          // vlastní body: barevné kolečko se zkratkou + název
          map.addSource("body", { type: "geojson", data: pointsGeo(pointsRef.current ?? [], focusRef.current) });
          map.addLayer({ id: "body", type: "circle", source: "body", paint: { "circle-radius": ["case", ["==", ["get", "focus"], 1], 15, 11], "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": ["case", ["==", ["get", "focus"], 1], 3.5, 2] } });
          map.addLayer({
            id: "body-zkratka",
            type: "symbol",
            source: "body",
            layout: { "text-field": ["get", "short"], "text-font": FONT_B, "text-size": ["case", ["==", ["get", "focus"], 1], 11, 9], "text-allow-overlap": true, "text-ignore-placement": true },
            paint: { "text-color": "#fff" },
          });
          map.addLayer({
            id: "body-nazev",
            type: "symbol",
            source: "body",
            minzoom: 14.5,
            layout: { "text-field": ["get", "label"], "text-font": FONT_B, "text-size": 11.5, "text-anchor": "top", "text-offset": [0, 1.3], "text-max-width": 10, "text-optional": true },
            paint: { "text-color": ["get", "color"], "text-halo-color": PALETTES[variant].textHalo, "text-halo-width": 1.6 },
          });
          map.on("click", "body", (e) => {
            const id = e.features?.[0]?.properties?.id;
            if (id) onPointClickRef.current?.(String(id));
          });
          map.on("mouseenter", "body", () => map && (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", "body", () => map && (map.getCanvas().style.cursor = ""));
          if (user) addUserDot(map, user);
          if (bounds && bounds.length > 1) {
            const b = new lib.LngLatBounds();
            bounds.forEach((p) => b.extend([p.lon, p.lat]));
            map.fitBounds(b, { padding, maxZoom: maxBoundsZoom, duration: 0 });
          }
          cleanupReady = onReadyRef.current?.({ map, lib, variant });
          setLoading(false);
          setReady(true);
        });
        map.on("error", (e) => {
          const msg = String(e?.error?.message ?? e?.error ?? "");
          console.warn("[mapa]", msg);
          if ((e as { sourceId?: string }).sourceId === "pm" || /tiles|Load failed|Failed to fetch|NetworkError/i.test(msg)) tileErrors++;
        });
        // hlídač: když se podklad do 12 s nenačte a padají chyby, ukaž to (místo šedé plochy)
        watchdog = window.setTimeout(() => {
          if (!disposed && map && tileErrors > 0 && !map.isSourceLoaded("pm")) setTilesProblem(true);
        }, 12_000);
        map.on("sourcedata", (e) => {
          if (e.sourceId === "pm" && e.isSourceLoaded) setTilesProblem(false);
        });
      })
      .catch(() => !disposed && setFailed("Mapu se nepodařilo spustit."));
    return () => {
      disposed = true;
      window.clearTimeout(watchdog);
      if (typeof cleanupReady === "function") cleanupReady();
      map?.remove();
      mapRef.current = null;
    };
    // mapa se staví jednou (a znovu po „Zkusit znovu“); změny bodů řeší efekt níže
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // změna bodů / zvýrazněného bodu za běhu
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("body") as GeoJSONSource | undefined)?.setData(pointsGeo(points ?? [], focusId));
    const f = focusId ? points?.find((p) => p.id === focusId) : null;
    if (f) map.flyTo({ center: [f.lon, f.lat], zoom: Math.max(map.getZoom(), 16.5), duration: 900 });
  }, [ready, points, focusId]);

  const set3d = (on: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    setIs3d(on);
    map.setLayoutProperty("budovy-3d", "visibility", on ? "visible" : "none");
    if (on) {
      map.dragRotate.enable();
      map.touchZoomRotate.enableRotation();
      map.touchPitch.enable();
      map.easeTo({ pitch: 58, bearing: map.getBearing() || -18, zoom: Math.max(map.getZoom(), 16), duration: 700 });
    } else {
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();
      map.touchPitch.disable();
      map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
    }
  };

  if (failed) return <p className="rounded-xl bg-card-2 p-3 text-sm text-muted">{failed}</p>;

  return (
    <div className={`vector-map relative w-full overflow-hidden bg-card-2 ${className}`}>
      <div ref={ref} className="absolute inset-0" role={role} aria-label={label} />
      {loading && <div className="pointer-events-none absolute inset-0 animate-pulse bg-card-2" aria-hidden />}
      {tilesProblem && (
        <div className="absolute inset-x-3 top-1/2 z-20 -translate-y-1/2 rounded-2xl bg-card p-3 text-center text-sm shadow-card">
          <p className="font-semibold">Podklad mapy se nenačetl.</p>
          <p className="mt-0.5 text-xs text-muted">Zkontroluj připojení k internetu.</p>
          <button type="button" className="btn-soft mx-auto mt-2 min-h-9 px-4 text-sm" onClick={() => setAttempt((a) => a + 1)}>
            <RotateCw className="h-4 w-4" /> Zkusit znovu
          </button>
        </div>
      )}
      {toggle3d && !loading && (
        <button
          type="button"
          onClick={() => set3d(!is3d)}
          className="absolute bottom-2 left-2 z-10 flex h-9 items-center gap-1 rounded-full bg-card/95 px-3 text-xs font-extrabold shadow-card active:scale-95"
          aria-pressed={is3d}
          aria-label={is3d ? "Přepnout mapu do 2D" : "Přepnout mapu do 3D"}
        >
          <Box className={`h-4 w-4 ${is3d ? "text-accent" : "text-muted"}`} /> {is3d ? "3D" : "2D"}
        </button>
      )}
      {children}
    </div>
  );
}
