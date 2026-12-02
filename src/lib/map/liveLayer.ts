"use client";

import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { subscribeVehicles } from "../liveStore";
import type { StreamVehicle } from "../liveVehicles";
import { MotionModel } from "./liveMotion";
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

  // plynulý pohyb po trase mezi hlášeními (viz liveMotion), vykreslení ~12× za sekundu
  const model = new MotionModel();
  let raf = 0;
  let last = performance.now();
  let lastDraw = 0;
  const frame = (ts: number) => {
    raf = requestAnimationFrame(frame);
    if (ts - lastDraw < 80) return;
    const dt = Math.min(1, (ts - last) / 1000);
    last = ts;
    lastDraw = ts;
    const features: GeoJSON.Feature[] = model.step(dt).map((x) => ({
      type: "Feature",
      properties: { id: x.id, line: x.v.line, icon: iconFor(x.v), bearing: x.bearing },
      geometry: { type: "Point", coordinates: [x.lon, x.lat] },
    }));
    (map.getSource("vozy") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
  };
  raf = requestAnimationFrame(frame);

  const unsubscribe = subscribeVehicles((all) => {
    model.update([...all.values()].filter((v) => !lines || lines.has(v.line.toUpperCase())));
  });

  return () => {
    unsubscribe();
    if (raf) cancelAnimationFrame(raf);
  };
}
