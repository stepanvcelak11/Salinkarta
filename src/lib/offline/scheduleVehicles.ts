/**
 * Vozy podle jízdního řádu: kde by teď měl být každý spoj, který právě jede (bez signálu
 * nebo když nejde živý stream). Poloha po skutečném tvaru trasy mezi nástupišti.
 */
import type { StreamVehicle } from "../liveVehicles";
import { serviceDays, timesFor, type NetworkIndex } from "../network/router";
import type { LatLon } from "../types";
import { shapeCell, type Shapes } from "./timetable";

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const key = (p: LatLon) => `${r5(p.lat).toFixed(5)},${r5(p.lon).toFixed(5)}`;
const M = 111_320;
const dist = (a: LatLon, b: LatLon) => Math.hypot((a.lon - b.lon) * M * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * M);

/** Stání na zastávce (min) – odjezd v jízdním řádu je čas odjezdu, příjezd je o chvilku dřív. */
const DWELL = 0.3;

function shapeFor(shapes: Shapes | null, profile: string, a: LatLon, b: LatLon): LatLon[] {
  if (shapes) {
    const hit = shapes.exact.get(`${profile}|${key(a)}|${key(b)}`);
    if (hit) return hit.map(([lat, lon]) => ({ lat, lon }));
    // souřadnice nástupišť se mezi verzemi dat můžou o metr posunout
    for (const s of shapes.grid.get(shapeCell(a)) ?? [])
      if (s.profile === profile && dist(s.a, a) < 15 && dist(s.b, b) < 15) return s.path.map(([lat, lon]) => ({ lat, lon }));
  }
  return [a, b];
}

function along(path: LatLon[], frac: number): { p: LatLon; bearing: number } {
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const d = dist(path[i - 1], path[i]);
    lens.push(d);
    total += d;
  }
  let want = Math.max(0, Math.min(1, frac)) * total;
  for (let i = 1; i < path.length; i++) {
    const L = lens[i - 1];
    if (want <= L || i === path.length - 1) {
      const t = L ? Math.min(1, want / L) : 0;
      const a = path[i - 1], b = path[i];
      const bearing = (Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI;
      return { p: { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }, bearing: (bearing + 360) % 360 };
    }
    want -= L;
  }
  return { p: path[path.length - 1], bearing: 0 };
}

// typ vozu (pro 3D model) – stabilně podle spoje, v poměru, v jakém DPMB vozy nasazuje
const TRAM_FLEET = [1920, 1935, 1950, 1780, 1790, 1720, 1810, 1105, 1860];
function fleetFor(mode: string, h: number): number {
  if (mode === "tram") return TRAM_FLEET[h % TRAM_FLEET.length];
  if (mode === "trolleybus") return h % 3 ? 3500 : 3650;
  return h % 3 === 0 ? 2100 : 7000;
}

const posCache = new WeakMap<object, LatLon[]>();

export function scheduledVehicles(idx: NetworkIndex, shapes: Shapes | null, nowMs: number): StreamVehicle[] {
  const out: StreamVehicle[] = [];
  const days = serviceDays(idx, nowMs);
  const { stops, platforms, patterns } = idx.data;
  patterns.forEach((pat, pi) => {
    const last = pat.offsets.length - 1;
    if (last < 1) return;
    const dur = pat.offsets[last];
    // body vzoru: nástupiště (pokud je přesné), jinak zastávka – stejně jako u předpočítaných tvarů
    let pts = posCache.get(pat);
    if (!pts) {
      pts = pat.stops.map((si, i) => {
        const pl = pat.platforms[i] >= 0 ? platforms[pat.platforms[i]] : null;
        return pl && !pl.approximate ? { lat: pl.lat, lon: pl.lon } : { lat: stops[si].lat, lon: stops[si].lon };
      });
      posCache.set(pat, pts);
    }
    for (const day of days) {
      const times = timesFor(pat, day);
      if (!times.length) continue;
      const nowMin = (nowMs - day.base) / 60_000;
      // jen spoje, které už vyjely a ještě nedojely
      let lo = 0, hi = times.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (times[mid] < nowMin - dur) lo = mid + 1;
        else hi = mid;
      }
      for (let k = lo; k < times.length; k++) {
        const t0 = times[k];
        if (t0 > nowMin) break;
        const e = nowMin - t0;
        if (e > dur) continue;
        let i = 0;
        while (i < last - 1 && pat.offsets[i + 1] <= e) i++;
        const seg = pat.offsets[i + 1] - pat.offsets[i];
        const frac = seg > DWELL ? (e - pat.offsets[i]) / (seg - DWELL) : 1;
        const profile = pat.mode === "tram" ? "tram" : "road";
        const { p, bearing } = along(shapeFor(shapes, profile, pts[i], pts[i + 1]), frac);
        const startMin = Math.round((day.base / 60_000 + t0) % 100_000);
        const h = (pi * 31 + startMin * 7) >>> 0;
        const u = stops[pat.stops[i]].u?.[0] ?? null;
        out.push({
          id: 2_000_000_000 + pi * 100_000 + startMin,
          fleet: fleetFor(pat.mode, h),
          scheduled: true,
          line: pat.line,
          mode: pat.mode,
          lat: p.lat,
          lon: p.lon,
          bearing,
          delayMin: 0,
          lastU: u,
          finalU: stops[pat.stops[last]].u?.[0] ?? null,
          lowFloor: h % 5 !== 0,
          inactive: false,
          updated: nowMs,
        });
      }
    }
  });
  return out;
}
