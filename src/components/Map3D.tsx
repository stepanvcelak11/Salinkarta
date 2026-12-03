"use client";

import { isEco } from "@/lib/power";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MlMap, StyleSpecification, LayerSpecification } from "maplibre-gl";
import { Box, Compass, LocateFixed, Mountain, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PlatformsResponse } from "@/app/api/platforms/route";
import type { SheltersResponse } from "@/app/api/shelters/route";
import { addLinesLayer, addStopsLayer, addUserDot, GLYPHS_BASE, hasWebGL, loadMapLib, mapVariant, MODE_COLOR, tilesUrl } from "@/lib/map/runtime";
import { attachLiveVehicles, type LiveHandle, type RideView } from "@/lib/map/liveLayer";
import { RideViewSwitch } from "./RideViewSwitch";
import { useMapPrefs } from "./MapPrefs";
import { LiveSourceBadge } from "./LiveSourceBadge";
import { VehicleCard } from "./VehicleCard";
import { getVehicle } from "@/lib/liveStore";
import { buildStops3d, orientFromLines, platformKey, type Orientation } from "@/lib/map/stops3d";
import { buildStyle, FONT, FONT_B, PALETTES, type MapVariant } from "@/lib/map/style";
import { roofLayer, scene3d, wallsPaint } from "@/lib/map/buildings3d";
import type { LatLon, Stop } from "@/lib/types";

/** Terén: výškové dlaždice Mapzen/AWS (celý svět, zdarma) – stejné jako 3D pohled AR Geodetu. */
const TERRAIN_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export function style3d(variant: MapVariant, terrain: boolean): StyleSpecification {
  const S = buildStyle(variant, tilesUrl(), new URL(GLYPHS_BASE, window.location.origin).href);
  const P = PALETTES[variant];
  const light = variant === "den";
  const i = S.layers.findIndex((l) => l.id === "budovy");
  const extrusion: LayerSpecification = {
    id: "budovy-3d",
    type: "fill-extrusion",
    source: "pm",
    "source-layer": "buildings",
    minzoom: 13,
    paint: wallsPaint(variant) as LayerSpecification["paint"],
  } as LayerSpecification;
  S.layers.splice(i, 1, extrusion, roofLayer(variant));
  S.layers = S.layers.filter((l) => l.id !== "budovy-hrana" && l.id !== "cisla-popisna");
  S.sky = {
    "sky-color": light ? "#8fc4f4" : "#0b1220",
    "horizon-color": light ? "#e6f0fa" : "#233150",
    "fog-color": light ? "#e6f0fa" : "#233150",
    "fog-ground-blend": 0.92,
    "horizon-fog-blend": 0.85,
    "sky-horizon-blend": 0.7,
  };
  if (terrain) {
    S.sources.teren = { type: "raster-dem", tiles: [TERRAIN_URL], encoding: "terrarium", tileSize: 256, maxzoom: 15, attribution: "Terén: Mapzen/AWS" };
    S.terrain = { source: "teren", exaggeration: 1 };
    S.layers.splice(2, 0, { id: "stin", type: "hillshade", source: "teren", paint: { "hillshade-exaggeration": 0.3, "hillshade-shadow-color": light ? "#5a5245" : "#000" } });
  }
  return S;
}

interface Props {
  stops: Stop[];
  focus: LatLon;
  user: LatLon | null;
  className?: string;
}

