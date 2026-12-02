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

function open() {
  if (ws || typeof WebSocket === "undefined" || document.visibilityState === "hidden") return;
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
