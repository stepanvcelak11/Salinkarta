"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Connection, LatLon, Mode } from "@/lib/types";

const COLOR: Record<Mode, string> = { tram: "#D8232A", trolleybus: "#00913F", bus: "#0A6CB7" };

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Mapa celé trasy: úseky v barvách linek, pěší úseky čárkovaně, nástupiště a cíl. */
export function RouteMap({ connection, user, target }: { connection: Connection; user: LatLon | null; target?: (LatLon & { name: string }) | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | null = null;
    import("leaflet")
      .then((L) => {
        if (disposed || !ref.current) return;
        const map = L.map(ref.current, { zoomControl: false, scrollWheelZoom: false });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
        L.control.zoom({ position: "bottomright" }).addTo(map);
        const pts: [number, number][] = [];
        const walk = (a: LatLon, b: LatLon) => L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: "#6b7280", weight: 3, dashArray: "4 7", opacity: 0.9 }).addTo(map);
        const pill = (p: LatLon, html: string, color: string) =>
          L.marker([p.lat, p.lon], {
            icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<div style="transform:translate(-50%,-115%);background:${color};color:#fff;font:800 12px/1 system-ui;padding:5px 7px;border-radius:8px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,.35)">${html}</div>` }),
            keyboard: false,
          }).addTo(map);

        connection.legs.forEach((leg, i) => {
          const path = leg.path ?? [];
          if (path.length < 2) return;
          const color = leg.night ? "#24305E" : COLOR[leg.mode];
          const line = path.map((p) => [p.lat, p.lon] as [number, number]);
          pts.push(...line);
          L.polyline(line, { color: "#fff", weight: 8, opacity: 0.85 }).addTo(map);
          L.polyline(line, { color, weight: 5 }).addTo(map);
          path.slice(1, -1).forEach((p) => L.circleMarker([p.lat, p.lon], { radius: 3, color, weight: 2, fillColor: "#fff", fillOpacity: 1 }).addTo(map));
          const board = leg.fromPlatform ?? path[0];
          pill(board, `${esc(leg.line)}${leg.fromPlatform?.code ? ` · ${esc(leg.fromPlatform.code)}` : ""} ${new Date(leg.departure).toLocaleTimeString("cs-CZ", { timeZone: "Europe/Prague", hour: "numeric", minute: "2-digit" })}`, color);
          const prev = connection.legs[i - 1];
          if (prev?.path?.length) walk(prev.path[prev.path.length - 1], path[0]);
        });

        const firstPath = connection.legs[0].path;
        if (user && firstPath?.length) {
          L.circleMarker([user.lat, user.lon], { radius: 7, color: "#fff", weight: 3, fillColor: "#1E88E5", fillOpacity: 1 }).addTo(map);
          walk(user, connection.legs[0].fromPlatform ?? firstPath[0]);
          pts.push([user.lat, user.lon]);
        }
        const last = connection.legs[connection.legs.length - 1].path;
        if (target && last?.length) {
          walk(last[last.length - 1], target);
          pill(target, `🏁 ${esc(target.name)}`, "#14171F");
          pts.push([target.lat, target.lon]);
        }
        if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 17 });
        cleanup = () => map.remove();
      })
      .catch(() => setFailed(true));
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [connection, user, target]);

  if (failed) return <p className="rounded-xl bg-card-2 p-3 text-sm text-muted">Mapu se nepodařilo načíst.</p>;
  return <div ref={ref} className="platform-map h-64 w-full overflow-hidden rounded-xl bg-card-2" role="img" aria-label="Mapa trasy spoje" />;
}
