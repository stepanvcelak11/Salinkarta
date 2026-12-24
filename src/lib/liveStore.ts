"use client";

/**
 * Živé polohy vozů v prohlížeči: jedno sdílené spojení na stream města Brna pro všechny mapy.
 * Spojení se otevře, jen když ho někdo poslouchá, a při skrytí aplikace se zavře.
 */
import { isCityVehicle, parseStreamVehicle, STREAM_URL, type StreamVehicle } from "./liveVehicles";

type Listener = (vehicles: Map<number, StreamVehicle>) => void;
/** odkud jsou polohy: živě ze streamu, podle jízdního řádu (offline), nebo zatím nic */
export type VehicleSource = "live" | "schedule" | "none";
type SourceListener = (s: VehicleSource) => void;

const vehicles = new Map<number, StreamVehicle>();
const listeners = new Set<Listener>();
let ws: WebSocket | null = null;
let retry = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
let visHooked = false;

const STALE_MS = 2 * 60_000;

// ---- vozy podle jízdního řádu (bez signálu / když nejde živý stream) ----------------------
let source: VehicleSource = "none";
const sourceListeners = new Set<SourceListener>();
let lastLive = 0;
let schedTimer: ReturnType<typeof setInterval> | null = null;
let watchTimer: ReturnType<typeof setInterval> | null = null;
let openedAt = 0;

function setSource(s: VehicleSource) {
  if (s === source) return;
  source = s;
  sourceListeners.forEach((l) => l(s));
}

/** Kód vozů podle jízdního řádu – přednačíst, dokud je signál (stejný import = stejný soubor v mezipaměti). */
export const loadScheduleCode = () => Promise.all([import("./offline/lazy").then((m) => m.loadTimetable()), import("./offline/scheduleVehicles")]);

async function scheduleTick() {
  const [{ loadOfflineIndex, loadShapes }, { scheduledVehicles }] = await loadScheduleCode();
  const [idx, shapes] = await Promise.all([loadOfflineIndex(), loadShapes()]);
  if (!idx || !schedTimer) return;
  const list = scheduledVehicles(idx, shapes, Date.now());
  for (const [id, v] of vehicles) if (v.scheduled) vehicles.delete(id);
  for (const v of list) vehicles.set(v.id, v);
  setSource("schedule");
  notify();
}

function startSchedule() {
  if (schedTimer) return;
  // živé vozy jsou staré – nahradí je jízdní řád
  for (const [id, v] of vehicles) if (!v.scheduled) vehicles.delete(id);
  schedTimer = setInterval(() => void scheduleTick(), 4000);
  void scheduleTick();
}

function stopSchedule() {
  if (!schedTimer) return;
  clearInterval(schedTimer);
  schedTimer = null;
  for (const [id, v] of vehicles) if (v.scheduled) vehicles.delete(id);
}

/** Hlídá, jestli chodí živé polohy; když ne (offline, výpadek streamu), přepne na jízdní řád. */
function watch() {
  if (watchTimer) return;
  watchTimer = setInterval(() => {
    if (!listeners.size) return;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const quiet = Date.now() - Math.max(lastLive, openedAt) > 25_000;
    if (offline || quiet) startSchedule();
  }, 3000);
}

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
      if (added) {
        lastLive = Date.now();
        stopSchedule();
        setSource("live");
        notify();
      }
    })
    .catch(() => {})
    .finally(() => (seeding = null));
}

function open() {
  watch();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    startSchedule();
    return;
  }
  if (ws || typeof WebSocket === "undefined" || document.visibilityState === "hidden") return;
  openedAt = Date.now();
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
    lastLive = Date.now();
    if (schedTimer) stopSchedule();
    setSource("live");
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
      if (document.visibilityState === "hidden") {
        close();
        stopSchedule();
      } else if (listeners.size) open();
    });
    // signál je zpět – zkus živý stream (jízdní řád skončí s první živou polohou)
    window.addEventListener("online", () => listeners.size && open());
  }
  open();
  if (vehicles.size) fn(vehicles);
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      close();
      stopSchedule();
      if (watchTimer) clearInterval(watchTimer);
      watchTimer = null;
    }
  };
}

/** Poslední známý stav vozu (pro kartu vozu). */
export const getVehicle = (id: number): StreamVehicle | null => vehicles.get(id) ?? null;

/** Odkud teď jsou polohy vozů (pro štítek „podle jízdního řádu“). */
export function subscribeSource(fn: SourceListener): () => void {
  sourceListeners.add(fn);
  fn(source);
  return () => sourceListeners.delete(fn);
}

/** Běží teď živý stream (poslouchá ho mapa)? Pak jsou polohy v paměti aktuální. */
export const streamActive = () => listeners.size > 0 && source === "live";
export const currentVehicles = () => vehicles;

/**
 * Jednorázový snímek poloh ze serveru – na zpoždění u odjezdů stačí jednou za půl minuty,
 * není třeba držet otevřený stream (~700 zpráv každých 10 s).
 */
export async function fetchSnapshot(): Promise<StreamVehicle[]> {
  const r = await fetch("/api/vehicles");
  if (!r.ok) return [];
  const b = (await r.json()) as { v: [number, string, StreamVehicle["mode"], number, number, number, number, number | null, number | null, 0 | 1, number][] };
  return b.v.map(([id, line, mode, lat, lon, bearing, delayMin, lastU, finalU, lf, updated]) => ({ id, line, mode, lat, lon, bearing, delayMin, lastU, finalU, lowFloor: lf === 1, inactive: false, updated }));
}
