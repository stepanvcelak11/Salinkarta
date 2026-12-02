"use client";

import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import type { LatLon } from "../types";
import type { MapVariant } from "./style";

export interface ReachData {
  horizon: number;
  speed: number;
  detour: number;
  stops: { name: string; lat: number; lon: number; min: number }[];
}

export const REACH_BANDS = [
  { min: 30, light: "#f8d6bf", dark: "#4a2c20", label: "30 min" },
  { min: 20, light: "#f4e7a8", dark: "#46401f", label: "20 min" },
  { min: 10, light: "#c3e8c5", dark: "#1f4a2c", label: "10 min" },
] as const;

/**
 * Dojezdová mapa: z každé dosažitelné zastávky dojdeš ještě kus pěšky za zbylý čas – kruhy
 * (v metrech) pro pásma 10/20/30 min. Kreslí se pod silnice a budovy jako podbarvení terénu.
 */
export function showReach(map: MlMap, data: ReachData, origin: LatLon, variant: MapVariant) {
  hideReach(map);
  const mPerMin = ((data.speed * 1000) / 60) / data.detour;
  const features: GeoJSON.Feature[] = [];
  const pts = [{ lat: origin.lat, lon: origin.lon, min: 0 }, ...data.stops];
  for (const band of REACH_BANDS) {
    for (const p of pts) {
      if (p.min > band.min) continue;
      const m = Math.min(800, (band.min - p.min) * mPerMin);
      if (m < 30) continue;
      features.push({ type: "Feature", properties: { b: band.min, m }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } });
    }
  }
  map.addSource("dojezd", { type: "geojson", data: { type: "FeatureCollection", features } });
  const cos = Math.cos((origin.lat * Math.PI) / 180);
  const k = (z: number) => (512 * 2 ** z) / (40075016.686 * cos);
  const before = map.getLayer("silnice-hrana") ? "silnice-hrana" : undefined;
  for (const band of REACH_BANDS) {
    map.addLayer(
      {
        id: `dojezd-${band.min}`,
        type: "circle",
        source: "dojezd",
        filter: ["==", ["get", "b"], band.min],
        paint: {
          "circle-color": variant === "noc" ? band.dark : band.light,
          "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 8, ["*", ["get", "m"], k(8)], 20, ["*", ["get", "m"], k(20)]],
          "circle-blur": 0.15,
          "circle-pitch-alignment": "map",
        },
      },
      before,
    );
  }
}

export function hideReach(map: MlMap) {
  for (const b of REACH_BANDS) if (map.getLayer(`dojezd-${b.min}`)) map.removeLayer(`dojezd-${b.min}`);
  if (map.getSource("dojezd")) map.removeSource("dojezd");
}

export type { GeoJSONSource };
