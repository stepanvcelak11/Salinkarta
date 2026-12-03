"use client";

/**
 * Plynulý pohyb vozů mezi hlášeními polohy (stream hlásí polohu jen jednou za ~10–20 s).
 *
 * Každý vůz „jede“ po své trase (koleje/silnice z /api/tracks). Kolik času stráví na kterém
 * kousku úseku mezi zastávkami, říká „tempo“ úseku:
 *   • naučené z dlouhé nahrávky skutečných jízd (public/map/pohyb.json) – obsahuje stání
 *     v zastávkách, čekání na semaforech i pomalé oblouky,
 *   • jinak odvozené z jízdního řádu (rovnoměrná jízda + stání v zastávce).
 * Za jízdy se tempo přizpůsobuje: jak rychle jede tenhle vůz proti očekávání, jak rychle
 * před chvílí projely stejný úsek jiné vozy (kolona, výluka semaforu) a hlášené kolony.
 * Každé nové hlášení polohu jen plynule dorovná.
 */
import type { StreamVehicle } from "../liveVehicles";

export interface Track {
  pts: [number, number][];
  /** u = číslo zastávky KORDIS (pro dopředné stažení další trasy) */
  stops: { d: number; t: number; name: string; id?: string; u?: number }[];
  /** plánované průjezdy první zastávkou (epoch ms) */
  at0?: number[];
}

/** počet dílků úseku mezi zastávkami v naučeném tempu */
export const BINS = 8;

export interface MotionOptions {
  /** stání v zastávce (s), když tempo není naučené */
  dwell: number;
  /** o kolik je hlášená poloha stará (s) – ukazuje se o tolik dopředu */
  latency: number;
  /** nejdéle dopředu bez nového hlášení (s) */
  maxAhead: number;
  /** používat naučené tempo úseků */
  useProfiles: boolean;
  /** učit se za jízdy z ostatních vozů na stejném úseku */
  segmentLearning: boolean;
  /** jízdní řád konkrétního spoje: vůz jedoucí napřed na zastávce počká na plánovaný odjezd */
  useSchedule: boolean;
  /** jak silně se rychlost přizpůsobí, aby vůz dorazil na další zastávku podle řádu + zpoždění (0–1) */
  schedulePull: number;
}

export const DEFAULT_MOTION: MotionOptions = { dwell: 18, latency: 6, maxAhead: 30, useProfiles: true, segmentLearning: true, useSchedule: true, schedulePull: 0 };

/** naučené tempo: segKey → sekundy strávené v každém z BINS dílků úseku */
export type Profiles = Record<string, number[]>;

export interface PreparedTrack {
  at0: number[];
  xy: [number, number][];
  cum: number[];
  stops: { d: number; t: number; id: string; u?: number }[];
  lat0: number;
  lon0: number;
  kx: number;
}

const M = 111_320;

export const segKeyOf = (a: string, b: string) => `${a}>${b}`;
const trackKey = (v: StreamVehicle) => (v.lastU !== null && v.finalU !== null ? `${v.line}:${v.lastU}:${v.finalU}` : null);

// ---- trasy (sdílená cache, dávkové stahování) ----------------------------------------------
type TrackSource = (keys: string[]) => Promise<Record<string, Track | null>>;
let source: TrackSource = async (keys) => {
  const r = await fetch(`/api/tracks?k=${encodeURIComponent(keys.join(","))}`);
  return ((await r.json()) as { tracks: Record<string, Track | null> }).tracks;
};
/** pro testy/přehrávání: odkud brát trasy */
export function setTrackSource(fn: TrackSource) {
  source = fn;
}

const tracks = new Map<string, PreparedTrack | null>();
const pending = new Set<string>();
let queue = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

export function prepare(t: Track): PreparedTrack | null {
  if (t.pts.length < 2) return null;
  const [lat0, lon0] = t.pts[0];
  const kx = M * Math.cos((lat0 * Math.PI) / 180);
  const xy = t.pts.map(([la, lo]) => [(lo - lon0) * kx, (la - lat0) * M] as [number, number]);
  const cum = [0];
  for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  return { at0: t.at0 ?? [], xy, cum, stops: t.stops.map((s) => ({ d: s.d, t: s.t, id: s.id ?? s.name, u: s.u })), lat0, lon0, kx };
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
      const got = await source(chunk);
      for (const k of chunk) tracks.set(k, got[k] ? prepare(got[k]!) : null);
    } catch {
      // zkusí se znovu při dalším hlášení
    } finally {
      chunk.forEach((k) => pending.delete(k));
    }
  }
}

/** pro přehrávání: počkej, až se stáhnou všechny požadované trasy */
export async function flushTracks() {
  if (flushTimer) clearTimeout(flushTimer);
  await flush();
}
export const trackFor = (key: string) => tracks.get(key) ?? null;

