"use client";

import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { subscribeVehicles } from "../liveStore";
import type { StreamVehicle } from "../liveVehicles";
import { loadLineSnap, snapToLine } from "./lineSnap";
import { MotionModel, type JamRange, type MotionFrame, type Profiles } from "./liveMotion";
import { MODE_COLOR, NIGHT_COLOR } from "./runtime";
import { FONT_B, type MapVariant } from "./style";
import type { Vehicles3D } from "./vehicles3d";

// naučené tempo úseků (jednou) a kolony (každé 2 min) – sdílené pro všechny mapy
let profilesP: Promise<Profiles | null> | null = null;
let jamsAt = 0;
let jamsP: Promise<JamRange[]> | null = null;
function loadMotionData(model: MotionModel) {
  profilesP ??= fetch("/map/pohyb.json")
    .then((r) => (r.ok ? (r.json() as Promise<{ segments: Profiles }>) : null))
    .then((b) => b?.segments ?? null)
    .catch(() => null);
  profilesP.then((p) => model.setProfiles(p));
  if (!jamsP || Date.now() - jamsAt > 2 * 60_000) {
    jamsAt = Date.now();
    jamsP = fetch("/api/traffic")
      .then((r) => (r.ok ? (r.json() as Promise<{ jams: { line?: [number, number][]; speedKmh: number; level: number }[] }>) : null))
      .then((b) =>
        (b?.jams ?? [])
          .filter((j) => j.line && j.line.length > 1)
          // rychlost v koloně proti běžným ~25 km/h ve městě
          .map((j) => ({ line: j.line!, slow: Math.max(0.15, Math.min(0.9, (j.speedKmh || 3) / 25)) })),
      )
      .catch(() => []);
  }
  jamsP.then((j) => model.setJams(j));
}

