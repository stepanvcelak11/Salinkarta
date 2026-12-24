"use client";

/**
 * Lehký vstup do offline jízdního řádu: vyhledávač spojů a celý jízdní řád (desítky kB kódu)
 * se načtou až ve chvíli, kdy jsou potřeba – úvodní obrazovka se tak otevře rychleji.
 */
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

const OFFLINE_PATHS = ["/api/connections", "/api/departures", "/api/night", "/api/reach", "/api/stops", "/api/platforms"];
export const canAnswerOffline = (url: string) => OFFLINE_PATHS.some((p) => url.startsWith(p));

/** jediné místo, odkud se kód jízdního řádu načítá (stejný soubor → offline je v mezipaměti) */
export const loadTimetable = () => import("./timetable");
const load = loadTimetable;
export const offlineAnswer = (url: string): Promise<unknown | null> => (canAnswerOffline(url) ? load().then((m) => m.offlineAnswer(url)) : Promise.resolve(null));
export const prefetchOffline = (force = false) => load().then((m) => m.prefetchOffline(force));
export const prefetchTiles = (places: LatLon[], force = false) => load().then((m) => m.prefetchTiles(places, force));

/** Proč počítáme v telefonu: telefon je bez signálu, nebo jen neodpovídá server. */
export const offlineWhy = () => (typeof navigator !== "undefined" && navigator.onLine === false ? "Bez signálu" : "Slabý signál nebo nedostupný server");