// ---- geometrie trasy ---------------------------------------------------------------------
export function project(t: PreparedTrack, lat: number, lon: number): { s: number; off: number } {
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

export function pointAt(t: PreparedTrack, s: number): { lat: number; lon: number; bearing: number } {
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

// ---- tempo úseků -------------------------------------------------------------------------
/** tempo úseku k → k+1: sekundy v každém dílku (naučené, jinak z jízdního řádu) */
function paceOf(t: PreparedTrack, k: number, o: MotionOptions, profiles: Profiles | null): number[] {
  const a = t.stops[k], b = t.stops[k + 1];
  const learned = o.useProfiles && profiles ? profiles[segKeyOf(a.id, b.id)] : undefined;
  if (learned && learned.length === BINS) return learned;
  const len = Math.max(1, b.d - a.d);
  const sec = Math.max(25, (b.t - a.t) * 60 - o.dwell);
  const v = Math.max(3, Math.min(17, len / sec));
  const p = new Array<number>(BINS).fill(len / BINS / v);
  p[BINS - 1] += o.dwell; // stání na konci úseku = v zastávce
  return p;
}

/** Kde bude vůz za dt sekund od bodu s (tempo úseků, násobič rychlosti, zpomalení v kolonách). */
function advance(t: PreparedTrack, s: number, dt: number, speed: (k: number, d: number) => number, o: MotionOptions, profiles: Profiles | null, sched?: { clock: number; depAt: (k: number) => number | null }): number {
  let time = dt;
  const end = t.cum[t.cum.length - 1];
  let k = 0;
  while (k < t.stops.length - 2 && t.stops[k + 1].d <= s) k++;
  for (let guard = 0; guard < 60 && time > 0 && s < end; guard++) {
    const a = t.stops[k], b = t.stops[k + 1];
    if (!b) break;
    const len = Math.max(1, b.d - a.d);
    const pace = paceOf(t, k, o, profiles);
    const bin = Math.min(BINS - 1, Math.max(0, Math.floor(((s - a.d) / len) * BINS)));
    const binEnd = a.d + ((bin + 1) * len) / BINS;
    const remain = Math.max(0, binEnd - s);
    const secPerM = pace[bin] / (len / BINS) / speed(k, s);
    const need = remain * secPerM;
    if (need >= time) return s + time / secPerM;
    time -= need;
    s = binEnd + 0.01;
    if (bin === BINS - 1) {
      k++;
      // na zastávce: dřív než podle jízdního řádu (+ hlášené zpoždění) vůz neodjede
      const dep = sched?.depAt(k);
      if (dep !== null && dep !== undefined) {
        const clock = sched!.clock + (dt - time) * 1000;
        const wait = (dep - clock) / 1000;
        if (wait > 0) {
          if (wait >= time) return s;
          time -= wait;
        }
      }
    }
  }
  return Math.min(s, end);
}

/** čas (s) podle tempa úseků z bodu s do bodu d */
function timeTo(t: PreparedTrack, s: number, d: number, o: MotionOptions, profiles: Profiles | null): number {
  let lo = 0, hi = 600;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (advance(t, s, mid, () => 1, o, profiles) >= d - 1) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Který spoj vůz jede: plánovaný čas v místě, kde vůz je (+ hlášené zpoždění), má odpovídat
 * času hlášení. Mezi zastávkami se plánovaný čas interpoluje podle vzdálenosti.
 */
function pickTrip(t: PreparedTrack, s: number, at: number, delayMin: number): number | null {
  if (!t.at0.length) return null;
  let k = 0;
  while (k < t.stops.length - 2 && t.stops[k + 1].d <= s) k++;
  const a = t.stops[k], b = t.stops[k + 1] ?? a;
  const u = b.d > a.d ? Math.max(0, Math.min(1, (s - a.d) / (b.d - a.d))) : 0;
  const rel = (a.t + u * (b.t - a.t)) * 60_000 + delayMin * 60_000;
  let best: number | null = null, bd = Infinity;
  for (const x of t.at0) {
    const d = Math.abs(x + rel - at);
    if (d < bd) (bd = d), (best = x);
  }
  return bd <= 4 * 60_000 ? best : null;
}

// ---- stav vozů ---------------------------------------------------------------------------
interface Motion {
  v: StreamVehicle;
  key: string | null;
  lat: number;
  lon: number;
  bearing: number;
  /** poloha na trase (m) – zobrazená a poslední hlášená */
  s: number | null;
  obsS: number | null;
  obsAt: number;
  stillSince: number | null;
  /** poměr skutečné / očekávané rychlosti tohoto vozu */
  factor: number;
  /** plánovaný průjezd první zastávkou trasy u spoje, který vůz jede (epoch ms) */
  trip: number | null;
  /** násobič rychlosti, aby vůz stihl příští zastávku podle řádu + zpoždění */
  pull: number;
  lastLat: number;
  lastLon: number;
}

/** zobrazená poloha vozu v jednom snímku animace */
export interface MotionFrame {
  id: number;
  v: StreamVehicle;
  lat: number;
  lon: number;
  bearing: number;
  /** trasa, po které vůz jede (pro 3D: články tramvaje sledují oblouk), a poloha na ní (m) */
  track: PreparedTrack | null;
  s: number;
  /** bez vlastní trasy, ale přichycený na nakreslenou trasu linky */
  snapped?: boolean;
  /** vůz ze simulátoru řidiče: dveře a rychlost řídí hráč, ve frontě se neodsouvá */
  sim?: { doors: boolean; v: number; free?: boolean };
}

/** Úsek s kolonou: rozsah na trase a poměr rychlosti v koloně. */
export interface JamRange {
  line: [number, number][];
  /** poměr rychlosti (0–1) */
  slow: number;
}

export class MotionModel {
  private m = new Map<number, Motion>();
  private o: MotionOptions;
  private profiles: Profiles | null = null;
  /** živé tempo úseků: segKey → { poměr skutečné/očekávané rychlosti, čas } */
  private seg = new Map<string, { f: number; at: number }>();
  private jams: JamRange[] = [];
  private jamCache = new Map<string, { k: number; from: number; to: number; slow: number }[]>();

  constructor(o: Partial<MotionOptions> = {}) {
    this.o = { ...DEFAULT_MOTION, ...o };
  }

  setProfiles(p: Profiles | null) {
    this.profiles = p;
  }

  /** hlášené kolony (Waze) – vozy v nich zpomalí (jen autobusy a trolejbusy) */
  setJams(j: JamRange[]) {
    this.jams = j;
    this.jamCache.clear();
  }

  private jamRanges(key: string, t: PreparedTrack, mode: StreamVehicle["mode"]) {
    if (mode === "tram" || !this.jams.length) return [];
    let r = this.jamCache.get(key);
    if (r) return r;
    r = [];
    for (const j of this.jams) {
      // body kolony, které leží na trase (do 15 m), určí rozsah; směr podle pořadí bodů
      const on = j.line.map(([la, lo]) => project(t, la, lo)).filter((p) => p.off < 15);
      if (on.length < 2 || on[on.length - 1].s <= on[0].s) continue;
      r.push({ k: 0, from: on[0].s, to: on[on.length - 1].s, slow: j.slow });
    }
    this.jamCache.set(key, r);
    return r;
  }

  private speedFn(st: Motion, t: PreparedTrack, now: number) {
    const jams = st.key ? this.jamRanges(st.key, t, st.v.mode) : [];
    return (k: number, s: number) => {
      let f = st.factor * st.pull;
      if (this.o.segmentLearning) {
        const a = t.stops[k], b = t.stops[k + 1];
        const live = a && b ? this.seg.get(segKeyOf(a.id, b.id)) : undefined;
        // čerstvá zkušenost jiných vozů z tohoto úseku (posledních 15 min)
        if (live && now - live.at < 15 * 60_000) f = 0.5 * f + 0.5 * live.f;
      }
      for (const j of jams) if (s >= j.from && s <= j.to) f = Math.min(f, j.slow);
      return Math.max(0.15, f);
    };
  }

  /** nové hlášení poloh */
  update(list: Iterable<StreamVehicle>, now = Date.now()) {
    const seen = new Set<number>();
    for (const v of list) {
      seen.add(v.id);
      const key = trackKey(v);
      if (key) request(key);
      let st = this.m.get(v.id);
      if (!st) {
        st = { v, key, lat: v.lat, lon: v.lon, bearing: v.bearing, s: null, obsS: null, obsAt: now, stillSince: null, factor: 1, trip: null, pull: 1, lastLat: v.lat, lastLon: v.lon };
        this.m.set(v.id, st);
      }
      const moved = st.lastLat !== v.lat || st.lastLon !== v.lon;
      let t = key ? tracks.get(key) : null;
      if (key !== st.key) {
        const old = st.key ? tracks.get(st.key) : null;
        if (t === undefined && old && key) {
          // vůz nahlásil další zastávku (typicky při příjezdu na ni), nová trasa se ještě
          // stahuje → zůstaň na staré, ta zastávku i kus za ní obsahuje (model nezmizí)
          t = old;
        } else {
          // nový úsek trasy – zobrazenou polohu přepočti na novou trasu
          st.key = key;
          st.s = t ? project(t, st.lat, st.lon).s : null;
          st.obsS = null;
        }
      }
      // trasu od příští zastávky si stáhni dopředu, ať je přepnutí plynulé
      if (t && v.finalU !== null) {
        const p = project(t, v.lat, v.lon);
        const next = t.stops.find((x) => x.d > p.s - 25 && x.d > 0);
        if (next?.u) request(`${v.line}:${next.u}:${v.finalU}`);
      }
      // hlášení bez změny polohy je většinou jen zopakovaná stará poloha (vůz ji posílá
      // jednou za ~20 s) – čas pozorování posouváme jen při skutečném posunu
      if (moved || st.obsS === null) {
        if (t) {
          const p = project(t, v.lat, v.lon);
          if (p.off < 60) {
            const age = (now - st.obsAt) / 1000;
            if (st.obsS !== null && moved && age > 4 && age < 90 && p.s > st.obsS) {
              // jak rychle vůz skutečně jel proti očekávání (bez vlastního násobiče)
              const planned = advance(t, st.obsS, age, () => 1, this.o, this.profiles) - st.obsS;
              if (planned > 5) {
                const ratio = Math.max(0.2, Math.min(2.5, (p.s - st.obsS) / planned));
                st.factor = Math.max(0.4, Math.min(1.8, 0.6 * st.factor + 0.4 * ratio));
                if (this.o.segmentLearning) {
                  let k = 0;
                  while (k < t.stops.length - 2 && t.stops[k + 1].d <= st.obsS) k++;
                  const a = t.stops[k], b = t.stops[k + 1];
                  if (a && b) {
                    const sk = segKeyOf(a.id, b.id);
                    const prev = this.seg.get(sk);
                    const f = prev && now - prev.at < 15 * 60_000 ? 0.5 * prev.f + 0.5 * ratio : ratio;
                    this.seg.set(sk, { f, at: now });
                  }
                }
              }
            }
            st.obsS = p.s;
            if (st.s === null) st.s = p.s;
            if (this.o.useSchedule) st.trip = pickTrip(t, p.s, now - this.o.latency * 1000, v.delayMin);
            st.pull = 1;
            if (this.o.schedulePull > 0 && st.trip !== null) {
              // za jak dlouho má být vůz podle řádu (+ zpoždění) na příští zastávce vs. podle tempa
              let k = 0;
              while (k < t.stops.length - 2 && t.stops[k + 1].d <= p.s) k++;
              const nxt = t.stops[k + 1];
              if (nxt) {
                const due = (st.trip + (nxt.t * 60 + v.delayMin * 60) * 1000 - (now - this.o.latency * 1000)) / 1000;
                const byPace = timeTo(t, p.s, nxt.d, this.o, this.profiles);
                if (due > 15 && byPace > 5) st.pull = Math.max(0.6, Math.min(1.5, byPace / due)) ** this.o.schedulePull;
              }
            }
          } else st.obsS = null;
        }
        st.obsAt = now - this.o.latency * 1000;
      }
      st.stillSince = moved ? null : (st.stillSince ?? now);
      st.lastLat = v.lat;
      st.lastLon = v.lon;
      st.v = v;
    }
    for (const id of this.m.keys()) if (!seen.has(id)) this.m.delete(id);
  }

  /** posun animace; vrací body k vykreslení */
  step(dtSec: number, now = Date.now()): MotionFrame[] {
    const out: MotionFrame[] = [];
    const k = Math.min(1, dtSec / 0.9);
    for (const [id, st] of this.m) {
      const t = st.key ? tracks.get(st.key) : null;
      if (t && st.obsS !== null && st.s !== null) {
        const age = Math.min(this.o.maxAhead, (now - st.obsAt) / 1000);
        // poloha se nezměnila déle než půl minuty → vůz opravdu stojí (konečná, kolona)
        const still = st.stillSince ? (now - st.stillSince) / 1000 : 0;
        const trip = st.trip;
        const sched =
          this.o.useSchedule && trip !== null
            ? { clock: st.obsAt, depAt: (k: number) => (t.stops[k] ? trip + (t.stops[k].t * 60 + st.v.delayMin * 60 - 15) * 1000 : null) }
            : undefined;
        const target = still > 30 ? st.obsS : advance(t, st.obsS, age, this.speedFn(st, t, now), this.o, this.profiles, sched);
        const diff = target - st.s;
        // dopředu plynule; dozadu jen při velké chybě (jinak vůz počká, až ho realita dožene)
        if (diff > 0) st.s += Math.min(diff, Math.max(diff * k, 0));
        else if (diff < -120) st.s += diff * k * 0.5;
        const p = pointAt(t, st.s);
        st.lat = p.lat;
        st.lon = p.lon;
        st.bearing = p.bearing;
      } else {
        st.lat += (st.v.lat - st.lat) * k;
        st.lon += (st.v.lon - st.lon) * k;
        st.bearing = st.v.bearing;
      }
      out.push({ id, v: st.v, lat: st.lat, lon: st.lon, bearing: st.bearing, track: t && st.s !== null && st.obsS !== null ? t : null, s: st.s ?? 0 });
    }
    return out;
  }
}
