"use client";

import type { GeoJSONSource } from "maplibre-gl";
import { useEffect, useMemo, useRef } from "react";
import { riddenGeo } from "@/lib/achievements";
import { MODE_COLOR } from "@/lib/map/runtime";
import type { TripLog } from "@/lib/trip";
import { VectorMap, type ReadyCtx } from "./VectorMap";

/** „Projeté Brno“: všechny úseky, kterými jsi jel, v barvách šalin, trolejbusů a busů. */
export function RiddenMap({ logs }: { logs: TripLog[] }) {
  const { geo, points } = useMemo(() => riddenGeo(logs), [logs]);
  const ctx = useRef<ReadyCtx | null>(null);
  useEffect(() => {
    (ctx.current?.map.getSource("projete") as GeoJSONSource | undefined)?.setData(geo);
  }, [geo]);
  const bounds = points.length > 1 ? points.map(([lat, lon]) => ({ lat, lon })) : undefined;
  return (
    <VectorMap
      className="h-64 rounded-2xl"
      center={{ lat: 49.1951, lon: 16.6068 }}
      zoom={11.5}
      bounds={bounds}
      padding={30}
      maxBoundsZoom={14}
      linesOpacity={0.25}
      toggle3d={false}
      label="Mapa projetých úseků MHD"
      onReady={(c) => {
        ctx.current = c;
        c.map.addSource("projete", { type: "geojson", data: geo });
        const color = ["match", ["get", "mode"], "tram", MODE_COLOR.tram, "trolleybus", MODE_COLOR.trolleybus, MODE_COLOR.bus] as unknown as string;
        c.map.addLayer({ id: "projete-halo", type: "line", source: "projete", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5, 15, 11], "line-opacity": 0.8 } });
        c.map.addLayer({
          id: "projete",
          type: "line",
          source: "projete",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": color, "line-width": ["interpolate", ["linear"], ["zoom"], 10, ["min", 6, ["+", 2.5, ["get", "n"]]], 15, ["min", 12, ["+", 5, ["get", "n"]]]] },
        });
      }}
    />
  );
}
