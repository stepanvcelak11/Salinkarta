"use client";

import { MODE_COLOR, NIGHT_COLOR, pillElement } from "@/lib/map/runtime";
import { PALETTES } from "@/lib/map/style";
import type { Connection, LatLon } from "@/lib/types";
import { VectorMap } from "./VectorMap";

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("cs-CZ", { timeZone: "Europe/Prague", hour: "numeric", minute: "2-digit" });

/** Mapa celé trasy: úseky v barvách linek, pěší úseky čárkovaně, nástupiště a cíl. */
export function RouteMap({ connection, user, target }: { connection: Connection; user: LatLon | null; target?: (LatLon & { name: string }) | null }) {
  const legs = connection.legs.filter((l) => (l.path?.length ?? 0) >= 2);
  const firstPath = connection.legs[0].path;
  const lastPath = connection.legs[connection.legs.length - 1].path;
  const pts: LatLon[] = legs.flatMap((l) => l.path!);
  if (user && firstPath?.length) pts.push(user);
  if (target && lastPath?.length) pts.push(target);
  if (!pts.length) return null;

  return (
    <VectorMap
      key={connection.id}
      className="h-64 rounded-xl"
      center={pts[0]}
      zoom={14}
      bounds={pts}
      maxBoundsZoom={16}
      padding={36}
      user={user}
      label="Mapa trasy spoje"
      onReady={({ map, lib, variant }) => {
        const halo = PALETTES[variant].textHalo;
        const walks: GeoJSON.Feature[] = [];
        const rides: GeoJSON.Feature[] = [];
        const stopsOnRoute: GeoJSON.Feature[] = [];
        const markers: InstanceType<typeof lib.Marker>[] = [];
        const pill = (p: LatLon, text: string, color: string) => markers.push(new lib.Marker({ element: pillElement(text, color), anchor: "bottom" }).setLngLat([p.lon, p.lat]).addTo(map));
        const line = (a: LatLon[], props: Record<string, string>): GeoJSON.Feature => ({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: a.map((p) => [p.lon, p.lat]) } });

        connection.legs.forEach((leg, i) => {
          const path = leg.path ?? [];
          if (path.length < 2) return;
          const color = leg.night ? NIGHT_COLOR : MODE_COLOR[leg.mode];
          rides.push(line(path, { color }));
          path.slice(1, -1).forEach((p) => stopsOnRoute.push({ type: "Feature", properties: { color, name: p.name }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } }));
          pill(leg.fromPlatform ?? path[0], `${leg.line}${leg.fromPlatform?.code ? ` · ${leg.fromPlatform.code}` : ""}  ${hhmm(leg.departure)}`, color);
          const prev = connection.legs[i - 1];
          if (prev?.path?.length) walks.push(line([prev.path[prev.path.length - 1], path[0]], {}));
        });
        if (user && firstPath?.length) walks.push(line([user, connection.legs[0].fromPlatform ?? firstPath[0]], {}));
        if (target && lastPath?.length) {
          walks.push(line([lastPath[lastPath.length - 1], target], {}));
          pill(target, `🏁 ${target.name}`, "#14171F");
        }

        map.addSource("pesky", { type: "geojson", data: { type: "FeatureCollection", features: walks } });
        map.addSource("jizda", { type: "geojson", data: { type: "FeatureCollection", features: rides } });
        map.addSource("pruj", { type: "geojson", data: { type: "FeatureCollection", features: stopsOnRoute } });
        map.addLayer({ id: "pesky", type: "line", source: "pesky", layout: { "line-cap": "round" }, paint: { "line-color": "#6b7280", "line-width": 3, "line-dasharray": [1, 2] } }, map.getLayer("ja-halo") ? "ja-halo" : undefined);
        map.addLayer({ id: "jizda-halo", type: "line", source: "jizda", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": halo, "line-width": 9, "line-opacity": 0.9 } });
        map.addLayer({ id: "jizda", type: "line", source: "jizda", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": 5 } });
        map.addLayer({ id: "pruj", type: "circle", source: "pruj", paint: { "circle-radius": 3.5, "circle-color": "#fff", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 2 } });
        map.addLayer({
          id: "pruj-nazvy",
          type: "symbol",
          source: "pruj",
          minzoom: 14.5,
          layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Medium"], "text-size": 10.5, "text-anchor": "left", "text-offset": [0.8, 0], "text-optional": true },
          paint: { "text-color": ["get", "color"], "text-halo-color": halo, "text-halo-width": 1.5 },
        });
        return () => markers.forEach((m) => m.remove());
      }}
    />
  );
}