/** Ikona vozu: kolečko s „nosem“ ve směru jízdy (kreslené do canvasu, 2× hustota). */
function vehicleIcon(color: string): { width: number; height: number; data: Uint8ClampedArray } {
  const S = 56;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const r = 17;
  g.translate(S / 2, S / 2);
  // nos (špička nahoru = sever, rotuje se podle směru)
  g.beginPath();
  g.moveTo(0, -r - 9);
  g.lineTo(9, -r + 5);
  g.lineTo(-9, -r + 5);
  g.closePath();
  g.fillStyle = "#fff";
  g.fill();
  g.beginPath();
  g.moveTo(0, -r - 5.5);
  g.lineTo(6, -r + 4);
  g.lineTo(-6, -r + 4);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = "#fff";
  g.fill();
  g.beginPath();
  g.arc(0, 0, r - 3, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  const img = g.getImageData(0, 0, S, S);
  return { width: S, height: S, data: img.data };
}

const ICONS = { tram: MODE_COLOR.tram, trolleybus: MODE_COLOR.trolleybus, bus: MODE_COLOR.bus, night: NIGHT_COLOR } as const;
const iconFor = (v: StreamVehicle) => (/^N/i.test(v.line) ? "voz-night" : `voz-${v.mode === "tram" || v.mode === "trolleybus" ? v.mode : "bus"}`);

export interface LiveLayerOptions {
  /** jen tyto linky (jinak všechny městské) */
  lines?: string[];
  /** zvýrazněný vůz (např. ten, kterým pojedeš) */
  highlightId?: number | null;
  /** od jakého přiblížení vozy ukazovat */
  minzoom?: number;
}

/** odhlášení vrstvy + přepnutí na 3D modely vozů (při 3D pohledu mapy) */
export interface LiveHandle {
  (): void;
  set3d(on: boolean, variant: MapVariant): void;
}

/**
 * Přidá do mapy vrstvu živých poloh vozů MHD. Vozy se mezi aktualizacemi (~10 s) plynule
 * přesouvají. Vrací funkci, která vrstvu odhlásí.
 */
export function attachLiveVehicles(map: MlMap, opts: LiveLayerOptions = {}): LiveHandle {
  const lines = opts.lines?.length ? new Set(opts.lines.map((l) => l.toUpperCase())) : null;
  for (const [k, color] of Object.entries(ICONS)) if (!map.hasImage(`voz-${k}`)) map.addImage(`voz-${k}`, vehicleIcon(color), { pixelRatio: 2 });
  map.addSource("vozy", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  const minzoom = opts.minzoom ?? 11;
  const hl = opts.highlightId ?? -1;
  map.addLayer({
    id: "vozy-hl",
    type: "circle",
    source: "vozy",
    minzoom,
    filter: ["==", ["get", "id"], hl],
    paint: { "circle-radius": 19, "circle-color": "#FFD400", "circle-opacity": 0.45, "circle-stroke-color": "#FFD400", "circle-stroke-width": 2 },
  });
  map.addLayer({
    id: "vozy",
    type: "symbol",
    source: "vozy",
    minzoom,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-rotate": ["get", "bearing"],
      "icon-rotation-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.55, 14, 0.8, 17, 1],
      "symbol-sort-key": ["case", ["==", ["get", "id"], hl], 1, 0],
      "text-field": ["get", "line"],
      "text-font": FONT_B,
      "text-size": ["interpolate", ["linear"], ["zoom"], 11, 8, 14, 10.5, 17, 12],
      "text-allow-overlap": true,
      "text-ignore-placement": true,
      "text-rotation-alignment": "viewport",
    },
    paint: { "text-color": "#fff" },
  });

  // plynulý pohyb po trase (viz liveMotion), ikony ~12× za sekundu, 3D modely každý snímek
  const model = new MotionModel();
  loadMotionData(model);
  void loadLineSnap();
  let raf = 0;
  let last = performance.now();
  let lastDraw = 0;
  let three: Vehicles3D | null = null;
  let want3d = false;
  const frame = (ts: number) => {
    raf = requestAnimationFrame(frame);
    const live3d = want3d && three && !three.failed();
    const due = ts - lastDraw >= 80;
    if (!live3d && !due) return;
    const dt = Math.min(1, (ts - last) / 1000);
    last = ts;
    const frames: MotionFrame[] = model.step(dt);
    // vůz bez vlastní trasy přichyť na nakreslenou trasu jeho linky (jinak stojí vedle koleje)
    for (const x of frames) {
      if (x.track) continue;
      const p = snapToLine(x.v.line, x.lat, x.lon, x.bearing);
      if (!p) continue;
      x.lat = p.lat;
      x.lon = p.lon;
      x.bearing = p.bearing;
      x.snapped = true;
    }
    if (live3d) {
      three!.setFrames(frames, hl);
      if (map.getZoom() >= 15) map.triggerRepaint();
    }
    if (!due) return;
    lastDraw = ts;
    const features: GeoJSON.Feature[] = frames.map((x) => ({
      type: "Feature",
      properties: { id: x.id, line: x.v.line, icon: iconFor(x.v), bearing: x.bearing, t: x.track || x.snapped ? 1 : 0, color: ICONS[iconFor(x.v).slice(4) as keyof typeof ICONS] },
      geometry: { type: "Point", coordinates: [x.lon, x.lat] },
    }));
    (map.getSource("vozy") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
  };
  raf = requestAnimationFrame(frame);

  const jamTimer = setInterval(() => loadMotionData(model), 2 * 60_000);
  const unsubscribe = subscribeVehicles((all) => {
    model.update([...all.values()].filter((v) => !lines || lines.has(v.line.toUpperCase())));
  });

  /** 3D: od přiblížení 15 místo ikon modely vozů (three.js se načte až při prvním zapnutí) */
  const show3d = (on: boolean) => {
    if (!map.getLayer("vozy")) return;
    const z = 15;
    // ve 3D je místo ikony model – jen u vozů, které už jedou po své trase (t = 1)
    const modeled = ["==", ["get", "t"], 1];
    map.setPaintProperty("vozy", "icon-opacity", on ? ["step", ["zoom"], 1, z, ["case", modeled, 0, 1]] : 1);
    // číslo linky zůstane nad vozem, jen s obrysem v barvě linky místo ikony
    map.setPaintProperty("vozy", "text-halo-color", on ? ["step", ["zoom"], "rgba(0,0,0,0)", z, ["case", modeled, ["get", "color"], "rgba(0,0,0,0)"]] : "rgba(0,0,0,0)");
    map.setPaintProperty("vozy", "text-halo-width", on ? ["step", ["zoom"], 0, z, ["case", modeled, 2.2, 0]] : 0);
    map.setPaintProperty("vozy-hl", "circle-opacity", on ? ["step", ["zoom"], 0.45, z, 0] : 0.45);
    map.setPaintProperty("vozy-hl", "circle-stroke-opacity", on ? ["step", ["zoom"], 1, z, 0] : 1);
    if (three && map.getLayer("vozy-3d")) map.setLayoutProperty("vozy-3d", "visibility", on ? "visible" : "none");
  };
  let loading: Promise<void> | null = null;
  // 3D modely (three.js) si stáhni dopředu, ať je přepnutí do 3D okamžité
  const prefetch = window.setTimeout(() => void import("./vehicles3d").catch(() => {}), 4000);
  let disposed = false;
  const handle = (() => {
    disposed = true;
    clearTimeout(prefetch);
    clearInterval(jamTimer);
    unsubscribe();
    if (raf) cancelAnimationFrame(raf);
    if (three) {
      if (map.getLayer("vozy-3d")) map.removeLayer("vozy-3d");
      three.dispose();
    }
  }) as LiveHandle;
  handle.set3d = (on, variant) => {
    want3d = on;
    if (on && !three) {
      loading ??= import("./vehicles3d").then(({ createVehicles3D }) => {
        if (disposed || !map.getLayer("vozy")) return;
        three = createVehicles3D(map, variant);
        map.addLayer(three.layer, "vozy-hl");
        show3d(want3d);
      });
      return;
    }
    three?.setVariant(variant);
    show3d(on && !!three && !three.failed());
  };
  return handle;
}
