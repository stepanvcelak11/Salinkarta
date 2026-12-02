"use client";

/**
 * Plynulý pohyb vozů mezi hlášeními polohy (stream hlásí polohu jen jednou za ~10–20 s).
 * Každý vůz „jede“ po své trase (koleje/silnice z /api/tracks) rychlostí podle jízdního řádu,
 * na zastávkách chvíli stojí a s každým novým hlášením se jen plynule dorovná ke skutečnosti.
 */
import type { StreamVehicle } from "../liveVehicles";

interface Track {
  pts: [number, number][];
  stops: { d: number; t: number; name: string }[];
}
interface PreparedTrack {
  /** body v metrech (lokální rovina) */
  xy: [number, number][];
  cum: number[];
  stops: { d: number; t: number }[];
  lat0: number;
  lon0: number;
  kx: number;
}

const M = 111_320;
/** jak dlouho vůz stojí na zastávce (s) */
const DWELL = 18;
/** odhad stáří hlášené polohy (s) – poloha z vozu chvíli putuje přes dispečink */
const LATENCY = 6;
/** nejdéle dopředu bez nového hlášení (s) */
const MAX_AHEAD = 45;

const trackKey = (v: StreamVehicle) => (v.lastU !== null && v.finalU !== null ? `${v.line}:${v.lastU}:${v.finalU}` : null);

// ---- trasy (sdílená cache, dávkové stahování) ----------------------------------------------
const tracks = new Map<string, PreparedTrack | null>();
const pending = new Set<string>();
let queue = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function prepare(t: Track): PreparedTrack | null {
  if (t.pts.length < 2) return null;
  const [lat0, lon0] = t.pts[0];
  const kx = M * Math.cos((lat0 * Math.PI) / 180);
  const xy = t.pts.map(([la, lo]) => [(lo - lon0) * kx, (la - lat0) * M] as [number, number]);
  const cum = [0];
  for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  return { xy, cum, stops: t.stops.map((s) => ({ d: s.d, t: s.t })), lat0, lon0, kx };
}

function request(key: string) {
  if (tracks.has(key) || pending.has(key)) return;
  queue.add(key);
  if (!flushTimer) flushTimer = setTimeout(flush, 150);
}

async function flush() {
  flushTimer = null;
  const keys = [...queue].sort();
  queue = new Set();
  for (let i = 0; i < keys.length; i += 60) {
    const chunk = keys.slice(i, i + 60);
    chunk.forEach((k) => pending.add(k));
    try {
      const r = await fetch(`/api/tracks?k=${encodeURIComponent(chunk.join(","))}`);
      const body = (await r.json()) as { tracks: Record<string, Track | null> };
      for (const k of chunk) tracks.set(k, body.tracks[k] ? prepare(body.tracks[k]!) : null);
    } catch {
      // zkusí se znovu při dalším hlášení
    } finally {
      chunk.forEach((k) => pending.delete(k));
    }
  }
}

// ---- geometrie trasy ---------------------------------------------------------------------
function project(t: PreparedTrack, lat: number, lon: number): { s: number; off: number } {
  const x = (lon - t.lon0) * t.kx, y = (lat - t.lat0) * M;
  let best = { s: 0, off: Infinity };
  for (let i = 1; i < t.xy.length; i++) {
    const [ax, ay] = t.xy[i - 1], [bx, by] = t.xy[i];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const off = Math.hypot(ax + u * dx - x, ay + u * dy - y);
    if (off < best.off) best = { s: t.cum[i - 1] + u * Math.sqrt(l2), off };
  }
  return best;
}

function pointAt(t: PreparedTrack, s: number): { lat: number; lon: number; bearing: number } {
  const n = t.cum.length;
  s = Math.max(0, Math.min(t.cum[n - 1], s));
  let i = 1;
  while (i < n - 1 && t.cum[i] < s) i++;
  const [ax, ay] = t.xy[i - 1], [bx, by] = t.xy[i];
  const seg = t.cum[i] - t.cum[i - 1] || 1;
  const u = (s - t.cum[i - 1]) / seg;
  const x = ax + u * (bx - ax), y = ay + u * (by - ay);
  return { lat: t.lat0 + y / M, lon: t.lon0 + x / t.kx, bearing: (Math.atan2(bx - ax, by - ay) * 180) / Math.PI };
}

/** plánovaná rychlost na úseku, kde je vůz (m/s) */
function schedSpeed(t: PreparedTrack, s: number, DWELL: number): number {
  for (let k = 1; k < t.stops.length; k++) {
    if (s <= t.stops[k].d) {
      const len = t.stops[k].d - t.stops[k - 1].d;
      const sec = Math.max(25, (t.stops[k].t - t.stops[k - 1].t) * 60 - DWELL);
      return Math.max(3, Math.min(17, len / sec));
    }
  }
  return 6;
}

/**
 * Kam vůz dojel za `dt` sekund od hlášení v bodě s: jede plánovou rychlostí (příp. upravenou
 * podle skutečně ujeté dráhy), na každé zastávce postojí.
 */
