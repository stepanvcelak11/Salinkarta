/**
 * Spolehlivost spojů z vlastní historie: telefon si pamatuje, s jakým zpožděním konkrétní
 * spoj (linka + nástupní zastávka + čas odjezdu) opravdu přijel, a pak ukáže „obvykle +3 min“.
 * Vše jen v tomto zařízení.
 */
import type { Leg } from "./types";

const KEY = "brnogo.delays.v1";
const MAX_KEYS = 600;
const KEEP_DAYS = 70;

/** linka|zastávka|minuta dne|typ dne → { den (YYYY-MM-DD): zpoždění v min } */
type Store = Record<string, Record<string, number>>;

let cache: Store | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function load(): Store {
  if (cache) return cache;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    cache = raw ? (JSON.parse(raw) as Store) : {};
  } catch {
    cache = {};
  }
  return cache!;
}

function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const s = load();
    const cutoff = dayStr(Date.now() - KEEP_DAYS * 86_400_000);
    for (const k of Object.keys(s)) {
      for (const d of Object.keys(s[k])) if (d < cutoff) delete s[k][d];
      if (!Object.keys(s[k]).length) delete s[k];
    }
    const keys = Object.keys(s);
    if (keys.length > MAX_KEYS) {
      // vyhoď spoje s nejstarším posledním záznamem
      keys
        .map((k) => [k, Object.keys(s[k]).sort().pop() ?? ""] as const)
        .sort((a, b) => a[1].localeCompare(b[1]))
        .slice(0, keys.length - MAX_KEYS)
        .forEach(([k]) => delete s[k]);
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* plné úložiště */
    }
  }, 2000);
}

const pragueParts = (ms: number) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), wd: p.weekday as string };
};
const dayStr = (ms: number) => pragueParts(ms).day;
/** pracovní den / sobota / neděle – provoz se liší */
const dayType = (wd: string) => (wd === "Sat" ? "sa" : wd === "Sun" ? "su" : "wd");

const keyOf = (line: string, stopId: string, depMs: number) => {
  const p = pragueParts(depMs);
  return { key: `${line}|${stopId}|${p.min}|${dayType(p.wd)}`, day: p.day, min: p.min, type: dayType(p.wd) };
};

/**
 * Zaznamená zpoždění vozu u nástupní zastávky. Bere se jen živě sledovaný vůz těsně před
 * odjezdem (pak je zpoždění nejblíž skutečnosti); pozdější měření téhož dne přepíše dřívější.
 */
export function observeLeg(leg: Leg, nowMs: number) {
  const v = leg.vehicle;
  if (!v || leg.delayMin === null) return;
  const until = leg.departure - nowMs;
  if (until > 4 * 60_000 || until < -10 * 60_000) return;
  const { key, day } = keyOf(leg.line, leg.fromStopId, leg.departure);
  const s = load();
  const row = (s[key] ??= {});
  if (row[day] === leg.delayMin) return;
  row[day] = Math.max(0, Math.min(30, leg.delayMin));
  persist();
}

export interface Typical {
  /** medián zpoždění (min) */
  median: number;
  /** jak často měl aspoň 2 min zpoždění */
  lateShare: number;
  /** počet dnů s měřením */
  days: number;
}

/** Obvyklé zpoždění spoje (stejná linka, zastávka, typ dne, odjezd ±15 min). Null = málo dat. */
export function typicalDelay(line: string, stopId: string, depMs: number, minDays = 4): Typical | null {
  const s = load();
  const { min, type } = keyOf(line, stopId, depMs);
  const prefix = `${line}|${stopId}|`;
  const byDay = new Map<string, number>();
  for (const k of Object.keys(s)) {
    if (!k.startsWith(prefix)) continue;
    const [, , m, t] = k.split("|");
    if (t !== type || Math.abs(Number(m) - min) > 15) continue;
    // nejbližší spoj daný den (kdyby jich bylo víc v okně)
    for (const [d, delay] of Object.entries(s[k])) if (!byDay.has(d) || Number(m) === min) byDay.set(d, delay);
  }
  if (byDay.size < minDays) return null;
  const vals = [...byDay.values()].sort((a, b) => a - b);
  const mid = vals.length >> 1;
  const median = vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
  return { median: Math.round(median), lateShare: vals.filter((x) => x >= 2).length / vals.length, days: vals.length };
}

export function delayStats(): { connections: number; samples: number } {
  const s = load();
  const keys = Object.keys(s);
  return { connections: keys.length, samples: keys.reduce((n, k) => n + Object.keys(s[k]).length, 0) };
}

export function clearDelays() {
  cache = {};
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nic */
  }
}
