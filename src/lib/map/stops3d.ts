/**
 * 3D model zastávek: nástupní ostrůvek, označník s cedulí v barvě dopravy a – kde podle
 * OpenStreetMap opravdu stojí – prosklená budka (sloupky, zadní a boční sklo, střecha).
 * Rozměry v metrech; vše natočené podle směru jízdy, budka stojí na straně dál od vozovky.
 */
import type { PlatformInfo } from "../network/platforms";
import type { Mode } from "../types";
import { primaryMode } from "./runtime";

const M = 111_320;

type Part = "deska" | "sklo" | "konstrukce" | "strecha" | "cedule";

interface Box {
  part: Part;
  /** podél směru jízdy: od–do */
  a: [number, number];
  /** napříč (kladně = dál od vozovky): od–do */
  c: [number, number];
  base: number;
  height: number;
  color?: string;
}

const MODE_ROOF: Record<Mode, string> = { tram: "#c81f26", trolleybus: "#00843a", bus: "#0a63a8" };

/** Natočení nástupiště podle skutečné silnice/koleje: směr a strana, kde je vozovka. */
export interface Orientation {
  bearing: number;
  /** +1 = zastávka (budka) je vpravo od vozovky ve směru jízdy, −1 = vlevo */
  side: 1 | -1;
}

type Line = { coords: GeoJSON.Position[]; rail: boolean };

/**
 * Najde nejbližší úsek silnice (u šalin koleje) do 25 m od nástupiště a vrátí jeho směr
 * otočený souhlasně se směrem jízdy z jízdního řádu + stranu, na které stojí zastávka.
 */
export function orientFromLines(p: PlatformInfo, lines: Line[]): Orientation | null {
  const kx = M * Math.cos((p.lat * Math.PI) / 180);
  const toXY = (c: GeoJSON.Position) => [(c[0] - p.lon) * kx, (c[1] - p.lat) * M];
  const wantRail = primaryMode(p.modes) === "tram";
  let best: { d: number; dx: number; dy: number; cx: number; cy: number } | null = null;
  for (const ln of lines) {
    if (ln.rail !== wantRail) continue;
    for (let i = 1; i < ln.coords.length; i++) {
      const [ax, ay] = toXY(ln.coords[i - 1]);
      const [bx, by] = toXY(ln.coords[i]);
      const dx = bx - ax, dy = by - ay;
      const l2 = dx * dx + dy * dy;
      if (l2 < 0.25) continue;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
      const cx = ax + t * dx, cy = ay + t * dy;
      const d = Math.hypot(cx, cy);
      if (d <= 25 && (!best || d < best.d)) best = { d, dx, dy, cx, cy };
    }
  }
  if (!best) return null;
  let deg = ((Math.atan2(best.dx, best.dy) * 180) / Math.PI + 360) % 360;
  if (p.bearing !== null && Math.cos(((deg - p.bearing) * Math.PI) / 180) < 0) deg = (deg + 180) % 360;
  const rad = (deg * Math.PI) / 180;
  // nástupiště vůči ose vozovky: vektor od osy k bodu (= −c) promítnutý na pravou normálu
  const rightX = Math.cos(rad), rightY = -Math.sin(rad);
  const dot = -best.cx * rightX + -best.cy * rightY;
  return { bearing: deg, side: dot < -0.5 ? -1 : 1 };
}

function polygon(lat: number, lon: number, bearing: number, b: Box): GeoJSON.Position[] {
  const rad = (bearing * Math.PI) / 180;
  const f = [Math.sin(rad), Math.cos(rad)]; // [východ, sever]
  const r = [Math.cos(rad), -Math.sin(rad)];
  const kx = M * Math.cos((lat * Math.PI) / 180);
  const pt = (a: number, c: number): GeoJSON.Position => {
    const e = f[0] * a + r[0] * c;
    const n = f[1] * a + r[1] * c;
    return [lon + e / kx, lat + n / M];
  };
  const [a0, a1] = b.a;
  const [c0, c1] = b.c;
  return [pt(a0, c0), pt(a1, c0), pt(a1, c1), pt(a0, c1), pt(a0, c0)];
}

