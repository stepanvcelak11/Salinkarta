"use client";

import type { Map as MlMap } from "maplibre-gl";
import type { LatLon } from "../types";
import type { MapVariant } from "./style";

export interface ReachData {
  horizon: number;
  speed: number;
  detour: number;
  stops: { name: string; lat: number; lon: number; min: number }[];
}

export const REACH_BANDS = [
  { min: 30, color: "#ff8a3d", label: "30 min" },
  { min: 20, color: "#ffd23f", label: "20 min" },
  { min: 10, color: "#2fbf5b", label: "10 min" },
] as const;

const C = 40075016.686;
const mx = (lon: number) => ((lon + 180) / 360) * C;
const my = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return (C / (2 * Math.PI)) * Math.log(Math.tan(Math.PI / 4 + r / 2));
};
const unLat = (y: number) => (2 * Math.atan(Math.exp((y * 2 * Math.PI) / C)) - Math.PI / 2) * (180 / Math.PI);
const unLon = (x: number) => (x / C) * 360 - 180;

/**
 * Dojezdová mapa jako průsvitná vrstva: pásma se nejdřív slijí do jednoho obrázku (žádné
 * tmavší překryvy kruhů) a ten se položí přes mapu pod popisky – ulice a domy zůstanou vidět.
 */
export function showReach(map: MlMap, data: ReachData, origin: LatLon, variant: MapVariant) {
  hideReach(map);
  const mPerMin = (data.speed * 1000) / 60 / data.detour;
  const cos = Math.cos((origin.lat * Math.PI) / 180);
  const pts = [{ lat: origin.lat, lon: origin.lon, min: 0 }, ...data.stops];
  // rozsah v Mercatoru (metry na rovníku → měřítko 1/cos)
  const pad = 900 / cos;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pts) {
    const x = mx(p.lon), y = my(p.lat);
    x0 = Math.min(x0, x - pad);
    x1 = Math.max(x1, x + pad);
    y0 = Math.min(y0, y - pad);
    y1 = Math.max(y1, y + pad);
  }
  // ~8 m na pixel, max. 2048 px
  const scale = Math.min(1 / (8 / cos), 2048 / Math.max(x1 - x0, y1 - y0));
  const W = Math.ceil((x1 - x0) * scale), H = Math.ceil((y1 - y0) * scale);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  for (const band of REACH_BANDS) {
    g.fillStyle = band.color;
    g.beginPath();
    for (const p of pts) {
      if (p.min > band.min) continue;
      const m = Math.min(800, (band.min - p.min) * mPerMin);
      if (m < 30) continue;
      const cx = (mx(p.lon) - x0) * scale, cy = (y1 - my(p.lat)) * scale;
      const r = (m / cos) * scale;
      g.moveTo(cx + r, cy);
      g.arc(cx, cy, r, 0, Math.PI * 2);
    }
    g.fill();
  }
  // hrany pásem: tenká linka kolem každého pásma, ať jde poznat, kde končí
  const img = g.getImageData(0, 0, W, H);
  const out = g.createImageData(W, H);
  const d = img.data, o = out.data;
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = (y * W + x) * 4;
      if (!d[i + 3]) continue;
      const edge = [i - 4, i + 4, i - W * 4, i + W * 4].some((j) => d[j + 3] === 0 || d[j] !== d[i] || d[j + 1] !== d[i + 1]);
      o[i] = d[i];
      o[i + 1] = d[i + 1];
      o[i + 2] = d[i + 2];
      o[i + 3] = edge ? 230 : variant === "noc" ? 55 : 62;
    }
  g.putImageData(out, 0, 0);
  const url = canvas.toDataURL("image/png");
  const coords: [[number, number], [number, number], [number, number], [number, number]] = [
    [unLon(x0), unLat(y1)],
    [unLon(x1), unLat(y1)],
    [unLon(x1), unLat(y0)],
    [unLon(x0), unLat(y0)],
  ];
  map.addSource("dojezd", { type: "image", url, coordinates: coords });
  const before = map.getLayer("cisla-popisna") ? "cisla-popisna" : undefined;
  map.addLayer({ id: "dojezd", type: "raster", source: "dojezd", paint: { "raster-opacity": 0.9, "raster-resampling": "linear", "raster-fade-duration": 0 } }, before);
}

export function hideReach(map: MlMap) {
  if (map.getLayer("dojezd")) map.removeLayer("dojezd");
  if (map.getSource("dojezd")) map.removeSource("dojezd");
}
