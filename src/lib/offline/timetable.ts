"use client";

/**
 * Offline jízdní řád: celý jízdní řád IDS JMK uložený v telefonu (mezipaměť service workeru).
 * Bez signálu se z něj počítají spoje, odjezdové tabule i noční rozjezd přímo v prohlížeči –
 * stejným kódem jako na serveru, jen bez živých zpoždění.
 */
import type { NetworkData } from "../network/model";
import { connectionsQuery, departuresQuery, nightQuery, reachQuery, runConnections, runDepartures, runNight, runReach } from "../network/queries";
import { indexNetwork, type NetworkIndex } from "../network/router";
import type { LatLon } from "../types";

const INFO_KEY = "brnogo.offline.v1";
export interface OfflineInfo {
  /** kdy byl jízdní řád vygenerovaný (z dat) */
  generatedAt: string;
  /** kdy si ho telefon naposledy stáhl */
  savedAt: number;
  patterns: number;
  stops: number;
}

export function offlineInfo(): OfflineInfo | null {
  try {
    return JSON.parse(localStorage.getItem(INFO_KEY) ?? "null");
  } catch {
    return null;
  }
}

let indexP: Promise<NetworkIndex | null> | null = null;

/** Jízdní řád v telefonu (z mezipaměti, jinak ze sítě). */
export function loadOfflineIndex(): Promise<NetworkIndex | null> {
  indexP ??= fetch("/api/offline/network")
    .then((r) => (r.ok ? (r.json() as Promise<NetworkData>) : null))
    .then((data) => {
      if (!data?.patterns?.length) return null;
      try {
        localStorage.setItem(INFO_KEY, JSON.stringify({ generatedAt: data.generatedAt, savedAt: Date.now(), patterns: data.patterns.length, stops: data.stops.length } satisfies OfflineInfo));
      } catch {
        /* nic */
      }
      return indexNetwork(data);
    })
    .catch(() => null)
    .then((idx) => {
      if (!idx) indexP = null; // příště zkusit znovu
      return idx;
    });
  return indexP;
}

// ---- tvary úseků (pro vozy podle jízdního řádu) ------------------------------------------
export interface Shapes {
  exact: Map<string, [number, number][]>;
  grid: Map<string, { profile: string; a: LatLon; b: LatLon; path: [number, number][] }[]>;
}
const CELL = 0.0003;
export const shapeCell = (p: LatLon) => `${Math.floor(p.lat / CELL)},${Math.floor(p.lon / CELL)}`;
let shapesP: Promise<Shapes | null> | null = null;

export function loadShapes(): Promise<Shapes | null> {
  shapesP ??= fetch("/api/offline/shapes")
    .then((r) => (r.ok ? (r.json() as Promise<{ pairs: Record<string, [number, number][]> }>) : null))
    .then((b) => {
      if (!b) return null;
      const exact = new Map(Object.entries(b.pairs));
      const grid: Shapes["grid"] = new Map();
      for (const [k, path] of exact) {
        const [profile, sa, sb] = k.split("|");
        const [alat, alon] = sa.split(",").map(Number);
        const [blat, blon] = sb.split(",").map(Number);
        const seg = { profile, a: { lat: alat, lon: alon }, b: { lat: blat, lon: blon }, path };
        const c = shapeCell(seg.a);
        const list = grid.get(c);
        if (list) list.push(seg);
        else grid.set(c, [seg]);
      }
      return { exact, grid };
    })
    .catch(() => null)
    .then((s) => {
      if (!s) shapesP = null;
      return s;
    });
  return shapesP;
}

/** Stáhne jízdní řád a tvary tras do telefonu (volá se na pozadí, když je signál). */
export function prefetchOffline(force = false) {
  if (force) {
    indexP = null;
    shapesP = null;
  }
  return Promise.all([loadOfflineIndex(), loadShapes()]).then(([i, s]) => !!i && !!s);
}