function distM(a: { lat: number; lon: number }, lat: number, lon: number) {
  return Math.hypot((lon - a.lon) * M * Math.cos((a.lat * Math.PI) / 180), (lat - a.lat) * M);
}

/** Má nástupiště budku? true/false podle OSM, null = nevíme. */
export function shelterFor(p: PlatformInfo, osm: [number, number, 0 | 1][]): boolean | null {
  let best: { d: number; v: 0 | 1 } | null = null;
  for (const [lat, lon, v] of osm) {
    if (Math.abs(lat - p.lat) > 0.0004 || Math.abs(lon - p.lon) > 0.0006) continue;
    const d = distM(p, lat, lon);
    if (d <= 22 && (!best || d < best.d)) best = { d, v };
  }
  return best ? best.v === 1 : null;
}

export const platformKey = (p: PlatformInfo) => `${p.lat},${p.lon}`;

export function buildStops3d(platforms: PlatformInfo[], osm: [number, number, 0 | 1][], orient: Map<string, Orientation> = new Map()) {
  const boxes: GeoJSON.Feature[] = [];
  const labels: GeoJSON.Feature[] = [];
  for (const p of platforms) {
    const mode = primaryMode(p.modes);
    const o = orient.get(platformKey(p));
    const bearing = o?.bearing ?? p.bearing ?? 0;
    const side = o?.side ?? 1;
    const shelter = shelterFor(p, osm);
    const half = mode === "tram" ? 7 : 5.5;
    const parts: Box[] = [
      // nástupní ostrůvek / chodník u zastávky
      { part: "deska", a: [-half, half], c: [0, 3], base: 0, height: 0.25 },
      // označník: sloup + cedule v barvě druhu dopravy
      { part: "konstrukce", a: [half - 1.2, half - 1.08], c: [0.35, 0.47], base: 0.18, height: 3.0 },
      { part: "cedule", a: [half - 1.45, half - 0.85], c: [0.3, 0.36], base: 2.25, height: 2.95, color: MODE_ROOF[mode] },
    ];
    if (shelter) {
      const A = 2.2; // polovina délky budky
      const C0 = 1.3, C1 = 2.85; // hloubka budky (od vozovky)
      for (const a of [-A, A - 0.1]) for (const c of [C0, C1 - 0.1]) parts.push({ part: "konstrukce", a: [a, a + 0.1], c: [c, c + 0.1], base: 0.18, height: 2.4 });
      parts.push(
        { part: "sklo", a: [-A, A], c: [C1 - 0.06, C1], base: 0.3, height: 2.3 },
        { part: "sklo", a: [-A, -A + 0.06], c: [C0 + 0.4, C1], base: 0.3, height: 2.3 },
        { part: "sklo", a: [A - 0.06, A], c: [C0 + 0.4, C1], base: 0.3, height: 2.3 },
        // lavička
        { part: "konstrukce", a: [-1.4, 1.4], c: [C1 - 0.55, C1 - 0.1], base: 0.6, height: 0.68 },
        { part: "strecha", a: [-A - 0.2, A + 0.2], c: [C0 - 0.25, C1 + 0.1], base: 2.4, height: 2.55, color: MODE_ROOF[mode] },
      );
    }
    for (const b of parts) {
      boxes.push({
        type: "Feature",
        properties: { part: b.part, base: b.base, height: b.height, color: b.color ?? "" },
        geometry: { type: "Polygon", coordinates: [polygon(p.lat, p.lon, bearing, side === 1 ? b : { ...b, c: [-b.c[1], -b.c[0]] })] },
      });
    }
    labels.push({
      type: "Feature",
      properties: { name: p.code ? `${p.name} · ${p.code}` : p.name, lines: p.lines.slice(0, 8).join(" · "), mode, shelter: shelter === null ? "?" : shelter ? "1" : "0" },
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
    });
  }
  return { boxes: { type: "FeatureCollection", features: boxes } as GeoJSON.FeatureCollection, labels: { type: "FeatureCollection", features: labels } as GeoJSON.FeatureCollection };
}