function advance(t: PreparedTrack, s: number, dt: number, factor: number, dwellLeft: number, DWELL: number): number {
  let time = dt - dwellLeft;
  if (time <= 0) return s;
  const end = t.cum[t.cum.length - 1];
  for (let guard = 0; guard < 12 && time > 0 && s < end; guard++) {
    const next = t.stops.find((st) => st.d > s + 3);
    const v = schedSpeed(t, s, DWELL) * factor;
    const target = next ? next.d : end;
    const need = (target - s) / v;
    if (need >= time) return s + v * time;
    s = target;
    time -= need + DWELL;
  }
  return Math.min(s, end);
}

// ---- stav vozů ---------------------------------------------------------------------------
interface Motion {
  v: StreamVehicle;
  key: string | null;
  /** zobrazená poloha */
  lat: number;
  lon: number;
  bearing: number;
  /** poloha na trase (m) – zobrazená a poslední hlášená */
  s: number | null;
  obsS: number | null;
  obsAt: number;
  /** od kdy vůz stojí na místě (ms) */
  stillSince: number | null;
  /** poměr skutečné / plánované rychlosti */
  factor: number;
  lastLat: number;
  lastLon: number;
}

export class MotionModel {
  private m = new Map<number, Motion>();
  constructor(
    private dwell = DWELL,
    private latency = LATENCY,
  ) {}

  /** nové hlášení poloh */
  update(list: Iterable<StreamVehicle>) {
    const now = Date.now();
    const seen = new Set<number>();
    for (const v of list) {
      seen.add(v.id);
      const key = trackKey(v);
      if (key) request(key);
      let st = this.m.get(v.id);
      if (!st) {
        st = { v, key, lat: v.lat, lon: v.lon, bearing: v.bearing, s: null, obsS: null, obsAt: now, stillSince: null, factor: 1, lastLat: v.lat, lastLon: v.lon };
        this.m.set(v.id, st);
      }
      const moved = st.lastLat !== v.lat || st.lastLon !== v.lon;
      const t = key ? tracks.get(key) : null;
      if (key !== st.key) {
        // nový úsek trasy (vůz projel zastávku) – zobrazenou polohu přepočti na novou trasu
        st.key = key;
        st.s = t ? project(t, st.lat, st.lon).s : null;
        st.obsS = null;
      }
      // hlášení bez změny polohy je většinou jen zopakovaná stará poloha (vůz ji posílá
      // jednou za ~20 s) – čas pozorování posouváme jen při skutečném posunu
      if (moved || st.obsS === null) {
        if (t) {
          const p = project(t, v.lat, v.lon);
          if (p.off < 60) {
            const age = (now - st.obsAt) / 1000;
            // skutečná rychlost proti plánu (když vůz mezi hlášeními jel)
            if (st.obsS !== null && moved && age > 4 && p.s > st.obsS) {
              const planned = advance(t, st.obsS, age, 1, 0, this.dwell) - st.obsS;
              if (planned > 5) st.factor = Math.max(0.5, Math.min(1.6, 0.6 * st.factor + 0.4 * ((p.s - st.obsS) / planned)));
            }
            st.obsS = p.s;
            if (st.s === null) st.s = p.s;
          } else st.obsS = null;
        }
        st.obsAt = now - this.latency * 1000;
      }
      st.stillSince = moved ? null : (st.stillSince ?? now);
      st.lastLat = v.lat;
      st.lastLon = v.lon;
      st.v = v;
    }
    for (const id of this.m.keys()) if (!seen.has(id)) this.m.delete(id);
  }

  /** posun animace; vrací body k vykreslení */
  step(dtSec: number): { id: number; v: StreamVehicle; lat: number; lon: number; bearing: number }[] {
    const now = Date.now();
    const out: { id: number; v: StreamVehicle; lat: number; lon: number; bearing: number }[] = [];
    const k = Math.min(1, dtSec / 0.9);
    for (const [id, st] of this.m) {
      const t = st.key ? tracks.get(st.key) : null;
      if (t && st.obsS !== null && st.s !== null) {
        const age = Math.min(MAX_AHEAD, (now - st.obsAt) / 1000);
        // poloha se nezměnila déle než půl minuty → vůz opravdu stojí (konečná, kolona)
        const still = st.stillSince ? (now - st.stillSince) / 1000 : 0;
        const target = still > 30 ? st.obsS : advance(t, st.obsS, age, st.factor, 0, this.dwell);
        const diff = target - st.s;
        // dopředu plynule; dozadu jen při velké chybě (jinak vůz počká, až ho realita dožene)
        if (diff > 0) st.s += Math.min(diff, Math.max(diff * k, 0));
        else if (diff < -120) st.s += diff * k * 0.5;
        const p = pointAt(t, st.s);
        st.lat = p.lat;
        st.lon = p.lon;
        st.bearing = p.bearing;
      } else {
        // trasu neznáme: jen plynulý přesun k hlášené poloze
        st.lat += (st.v.lat - st.lat) * k;
        st.lon += (st.v.lon - st.lon) * k;
        st.bearing = st.v.bearing;
      }
      out.push({ id, v: st.v, lat: st.lat, lon: st.lon, bearing: st.bearing });
    }
    return out;
  }
}