// ---- odpovědi API bez sítě ----------------------------------------------------------------
const OFFLINE_PATHS = ["/api/connections", "/api/departures", "/api/night", "/api/reach", "/api/stops", "/api/platforms"];
export const canAnswerOffline = (url: string) => OFFLINE_PATHS.some((p) => url.startsWith(p));

/** Spočítá odpověď API z jízdního řádu v telefonu (null = nejde). */
export async function offlineAnswer(url: string): Promise<unknown | null> {
  if (!canAnswerOffline(url)) return null;
  const idx = await loadOfflineIndex();
  if (!idx) return null;
  const u = new URL(url, "http://x");
  const params = Object.fromEntries(u.searchParams.entries());
  const now = Date.now();
  if (u.pathname === "/api/connections") {
    const q = connectionsQuery.safeParse(params);
    if (!q.success) return null;
    const r = runConnections(idx, q.data, q.data.at ?? now);
    // bez živých poloh: z „před chvílí“ odjetých nech jen spoje do minuty zpátky
    if (r && !q.data.at) r.connections = r.connections.filter((c) => c.legs[0].departure >= now - 60_000).slice(0, q.data.limit);
    return r;
  }
  if (u.pathname === "/api/departures") {
    const q = departuresQuery.safeParse(params);
    return q.success ? runDepartures(idx, q.data, q.data.at ?? now) : null;
  }
  if (u.pathname === "/api/night") {
    const q = nightQuery.safeParse(params);
    return q.success ? runNight(idx, q.data, q.data.at ?? now) : null;
  }
  // zastávky a nástupiště přímo z jízdního řádu (kdyby je mezipaměť neměla)
  if (u.pathname === "/api/stops") {
    const lineModes: Record<string, string> = {};
    for (const p of idx.data.patterns) lineModes[p.line] = p.mode;
    return { source: idx.data.source, generatedAt: idx.data.generatedAt, stops: idx.data.stops, lineModes };
  }
  if (u.pathname === "/api/platforms") {
    const { platformInfos } = await import("../network/platforms");
    return { generatedAt: idx.data.generatedAt, platforms: platformInfos(idx.data) };
  }
  if (u.pathname === "/api/reach") {
    const q = reachQuery.safeParse(params);
    return q.success ? runReach(idx, q.data, q.data.at ?? now) : null;
  }
  return null;
}

// ---- podklad mapy do telefonu ------------------------------------------------------------
const TILES_KEY = "brnogo.offlineTiles.v1";
const tileXY = (lat: number, lon: number, z: number) => {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return [x, y] as const;
};

/**
 * Stáhne podklad mapy pro offline: celé Brno v menším přiblížení (z10–13) a okolí důležitých
 * míst (domov, práce, kde jsem) podrobně (z14–15). Jednou za týden, pomalu na pozadí.
 */
export async function prefetchTiles(places: LatLon[], force = false) {
  try {
    const last = Number(localStorage.getItem(TILES_KEY) ?? 0);
    if (!force && Date.now() - last < 7 * 86_400_000) return;
  } catch {
    /* nic */
  }
  const urls = new Set<string>();
  const BBOX = { n: 49.3, s: 49.1, w: 16.45, e: 16.75 };
  for (let z = 10; z <= 13; z++) {
    const [x0, y0] = tileXY(BBOX.n, BBOX.w, z);
    const [x1, y1] = tileXY(BBOX.s, BBOX.e, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) urls.add(`/api/tiles/${z}/${x}/${y}`);
  }
  for (const p of places.slice(0, 8))
    for (const z of [14, 15]) {
      const [cx, cy] = tileXY(p.lat, p.lon, z);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) urls.add(`/api/tiles/${z}/${cx + dx}/${cy + dy}`);
    }
  let ok = 0;
  for (const u of urls) {
    if (navigator.onLine === false) return;
    try {
      const r = await fetch(u);
      if (r.ok) ok++;
    } catch {
      /* další */
    }
    await new Promise((res) => setTimeout(res, 60));
  }
  if (ok > urls.size * 0.8)
    try {
      localStorage.setItem(TILES_KEY, String(Date.now()));
    } catch {
      /* nic */
    }
}
