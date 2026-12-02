import "server-only";
import type { NetworkIndex } from "../network/router";
import type { Pattern } from "../network/model";
import type { Leg, LiveVehicle } from "../types";
import { normHeadsign, parseStreamVehicle, STREAM_URL, type StreamVehicle } from "../liveVehicles";

export { normHeadsign };

/**
 * Živé polohy vozů IDS JMK (KORDIS) z veřejného streamu města Brna (gis.brno.cz, GeoEvent).
 * Stream posílá každých ~10 s polohu všech vozů. Server se připojí, posbírá jednu „dávku“
 * a drží ji v paměti; obnovuje ji na pozadí, takže dotaz na spoje na stream nečeká.
 */
interface Snapshot {
  at: number;
  vehicles: StreamVehicle[];
}

let snap: Snapshot | null = null;
let running: Promise<Snapshot | null> | null = null;
const FRESH_MS = 15_000;
const MAX_AGE_MS = 3 * 60_000;

function collect(maxMs = 12_000): Promise<Snapshot | null> {
  const WS = (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
  if (!WS) return Promise.resolve(null);
  return new Promise((resolve) => {
    const byId = new Map<number, StreamVehicle>();
    let quiet: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    let ws: WebSocket;
    const finish = () => {
      if (done) return;
      done = true;
      if (quiet) clearTimeout(quiet);
      clearTimeout(hard);
      try {
        ws.close();
      } catch {
        /* nic */
      }
      resolve(byId.size ? { at: Date.now(), vehicles: [...byId.values()] } : null);
    };
    const hard = setTimeout(finish, maxMs);
    try {
      ws = new WS(STREAM_URL);
    } catch {
      clearTimeout(hard);
      resolve(null);
      return;
    }
    ws.onmessage = (m) => {
      const v = parseStreamVehicle(m.data);
      if (!v) return;
      byId.set(v.id, v);
      // dávka přichází najednou; když po ní je chvíli ticho, máme všechny vozy
      if (quiet) clearTimeout(quiet);
      if (byId.size >= 150) quiet = setTimeout(finish, 1500);
    };
    ws.onerror = () => finish();
    ws.onclose = () => finish();
  });
}

/** Poslední známé polohy vozů (může být pár sekund staré); null, když stream nejde. */
export async function getVehicles(waitMs = 1500): Promise<Snapshot | null> {
  const age = snap ? Date.now() - snap.at : Infinity;
  if (age > FRESH_MS && !running) {
    running = collect()
      .then((s) => {
        if (s) snap = s;
        return snap;
      })
      .catch(() => snap)
      .finally(() => {
        running = null;
      });
  }
  if (snap && Date.now() - snap.at < MAX_AGE_MS) return snap;
  if (!running) return null;
  // nic v paměti – chvíli počkej na první dávku (zbytek doběhne na pozadí)
  return Promise.race([running, new Promise<null>((r) => setTimeout(() => r(null), waitMs))]);
}

// ---- párování vozu ke spoji --------------------------------------------------------------
let patternById: Map<string, Pattern> | null = null;
let patternIdx: NetworkIndex | null = null;
function patternOf(idx: NetworkIndex, id: string): Pattern | undefined {
  if (patternIdx !== idx) {
    patternById = new Map(idx.data.patterns.map((p) => [p.id, p]));
    patternIdx = idx;
  }
  return patternById!.get(id);
}

const M = 111_320;
const dist = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot((a.lon - b.lon) * M * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * M);

/**
 * Najde vůz, který pojede daný úsek: stejná linka a cíl, je na trase ještě před nástupní
 * zastávkou a jeho odhadovaný příjezd (podle jízdní doby + zpoždění) odpovídá odjezdu spoje.
 */
export function matchVehicle(idx: NetworkIndex, leg: Leg, vehicles: StreamVehicle[], nowMs: number): LiveVehicle | null {
  if (!leg.patternId || leg.fromPos === undefined) return null;
  const pat = patternOf(idx, leg.patternId);
  if (!pat) return null;
  const stops = idx.data.stops;
  const us = pat.stops.map((si) => stops[si].u ?? []);
  const board = leg.fromPos;
  const finalU = new Set(us[us.length - 1]);
  const headNorm = normHeadsign(leg.headsign);
  const finalByName = new Set<number>();
  for (const s of stops) if (normHeadsign(s.name) === headNorm) s.u?.forEach((u) => finalByName.add(u));
  const platform = leg.fromPlatform ?? stops[pat.stops[board]];

  let best: { v: StreamVehicle; j: number; eta: number; score: number } | null = null;
  for (const v of vehicles) {
    if (v.line !== leg.line || v.inactive) continue;
    if (v.finalU !== null && !finalU.has(v.finalU) && !finalByName.has(v.finalU)) continue;
    // poslední projetá zastávka vozu na této trase (nejbližší před nástupem)
    let j = -1;
    for (let k = board; k >= 0; k--)
      if (v.lastU !== null && us[k].includes(v.lastU)) {
        j = k;
        break;
      }
    if (j < 0) continue;
    if (j === board && dist(v, platform) > 120) continue; // už odjel
    const eta = j === board ? nowMs : nowMs + Math.max(0, pat.offsets[board] - pat.offsets[j] - 0.5) * 60_000;
    // plánovaný čas vozu na nástupní zastávce = odhad příjezdu − zpoždění
    const planned = eta - v.delayMin * 60_000;
    const score = Math.abs(planned - leg.departure);
    if (score > 4 * 60_000) continue;
    if (!best || score < best.score) best = { v, j, eta, score };
  }
  if (!best) return null;
  const { v, j } = best;
  return {
    id: v.id,
    lat: v.lat,
    lon: v.lon,
    bearing: v.bearing,
    delayMin: v.delayMin,
    stopsAway: board - j,
    lastStopName: stops[pat.stops[j]].name,
    lowFloor: v.lowFloor,
    etaMs: Math.max(best.eta, leg.departure + v.delayMin * 60_000),
    updated: v.updated,
  };
}

// ---- zpoždění podle linky (záloha, když konkrétní vůz ještě nevyjel) ------------------------
export interface LineDelays {
  byLine: Map<string, number>;
  byLineHeadsign: Map<string, number>;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function lineDelays(idx: NetworkIndex, vehicles: StreamVehicle[]): LineDelays {
  const nameOfU = new Map<number, string>();
  for (const s of idx.data.stops) s.u?.forEach((u) => nameOfU.set(u, s.name));
  const lines = new Map<string, number[]>();
  const heads = new Map<string, number[]>();
  for (const v of vehicles) {
    if (v.inactive) continue;
    const key = v.line.toUpperCase();
    (lines.get(key) ?? lines.set(key, []).get(key)!).push(v.delayMin);
    const fin = v.finalU !== null ? nameOfU.get(v.finalU) : undefined;
    if (fin) {
      const hk = `${key}|${normHeadsign(fin)}`;
      (heads.get(hk) ?? heads.set(hk, []).get(hk)!).push(v.delayMin);
    }
  }
  const byLine = new Map<string, number>();
  for (const [k, v] of lines) byLine.set(k, Math.max(0, Math.round(median(v))));
  const byLineHeadsign = new Map<string, number>();
  for (const [k, v] of heads) byLineHeadsign.set(k, Math.max(0, Math.round(median(v))));
  return { byLine, byLineHeadsign };
}

/** Zpoždění pro konkrétní odjezd – jen pro spoje v nejbližších 40 minutách (vozy už jedou). */
export function delayFor(delays: LineDelays | null, line: string, headsign: string, departureMs: number, nowMs: number): number | null {
  if (!delays) return null;
  if (departureMs - nowMs > 40 * 60_000) return null;
  const key = line.toUpperCase();
  const specific = delays.byLineHeadsign.get(`${key}|${normHeadsign(headsign)}`);
  if (specific !== undefined) return specific;
  const general = delays.byLine.get(key);
  return general === undefined ? null : general;
}
