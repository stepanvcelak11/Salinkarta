"use client";

import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { subscribeVehicles } from "../liveStore";
import type { StreamVehicle } from "../liveVehicles";
import { MODE_COLOR, NIGHT_COLOR } from "./runtime";
import { FONT_B } from "./style";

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

/**
 * Přidá do mapy vrstvu živých poloh vozů MHD. Vozy se mezi aktualizacemi (~10 s) plynule
 * přesouvají. Vrací funkci, která vrstvu odhlásí.
 */
export function attachLiveVehicles(map: MlMap, opts: LiveLayerOptions = {}): () => void {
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

  /** zobrazované polohy (animované) */
  const shown = new Map<number, { lat: number; lon: number; fromLat: number; fromLon: number; toLat: number; toLon: number; v: StreamVehicle }>();
  let t0 = 0;
  let raf = 0;
  const DUR = 1500;
  const render = () => {
    const k = Math.min(1, (performance.now() - t0) / DUR);
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    const features: GeoJSON.Feature[] = [];
    for (const [id, s] of shown) {
      s.lat = s.fromLat + (s.toLat - s.fromLat) * e;
      s.lon = s.fromLon + (s.toLon - s.fromLon) * e;
      features.push({ type: "Feature", properties: { id, line: s.v.line, icon: iconFor(s.v), bearing: s.v.bearing }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } });
    }
    (map.getSource("vozy") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
    raf = k < 1 ? requestAnimationFrame(render) : 0;
  };

  const unsubscribe = subscribeVehicles((all) => {
    const seen = new Set<number>();
    for (const v of all.values()) {
      if (lines && !lines.has(v.line.toUpperCase())) continue;
      seen.add(v.id);
      const s = shown.get(v.id);
      // velký skok (vůz se objevil jinde, např. po výjezdu z vozovny) bez animace
      const jump = !s || Math.abs(s.lat - v.lat) + Math.abs(s.lon - v.lon) > 0.01;
      if (!s || jump) shown.set(v.id, { lat: v.lat, lon: v.lon, fromLat: v.lat, fromLon: v.lon, toLat: v.lat, toLon: v.lon, v });
      else Object.assign(s, { fromLat: s.lat, fromLon: s.lon, toLat: v.lat, toLon: v.lon, v });
    }
    for (const id of shown.keys()) if (!seen.has(id)) shown.delete(id);
    t0 = performance.now();
    if (!raf) raf = requestAnimationFrame(render);
  });

  return () => {
    unsubscribe();
    if (raf) cancelAnimationFrame(raf);
  };
}
