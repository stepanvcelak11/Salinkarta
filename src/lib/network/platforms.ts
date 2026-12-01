import type { Mode } from "../types";
import type { NetworkData } from "./model";

/** Nástupiště pro mapu a určení zastávky: poloha, směr jízdy a linky, které z něj jezdí. */
export interface PlatformInfo {
  stopId: string;
  name: string;
  code: string | null;
  lat: number;
  lon: number;
  /** směr jízdy od nástupiště (azimut ve stupních, 0 = sever), null = neznámý */
  bearing: number | null;
  modes: Mode[];
  lines: string[];
  approximate: boolean;
}

function bearingDeg(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const kx = Math.cos((a.lat * Math.PI) / 180);
  const dx = (b.lon - a.lon) * kx;
  const dy = b.lat - a.lat;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

const cache = new WeakMap<NetworkData, PlatformInfo[]>();

export function platformInfos(data: NetworkData): PlatformInfo[] {
  const hit = cache.get(data);
  if (hit) return hit;
  const acc = new Map<number, { stop: number; modes: Set<Mode>; lines: Set<string>; bx: number; by: number }>();
  for (const pat of data.patterns) {
    pat.stops.forEach((s, i) => {
      const pi = pat.platforms[i];
      if (pi === undefined || pi < 0) return;
      let a = acc.get(pi);
      if (!a) acc.set(pi, (a = { stop: s, modes: new Set(), lines: new Set(), bx: 0, by: 0 }));
      a.modes.add(pat.mode);
      if (!pat.night) a.lines.add(pat.line);
      // směr: k dalšímu nástupišti (u konečné od předchozího)
      const here = data.platforms[pi];
      const nextPi = pat.platforms[i + 1];
      const prevPi = pat.platforms[i - 1];
      const to = nextPi !== undefined && nextPi >= 0 ? data.platforms[nextPi] : nextPi !== undefined ? data.stops[pat.stops[i + 1]] : null;
      const from = !to && prevPi !== undefined ? (prevPi >= 0 ? data.platforms[prevPi] : data.stops[pat.stops[i - 1]]) : null;
      const deg = to ? bearingDeg(here, to) : from ? bearingDeg(from, here) : null;
      if (deg !== null) {
        a.bx += Math.sin((deg * Math.PI) / 180);
        a.by += Math.cos((deg * Math.PI) / 180);
      }
    });
  }
  const out: PlatformInfo[] = [];
  for (const [pi, a] of acc) {
    const p = data.platforms[pi];
    const st = data.stops[a.stop];
    const len = Math.hypot(a.bx, a.by);
    out.push({
      stopId: st.id,
      name: st.name,
      code: p.code,
      lat: Math.round(p.lat * 1e6) / 1e6,
      lon: Math.round(p.lon * 1e6) / 1e6,
      bearing: len > 0.3 ? Math.round(((Math.atan2(a.bx, a.by) * 180) / Math.PI + 360) % 360) : null,
      modes: [...a.modes],
      lines: [...a.lines].sort((x, y) => x.localeCompare(y, "cs", { numeric: true })),
      approximate: p.approximate,
    });
  }
  cache.set(data, out);
  return out;
}
