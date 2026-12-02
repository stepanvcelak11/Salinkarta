/**
 * Obsazenost vozu: odhad podle denní doby, dne v týdnu a linky, zpřesněný vlastními hlášeními
 * („plno / volno“) – hlášení se ukládají jen v tomto zařízení.
 */
import type { Mode } from "./types";
import { pragueParts } from "./time";

export type CrowdLevel = 1 | 2 | 3;
export const CROWD_LABEL: Record<CrowdLevel, string> = { 1: "volno", 2: "obsazeno", 3: "plno" };

// relativní vytížení podle hodiny (0–23) – typický profil městské MHD
const WD = [0.12, 0.08, 0.05, 0.05, 0.12, 0.35, 0.72, 1, 0.85, 0.55, 0.45, 0.5, 0.58, 0.62, 0.78, 0.92, 0.95, 0.82, 0.62, 0.46, 0.36, 0.3, 0.26, 0.18];
const WE = [0.22, 0.18, 0.12, 0.08, 0.06, 0.1, 0.16, 0.24, 0.32, 0.42, 0.5, 0.56, 0.58, 0.58, 0.56, 0.55, 0.54, 0.5, 0.44, 0.4, 0.36, 0.34, 0.32, 0.26];
/** páteřní linky jezdí plnější */
const BUSY: Record<string, number> = { "1": 1.15, "2": 1.05, "4": 1.15, "12": 1.15, "6": 1.08, "8": 1.08, "3": 1.05, "9": 1.05, "25": 1.1, "26": 1.1, "44": 1.12, "84": 1.12, "67": 1.08, "E50": 1.1, "E56": 1.1 };

const KEY = "brnogo.crowd.v1";
interface Report {
  line: string;
  hour: number;
  we: 0 | 1;
  level: CrowdLevel;
  at: number;
}

function reports(): Report[] {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(r) ? r : [];
  } catch {
    return [];
  }
}

export function reportCrowd(line: string, level: CrowdLevel, at = Date.now()) {
  const p = pragueParts(at);
  const list = reports();
  list.push({ line: line.toUpperCase(), hour: p.hour, we: p.weekday === 0 || p.weekday === 6 ? 1 : 0, level, at });
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-300)));
  } catch {
    /* nic */
  }
}

export interface CrowdEstimate {
  level: CrowdLevel;
  /** z vlastních hlášení (ne jen odhad) */
  mine: boolean;
}

export function estimateCrowd(line: string, mode: Mode, atMs: number): CrowdEstimate {
  const p = pragueParts(atMs);
  const we = p.weekday === 0 || p.weekday === 6;
  const night = /^N/i.test(line);
  let score = (we ? WE : WD)[p.hour] * (BUSY[line.toUpperCase()] ?? 1) * (mode === "bus" ? 0.95 : 1);
  // noční linky v pátek a sobotu v noci bývají narvané
  if (night) score = (p.weekday === 6 || p.weekday === 0) && p.hour < 4 ? 0.9 : 0.5;
  // vlastní hlášení ze stejné linky a podobné doby (±1 h, stejný typ dne)
  if (typeof localStorage !== "undefined") {
    const mine = reports().filter((r) => r.line === line.toUpperCase() && r.we === (we ? 1 : 0) && Math.min(Math.abs(r.hour - p.hour), 24 - Math.abs(r.hour - p.hour)) <= 1);
    if (mine.length) {
      const avg = mine.reduce((s, r) => s + r.level, 0) / mine.length;
      const w = Math.min(0.85, 0.45 + mine.length * 0.1);
      const fromMine = (avg - 1) / 2; // 1→0, 3→1
      score = score * (1 - w) + fromMine * w * 1.05;
      return { level: toLevel(score), mine: true };
    }
  }
  return { level: toLevel(score), mine: false };
}

// „plno“ jen ve skutečné špičce na páteřních linkách, jinak spíš „obsazeno“
const toLevel = (s: number): CrowdLevel => (s < 0.45 ? 1 : s < 1.02 ? 2 : 3);
