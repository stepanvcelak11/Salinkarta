"use client";

import type { GeoJSONSource } from "maplibre-gl";
import { fetchGeometry, profileFor, worthRouting } from "@/lib/map/geometry";
import { MODE_COLOR, NIGHT_COLOR, pillElement } from "@/lib/map/runtime";
import { PALETTES } from "@/lib/map/style";
import type { Connection, LatLon } from "@/lib/types";
import { useMapPrefs } from "./MapPrefs";
import { useRef, useState } from "react";
import { Navigation, Video, X } from "lucide-react";
import { VectorMap, type ReadyCtx } from "./VectorMap";
import { RideViewSwitch } from "./RideViewSwitch";
import type { RideView } from "@/lib/map/liveLayer";
import { quietMarker } from "@/lib/map/quietMarker";

const distM = (a: LatLon, b: LatLon) => Math.hypot((a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * 111_320);
/** azimut z a do b ve stupních (0 = sever) */
const bearingDeg = (a: LatLon, b: LatLon) => (Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI;

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("cs-CZ", { timeZone: "Europe/Prague", hour: "numeric", minute: "2-digit" });

/** Mapa celé trasy: úseky v barvách linek, pěší úseky čárkovaně, nástupiště a cíl. */
export function RouteMap({ connection, user, target, vehicleId, className = "h-64 rounded-xl" }: { connection: Connection; user: LatLon | null; target?: (LatLon & { name: string }) | null; /** vůz, který zvýraznit (jinak první známý vůz spoje) */ vehicleId?: number | null; className?: string }) {
  const legs = connection.legs.filter((l) => (l.path?.length ?? 0) >= 2);
  const firstPath = connection.legs[0].path;
  const lastPath = connection.legs[connection.legs.length - 1].path;
  const pts: LatLon[] = legs.flatMap((l) => l.path!);
  // moje poloha do výřezu jen, když jsem poblíž začátku trasy (hledání odjinud by mapu oddálilo)
  if (user && firstPath?.length && distM(user, firstPath[0]) < 2500) pts.push(user);
  if (target && lastPath?.length) pts.push(target);
  const live = useMapPrefs().liveVehicles;
  const ctxRef = useRef<ReadyCtx | null>(null);
  const [riding, setRiding] = useState(false);
  const [view, setView] = useState<RideView>("third");
  const hlId = vehicleId ?? connection.legs.find((l) => l.vehicle)?.vehicle?.id ?? null;
  /** skutečný tvar první jízdy (po kolejích/silnici) – pro směr pohledu ve 3D */
  const firstGeoRef = useRef<LatLon[] | null>(null);
  const first = connection.legs[0];
  const boardAt: LatLon | null = first.fromPlatform ?? firstPath?.[0] ?? null;
  if (!pts.length) return null;

  /**
   * Pohled ve 3D na nástupiště: podél ulice proti směru jízdy – vidíš nástupiště i vůz, který
   * přijíždí (pohled „od tebe“ často mířil přes blok domů a nástupiště schovala budova).
   */
  const platform3d = () => {
    const ctx = ctxRef.current;
    if (!ctx || !boardAt) return;
    // směr odjezdu z prvních ~40 m skutečného tvaru trasy (jinak k příští zastávce)
    const geo = firstGeoRef.current ?? firstPath ?? [];
    let ahead: LatLon | null = null;
    for (const q of geo) if (distM(boardAt, q) > 40) { ahead = q; break; }
    ahead ??= firstPath?.[1] ?? null;
    // kamera za nástupištěm ve směru jízdy, dívá se zpět – odkud vůz přijede
    const bearing = ahead ? bearingDeg(ahead, boardAt) : user && distM(user, boardAt) > 25 ? bearingDeg(user, boardAt) : undefined;
    ctx.set3d(true, { center: boardAt, bearing, zoom: 18, pitch: 58 });
  };

  return (
    <VectorMap
      key={`${connection.id}|${hlId}`}
      className={className}
      center={pts[0]}
      zoom={14}
      bounds={pts}
      maxBoundsZoom={16}
      padding={36}
      user={user}
      linesOpacity={0.3}
      liveVehicles={live && { lines: [...new Set(connection.legs.map((l) => l.line))], highlightId: hlId, minzoom: 10 }}
      label="Mapa trasy spoje"
      onReady={(ctx) => {
        const { map, lib, variant } = ctx;
        ctxRef.current = ctx;
        // „maják“ na nástupišti – sloupek, který je vidět i mezi domy ve 3D
        if (boardAt) {
          const kx = 111_320 * Math.cos((boardAt.lat * Math.PI) / 180);
          const r = 1.6;
          const dLat = r / 111_320, dLon = r / kx;
          const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]) => [boardAt.lon + a * dLon, boardAt.lat + b * dLat]);
          map.addSource("majak", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } } });
          // vysoký, ať přečnívá okolní domy
          map.addLayer({ id: "majak", type: "fill-extrusion", source: "majak", minzoom: 15, paint: { "fill-extrusion-color": first.night ? NIGHT_COLOR : MODE_COLOR[first.mode], "fill-extrusion-height": 32, "fill-extrusion-opacity": 0.85 } });
        }
        const halo = PALETTES[variant].textHalo;
        const walks: GeoJSON.Feature[] = [];
        const rides: GeoJSON.Feature[] = [];
        /** co dotrasovat po skutečné síti: [pole s prvky, index, profil, body] */
        const jobs: { list: GeoJSON.Feature[]; i: number; profile: "walk" | "tram" | "road"; pts: LatLon[] }[] = [];
        const stopsOnRoute: GeoJSON.Feature[] = [];
        const markers: InstanceType<typeof lib.Marker>[] = [];
        const pill = (p: LatLon, text: string, color: string) => markers.push(quietMarker(new lib.Marker({ element: pillElement(text, color), anchor: "bottom" })).setLngLat([p.lon, p.lat]).addTo(map));
        const line = (a: LatLon[], props: Record<string, string>): GeoJSON.Feature => ({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: a.map((p) => [p.lon, p.lat]) } });

        const walk = (pts: LatLon[]) => {
          if (worthRouting(pts[0], pts[1])) jobs.push({ list: walks, i: walks.length, profile: "walk", pts });
          walks.push(line(pts, {}));
        };
        connection.legs.forEach((leg, i) => {
          const path = leg.path ?? [];
          if (path.length < 2) return;
          const color = leg.night ? NIGHT_COLOR : MODE_COLOR[leg.mode];
          jobs.push({ list: rides, i: rides.length, profile: profileFor(leg.mode), pts: path });
          rides.push(line(path, { color, line: leg.line }));
          path.slice(1, -1).forEach((p) => stopsOnRoute.push({ type: "Feature", properties: { color, name: p.name }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } }));
          pill(leg.fromPlatform ?? path[0], `${leg.line}${leg.fromPlatform?.code ? ` · ${leg.fromPlatform.code}` : ""}  ${hhmm(leg.departure)}`, color);
          const prev = connection.legs[i - 1];
          if (prev?.path?.length) walk([prev.path[prev.path.length - 1], path[0]]);
        });
        if (user && firstPath?.length) walk([user, connection.legs[0].fromPlatform ?? firstPath[0]]);
        if (target && lastPath?.length) {
          walk([lastPath[lastPath.length - 1], target]);
          pill(target, `🏁 ${target.name}`, "#14171F");
        }

        map.addSource("pesky", { type: "geojson", data: { type: "FeatureCollection", features: walks } });
        map.addSource("jizda", { type: "geojson", data: { type: "FeatureCollection", features: rides } });
        map.addSource("pruj", { type: "geojson", data: { type: "FeatureCollection", features: stopsOnRoute } });
        map.addLayer({ id: "pesky", type: "line", source: "pesky", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": variant === "noc" ? "#9aa5b1" : "#5b6573", "line-width": 4.5, "line-dasharray": [0.01, 1.9] } }, map.getLayer("ja-halo") ? "ja-halo" : undefined);
        map.addLayer({ id: "jizda-halo", type: "line", source: "jizda", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": halo, "line-width": 9, "line-opacity": 0.9 } });
        map.addLayer({ id: "jizda", type: "line", source: "jizda", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": 5 } });
        map.addLayer({
          id: "jizda-cislo",
          type: "symbol",
          source: "jizda",
          layout: { "symbol-placement": "line", "symbol-spacing": 180, "text-field": ["get", "line"], "text-font": ["Noto Sans Medium"], "text-size": 13, "text-keep-upright": true, "text-padding": 2 },
          paint: { "text-color": "#fff", "text-halo-color": ["get", "color"], "text-halo-width": 3 },
        });
        map.addLayer({ id: "pruj", type: "circle", source: "pruj", paint: { "circle-radius": 3.5, "circle-color": "#fff", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 2 } });
        map.addLayer({
          id: "pruj-nazvy",
          type: "symbol",
          source: "pruj",
          minzoom: 14.5,
          layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Medium"], "text-size": 10.5, "text-anchor": "left", "text-offset": [0.8, 0], "text-optional": true },
          paint: { "text-color": ["get", "color"], "text-halo-color": halo, "text-halo-width": 1.5 },
        });
        // skutečný tvar trasy (koleje, silnice, chodníky) – postupně, jak přijde ze serveru
        let alive = true;
        for (const j of jobs) {
          fetchGeometry(j.profile, j.pts).then((geo) => {
            if (!alive || !geo) return;
            j.list[j.i] = line(geo, (j.list[j.i].properties ?? {}) as Record<string, string>);
            if (j.list === rides && j.i === 0) firstGeoRef.current = geo;
            const src = map.getSource(j.list === rides ? "jizda" : "pesky") as GeoJSONSource | undefined;
            src?.setData({ type: "FeatureCollection", features: j.list });
          });
        }
        return () => {
          alive = false;
          ctxRef.current = null;
          markers.forEach((m) => m.remove());
        };
      }}
    >
      <div className="absolute left-2 top-2 z-10 flex flex-wrap gap-1.5">
        {boardAt && !riding && (
          <button type="button" onClick={platform3d} className="flex items-center gap-1 rounded-full bg-card px-2.5 py-1.5 text-xs font-bold shadow-card">
            <Navigation className="h-3.5 w-3.5 text-accent" /> Nástupiště ve 3D
          </button>
        )}
        {live && hlId !== null && (
          <button
            type="button"
            onClick={() => {
              const ctx = ctxRef.current;
              if (!ctx) return;
              if (riding) {
                ctx.follow(null);
                return;
              }
              setRiding(true);
              ctx.follow(hlId, () => setRiding(false));
              ctx.rideView(view);
            }}
            className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold shadow-card ${riding ? "bg-accent text-white" : "bg-card"}`}
            aria-pressed={riding}
          >
            {riding ? <X className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5 text-accent" />} {riding ? "Přestat sledovat" : "Jet s vozem"}
          </button>
        )}
        {riding && (
          <RideViewSwitch
            className="rounded-full bg-card p-0.5 shadow-card"
            value={view}
            onChange={(v) => {
              setView(v);
              ctxRef.current?.rideView(v);
            }}
            onGyro={(on) => ctxRef.current?.rideGyro(on)}
          />
        )}
      </div>
    </VectorMap>
  );
}
