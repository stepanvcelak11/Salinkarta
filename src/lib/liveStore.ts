"use client";

/**
 * Živé polohy vozů v prohlížeči: jedno sdílené spojení na stream města Brna pro všechny mapy.
 * Spojení se otevře, jen když ho někdo poslouchá, a při skrytí aplikace se zavře.
 */
import { isCityVehicle, parseStreamVehicle, STREAM_URL, type StreamVehicle } from "./liveVehicles";

type Listener = (vehicles: Map<number, StreamVehicle>) => void;

const vehicles = new Map<number, StreamVehicle>();
const listeners = new Set<Listener>();
let ws: WebSocket | null = null;
let retry = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
let visHooked = false;

const STALE_MS = 2 * 60_000;

function notify() {
  if (notifyTimer) return;
  // dávka ~700 zpráv přijde najednou – posluchače stačí zavolat jednou za ni
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    const now = Date.now();
    for (const [id, v] of vehicles) if (now - v.updated > STALE_MS) vehicles.delete(id);
    listeners.forEach((l) => l(vehicles));
  }, 400);
}

/** první vykreslení hned ze serverového snímku (stream doplní další várky) */
let seeding: Promise<void> | null = null;
let seededAt = 0;
let seedTries = 0;
let seedRetry: ReturnType<typeof setTimeout> | null = null;
function seed() {
  if (seeding || seedRetry || Date.now() - seededAt < 20_000) return;
  seeding = fetch("/api/vehicles")
    .then((r) => (r.ok ? (r.json() as Promise<{ v: [number, string, StreamVehicle["mode"], number, number, number, number, number | null, number | null, 0 | 1, number][] }>) : null))
    .then((b) => {
      if (!b) return;
      // server se teprve rozbíhá (studený start) – zkus to za chvíli znovu
      if (!b.v.length) {
        if (seedTries++ < 3)
          seedRetry = setTimeout(() => {
            seedRetry = null;
            if (listeners.size && !vehicles.size) seed();
          }, 2500);
        return;
      }
      seededAt = Date.now();
      seedTries = 0;
      let added = false;
      for (const [id, line, mode, lat, lon, bearing, delayMin, lastU, finalU, lf, updated] of b.v) {
        const have = vehicles.get(id);
        if (have && have.updated >= updated) continue;
        vehicles.set(id, { id, line, mode, lat, lon, bearing, delayMin, lastU, finalU, lowFloor: lf === 1, inactive: false, updated });
        added = true;
      }
      if (added) notify();
    })
    .catch(() => {})
    .finally(() => (seeding = null));
}

function open() {
  if (ws || typeof WebSocket === "undefined" || document.visibilityState === "hidden") return;
  seed();
  try {
    ws = new WebSocket(STREAM_URL);
  } catch {
    schedule();
    return;
  }
  ws.onopen = () => (retry = 0);
  ws.onmessage = (m) => {
    const v = parseStreamVehicle(m.data);
    if (!v || !isCityVehicle(v) || v.inactive) return;
    vehicles.set(v.id, v);
    notify();
  };
  ws.onclose = () => {
    ws = null;
    if (listeners.size) schedule();
  };
  ws.onerror = () => ws?.close();
}

function schedule() {
  if (retryTimer) return;
  const wait = Math.min(30_000, 2000 * 2 ** retry++);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (listeners.size) open();
  }, wait);
}

function close() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const w = ws;
  ws = null;
  if (w) {
    w.onclose = null;
    w.close();
  }
}

/** Přihlásí se k živým polohám; vrací odhlášení. Hned dostane, co už je známo. */
export function subscribeVehicles(fn: Listener): () => void {
  listeners.add(fn);
  if (!visHooked && typeof document !== "undefined") {
    visHooked = true;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") close();
      else if (listeners.size) open();
    });
  }
  open();
  if (vehicles.size) fn(vehicles);
  return () => {
    listeners.delete(fn);
    if (!listeners.size) close();
  };
}
