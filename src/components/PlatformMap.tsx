"use client";

import type { GeoJSONSource } from "maplibre-gl";
import { fetchGeometry } from "@/lib/map/geometry";
import { MODE_COLOR, NIGHT_COLOR, pillElement } from "@/lib/map/runtime";
import type { LatLon, Mode, Platform } from "@/lib/types";
import { useMapPrefs } from "./MapPrefs";
import { VectorMap } from "./VectorMap";
import { quietMarker } from "@/lib/map/quietMarker";

interface Props {
  platform: Platform;
  stopName: string;
  line: string;
  mode: Mode;
  night: boolean;
  user: LatLon | null;
}

/** Malá mapa s vyznačeným nástupištěm, ze kterého spoj odjíždí, a polohou uživatele. */
export function PlatformMap({ platform, stopName, line, mode, night, user }: Props) {
  const color = night ? NIGHT_COLOR : MODE_COLOR[mode];
  const live = useMapPrefs().liveVehicles;
  return (
    <div>
      <VectorMap
        key={`${platform.lat},${platform.lon},${user?.lat},${user?.lon}`}
        className="h-52 rounded-xl"
        center={platform}
        zoom={17}
        bounds={user ? [user, platform] : undefined}
        maxBoundsZoom={17.5}
        padding={44}
        user={user}
        liveVehicles={live && { lines: [line] }}
        label={`Mapa nástupiště zastávky ${stopName}`}
        onReady={({ map, lib }) => {
          const pl: [number, number] = [platform.lon, platform.lat];
          map.addSource("nastupiste", { type: "geojson", data: { type: "Point", coordinates: pl } });
          map.addLayer({
            id: "nastupiste",
            type: "circle",
            source: "nastupiste",
            paint: {
              // přibližná poloha = větší kruh (cca 25 m), přesná = malý bod
              "circle-radius": platform.approximate ? ["interpolate", ["exponential", 2], ["zoom"], 15, 6, 19, 90] : 7,
              "circle-color": color,
              "circle-opacity": platform.approximate ? 0.15 : 0.9,
              "circle-stroke-color": platform.approximate ? color : "#fff",
              "circle-stroke-width": 2,
            },
          });
          if (user) {
            map.addSource("cesta", { type: "geojson", data: { type: "LineString", coordinates: [[user.lon, user.lat], pl] } });
            map.addLayer({ id: "cesta", type: "line", source: "cesta", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1E88E5", "line-width": 3.5, "line-opacity": 0.85, "line-dasharray": [1.2, 1.6] } }, map.getLayer("ja-halo") ? "ja-halo" : undefined);
            // pěší cesta po chodnících místo přímky
            fetchGeometry("walk", [user, platform]).then((geo) => {
              const src = map.getSource("cesta") as GeoJSONSource | undefined;
              if (geo && src) src.setData({ type: "LineString", coordinates: geo.map((p) => [p.lon, p.lat]) });
            });
          }
          const marker = quietMarker(new lib.Marker({ element: pillElement(`${line}${platform.code ? ` · ${platform.code}` : ""}`, color), anchor: "bottom", offset: [0, -6] }))
            .setLngLat(pl)
            .addTo(map);
          return () => marker.remove();
        }}
      />
      {platform.approximate && <p className="mt-1 text-xs text-muted">Poloha nástupiště je odhadnutá podle směru jízdy (záložní data).</p>}
    </div>
  );
}