/** 3D Brno: budovy do výšky, terén a zastávky jako modely (ostrůvek, označník, budka). */
export function Map3D({ stops, focus, user, className = "h-[68dvh]" }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [terrain, setTerrain] = useState(true);
  const [rideView, setRideView] = useState<RideView>("third");
  const [pitched, setPitched] = useState(true);
  const [info, setInfo] = useState<string | null>(null);
  const data = useRef<{ platforms: PlatformsResponse | null; shelters: SheltersResponse | null }>({ platforms: null, shelters: null });
  const liveOn = useMapPrefs().liveVehicles;
  const liveRef = useRef<LiveHandle | null>(null);
  /** vůz, se kterým jede kamera */
  const [riding, setRiding] = useState<{ id: number; line: string } | null>(null);
  const [cardId, setCardId] = useState<number | null>(null);

  useEffect(() => {
    if (!hasWebGL()) {
      setFailed(true);
      return;
    }
    let disposed = false;
    let map: MlMap | null = null;
    const variant = mapVariant();
    const P = PALETTES[variant];
    const orient = new Map<string, Orientation>();

    const addOverlays = (m: MlMap) => {
      if (m.getSource("z3d")) return;
      // domy, střechy a podklad podle skutečné denní doby (ne podle motivu aplikace)
      scene3d(m, true, variant);
      addLinesLayer(m, variant, { opacity: 0.9 });
      addStopsLayer(m, stops, variant, { maxzoom: 15.5, labelMinzoom: 14 });
      if (userRef.current) addUserDot(m, userRef.current);
      // živé vozy MHD jako 3D modely (na terénu) – klepnutím na vůz s ním kamera pojede
      if (liveOn && !liveRef.current) {
        const h = attachLiveVehicles(m, { minzoom: 12 });
        liveRef.current = h;
        h.set3d(true, variant);
        m.on("click", "vozy", (e) => {
          const f = e.features?.[0];
          const id = Number(f?.properties?.id);
          if (!id) return;
          setCardId(id);
        });
      }
      const pl = data.current.platforms?.platforms ?? [];
      const sh = data.current.shelters?.points ?? [];
      const { boxes, labels } = buildStops3d(pl, sh, orient);
      m.addSource("z3d", { type: "geojson", data: boxes });
      m.addSource("z3d-popisky", { type: "geojson", data: labels });
      const ext = (id: string, part: string, color: unknown, opacity: number): LayerSpecification => ({
        id,
        type: "fill-extrusion",
        source: "z3d",
        minzoom: 15,
        filter: ["==", ["get", "part"], part],
        paint: { "fill-extrusion-color": color as string, "fill-extrusion-opacity": opacity, "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "height"] },
      });
      m.addLayer(ext("z3d-deska", "deska", variant === "den" ? "#b9b2a3" : "#56605c", 1));
      m.addLayer(ext("z3d-konstrukce", "konstrukce", variant === "den" ? "#4b5257" : "#9aa3a0", 1));
      m.addLayer(ext("z3d-cedule", "cedule", ["get", "color"], 1));
      m.addLayer(ext("z3d-strecha", "strecha", ["get", "color"], 0.95));
      m.addLayer(ext("z3d-sklo", "sklo", "#a8dcf0", 0.4));
      const color = ["match", ["get", "mode"], "tram", MODE_COLOR.tram, "trolleybus", MODE_COLOR.trolleybus, MODE_COLOR.bus] as unknown as string;
      m.addLayer({
        id: "z3d-nazvy",
        type: "symbol",
        source: "z3d-popisky",
        minzoom: 15.5,
        layout: {
          "text-field": ["format", ["get", "name"], { "text-font": ["literal", FONT_B] }, "\n", {}, ["get", "lines"], { "font-scale": 0.82, "text-font": ["literal", FONT] }],
          "text-font": FONT_B,
          "text-size": 12,
          "text-anchor": "bottom",
          "text-offset": [0, -1.2],
          "text-max-width": 12,
          "text-optional": true,
        },
        paint: { "text-color": color, "text-halo-color": P.textHalo, "text-halo-width": 1.8 },
      });
    };

    Promise.all([
      loadMapLib(),
      fetch("/api/platforms").then((r) => (r.ok ? (r.json() as Promise<PlatformsResponse>) : null)).catch(() => null),
      fetch("/api/shelters").then((r) => (r.ok ? (r.json() as Promise<SheltersResponse>) : null)).catch(() => null),
    ])
      .then(([lib, platforms, shelters]) => {
        if (disposed || !ref.current) return;
        data.current = { platforms, shelters };
        if (!shelters?.ok) setInfo("Údaje o budkách z OpenStreetMap se teď nepodařilo načíst – zastávky jsou bez budek.");
        map = new lib.Map({
          container: ref.current,
          style: style3d(variant, true),
          center: [focus.lon, focus.lat],
          zoom: 17.2,
          pitch: 58,
          bearing: -20,
          maxPitch: 78,
          pixelRatio: Math.min(window.devicePixelRatio || 1, isEco() ? 1.5 : 2),
          minZoom: 10,
          attributionControl: { compact: true },
          canvasContextAttributes: { antialias: true },
        });
        mapRef.current = map;
        // ladění: ?mapdebug v adrese zpřístupní mapu v konzoli (window.__map)
        if (window.location.search.includes("mapdebug")) (window as unknown as { __map?: MlMap }).__map = map;
        map.addControl(new lib.NavigationControl({ visualizePitch: true }), "bottom-right");
        map.on("style.load", () => {
          if (disposed || !map) return;
          addOverlays(map);
          setLoading(false);
        });
        // natočení zastávek podle skutečných silnic a kolejí z dat mapy (počítá se pro výřez, jakmile jsou dlaždice načtené)
        map.on("idle", () => {
          if (disposed || !map || map.getZoom() < 15) return;
          const pl = data.current.platforms?.platforms ?? [];
          const b = map.getBounds();
          const todo = pl.filter((p) => !orient.has(platformKey(p)) && b.contains([p.lon, p.lat]));
          if (!todo.length) return;
          const lines: { coords: GeoJSON.Position[]; rail: boolean }[] = [];
          for (const f of map.querySourceFeatures("pm", { sourceLayer: "roads" })) {
            const k = f.properties?.kind;
            const rail = k === "rail" && f.properties?.kind_detail === "tram";
            if (!rail && !(k === "major_road" || k === "minor_road" || k === "highway" || k === "other")) continue;
            const g = f.geometry;
            if (g.type === "LineString") lines.push({ coords: g.coordinates, rail });
            else if (g.type === "MultiLineString") g.coordinates.forEach((c) => lines.push({ coords: c, rail }));
          }
          if (!lines.length) return;
          let changed = false;
          for (const p of todo) {
            const o = orientFromLines(p, lines);
            orient.set(platformKey(p), o ?? { bearing: p.bearing ?? 0, side: 1 });
            changed ||= !!o;
          }
          const src = map.getSource("z3d") as import("maplibre-gl").GeoJSONSource | undefined;
          if (changed && src) src.setData(buildStops3d(pl, data.current.shelters?.points ?? [], orient).boxes);
        });
        map.on("error", (e) => console.warn("[mapa 3D]", e?.error?.message ?? e));
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
      liveRef.current?.();
      liveRef.current = null;
      map?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // poloha uživatele: GPS často odpoví až po načtení mapy
  const userRef = useRef(user);
  userRef.current = user;
  useEffect(() => {
    const m = mapRef.current;
    if (m?.getSource("z3d")) addUserDot(m, user);
  }, [user?.lat, user?.lon]);

  // přelet na jinou zastávku
  useEffect(() => {
    mapRef.current?.flyTo({ center: [focus.lon, focus.lat], zoom: 17.6, pitch: pitched ? 62 : 0, duration: 1600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus.lat, focus.lon]);

  const toggleTerrain = () => {
    const m = mapRef.current;
    if (!m) return;
    const next = !terrain;
    setTerrain(next);
    m.setTerrain(next ? { source: "teren", exaggeration: 1 } : null);
  };

  if (failed) return <p className="rounded-xl bg-card-2 p-3 text-sm text-muted">3D mapu se nepodařilo spustit (chybí připojení nebo WebGL).</p>;

  const btn = "flex items-center gap-1 rounded-full bg-card/95 px-2.5 py-1.5 text-xs font-bold shadow-card active:scale-95";
  return (
    <div className="space-y-2">
      <div className={`vector-map relative w-full overflow-hidden rounded-2xl bg-card-2 ${className}`}>
        <div ref={ref} style={{ position: "absolute", inset: 0 }} role="application" aria-label="3D mapa Brna se zastávkami" />
        {loading && <div className="pointer-events-none absolute inset-0 animate-pulse bg-card-2" aria-hidden />}
        <div className="absolute left-2 top-2 z-10 flex flex-wrap gap-1.5">
          {user && (
            <button type="button" className={btn} onClick={() => mapRef.current?.flyTo({ center: [user.lon, user.lat], zoom: 17.8, duration: 1200 })}>
              <LocateFixed className="h-3.5 w-3.5 text-bus" /> Na mě
            </button>
          )}
          <button
            type="button"
            className={btn}
            onClick={() => {
              const next = !pitched;
              setPitched(next);
              mapRef.current?.easeTo({ pitch: next ? 62 : 0, duration: 600 });
            }}
          >
            <Box className="h-3.5 w-3.5 text-accent" /> {pitched ? "2D" : "3D"}
          </button>
          <button type="button" className={btn} onClick={() => mapRef.current?.easeTo({ bearing: 0, duration: 500 })}>
            <Compass className="h-3.5 w-3.5" /> Sever
          </button>
          <button type="button" className={`${btn} ${terrain ? "" : "opacity-60"}`} onClick={toggleTerrain} aria-pressed={terrain}>
            <Mountain className="h-3.5 w-3.5 text-ok" /> Terén
          </button>
        </div>
        {cardId !== null && (
          <VehicleCard
            id={cardId}
            className="absolute inset-x-2 bottom-2 z-20 mx-auto max-w-sm"
            onClose={() => setCardId(null)}
            onFollow={() => {
              const m = mapRef.current, h = liveRef.current;
              const v = getVehicle(cardId);
              setCardId(null);
              if (!m || !h) return;
              setRiding({ id: cardId, line: v?.line ?? "" });
              m.easeTo({ pitch: 66, zoom: Math.max(m.getZoom(), 17.8), duration: 600 });
              h.follow(cardId, () => setRiding(null));
              h.setRideView(rideView);
            }}
          />
        )}
        {liveOn && !loading && !riding && <LiveSourceBadge className="absolute bottom-2 left-2 z-10" />}
        {riding && (
          <div className="absolute inset-x-2 bottom-2 z-10 flex flex-col gap-1.5 rounded-2xl bg-card/95 p-2 pl-3 text-xs font-bold shadow-card">
            <div className="flex items-center gap-2">
              <Video className="h-4 w-4 shrink-0 text-accent" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">Jedeš s vozem linky {riding.line} (č. {riding.id})</span>
                <span className="block truncate text-[10px] font-semibold text-muted">Táhni = rozhlížení · dva prsty = zoom</span>
              </span>
              <button type="button" className="btn-soft min-h-8 shrink-0 px-2.5 text-xs" onClick={() => liveRef.current?.follow(null)}>
                <X className="h-3.5 w-3.5" /> Vystoupit
              </button>
            </div>
            <RideViewSwitch
              value={rideView}
              onChange={(v) => {
                setRideView(v);
                liveRef.current?.setRideView(v);
              }}
              onGyro={(on) => liveRef.current?.setGyro(on)}
            />
          </div>
        )}
      </div>
      <p className="px-1 text-[11px] text-muted">
        Dva prsty: otáčení a naklopení.{liveOn ? " Šaliny, trolejbusy a busy jezdí živě – klepni na vůz – uvidíš, co je to za typ, a můžeš s ním jet." : ""} Budky jsou jen tam, kde je podle OpenStreetMap opravdu mají; střecha a cedule mají barvu šaliny, trolejbusu nebo autobusu.
      </p>
      {info && <p className="px-1 text-[11px] text-warn">{info}</p>}
    </div>
  );
}
