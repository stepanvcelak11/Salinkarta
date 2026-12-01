"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { LatLon, Mode, Platform } from "@/lib/types";

const COLOR: Record<Mode, string> = { tram: "#D8232A", trolleybus: "#00913F", bus: "#0A6CB7" };

interface Props {
  platform: Platform;
  stopName: string;
  line: string;
  mode: Mode;
  night: boolean;
  user: LatLon | null;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Malá mapa s vyznačeným nástupištěm, ze kterého spoj odjíždí, a polohou uživatele. */
export function PlatformMap({ platform, stopName, line, mode, night, user }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | null = null;
    import("leaflet")
      .then((L) => {
        if (disposed || !ref.current) return;
        const map = L.map(ref.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map);
        L.control.zoom({ position: "bottomright" }).addTo(map);

        const color = night ? "#24305E" : COLOR[mode];
        const label = `${escapeHtml(line)}${platform.code ? ` · ${escapeHtml(platform.code)}` : ""}`;
        const platformIcon = L.divIcon({
          className: "",
          html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center">
            <div style="background:${color};color:#fff;font:800 13px/1 system-ui;padding:6px 8px;border-radius:9px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,.35)">${label}</div>
            <div style="width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-top:8px solid ${color}"></div></div>`,
          iconSize: [0, 0],
        });
        const pl: [number, number] = [platform.lat, platform.lon];
        L.marker(pl, { icon: platformIcon, keyboard: false, title: `Nástupiště ${stopName}` }).addTo(map);
        L.circle(pl, { radius: platform.approximate ? 25 : 6, color, weight: 2, fillOpacity: 0.15 }).addTo(map);

        if (user) {
          const u: [number, number] = [user.lat, user.lon];
          L.circleMarker(u, { radius: 8, color: "#fff", weight: 3, fillColor: "#1E88E5", fillOpacity: 1 }).addTo(map);
          L.polyline([u, pl], { color: "#1E88E5", weight: 3, dashArray: "6 8", opacity: 0.8 }).addTo(map);
          map.fitBounds(L.latLngBounds([u, pl]), { padding: [36, 36], maxZoom: 18 });
        } else {
          map.setView(pl, 18);
        }
        cleanup = () => map.remove();
      })
      .catch(() => setFailed(true));
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [platform.lat, platform.lon, platform.code, platform.approximate, stopName, line, mode, night, user?.lat, user?.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <p className="rounded-xl bg-card-2 p-3 text-sm text-muted">Mapu se nepodařilo načíst.</p>;
  return (
    <div>
      <div ref={ref} className="platform-map h-52 w-full overflow-hidden rounded-xl bg-card-2" role="img" aria-label={`Mapa nástupiště zastávky ${stopName}`} />
      {platform.approximate && <p className="mt-1 text-xs text-muted">Poloha nástupiště je odhadnutá podle směru jízdy (záložní data).</p>}
    </div>
  );
}
