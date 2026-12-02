/**
 * Návyky: kam a kdy uživatel jezdí. Úvodní obrazovka podle nich dá nahoru cíl, který teď
 * nejspíš chce (vlastní pravidla „ve všední dny 7–9 Práce“ mají přednost před naučeným).
 * Vše jen v tomto zařízení.
 */
import type { Destination } from "./settings";
import { pragueParts } from "./time";
import { dayPeriod } from "./timeContext";

const KEY = "brnogo.usage.v1";
const MAX = 400;

type Pick = [id: string, at: number];

function load(): Pick[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? (raw.filter((x) => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "number") as Pick[]) : [];
  } catch {
    return [];
  }
}

/** Uloží, že uživatel teď otevřel spoje do cíle. */
export function logPick(id: string, at = Date.now()) {
  const list = load();
  // dvojklik / znovuotevření do 10 min se nepočítá dvakrát
  if (list.some(([i, t]) => i === id && at - t < 10 * 60_000)) return;
  list.push([id, at]);
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch {
    /* plné úložiště */
  }
}

export function clearHabits() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nic */
  }
}

const weekend = (wd: number) => wd === 0 || wd === 6;

/** Platí teď vlastní pravidlo cíle? (i přes půlnoc, např. 22:00–02:00) */
export function ruleMatches(rule: Destination["when"][number], weekday: number, minute: number): boolean {
  const inRange = rule.from <= rule.to ? minute >= rule.from && minute < rule.to : minute >= rule.from || minute < rule.to;
  if (!inRange) return false;
  // po půlnoci u pravidla přes půlnoc patří k předchozímu dni
  const day = rule.from > rule.to && minute < rule.to ? (weekday + 6) % 7 : weekday;
  return rule.days.length === 0 || rule.days.includes(day);
}

export interface SmartOrder {
  ordered: Destination[];
  promotedId: string | null;
  /** proč je cíl nahoře (krátce pro štítek) */
  reason: "rule" | "learned" | "role" | null;
}

/** Skóre cílů z historie: podobná denní doba (±75 min) a stejný typ dne, novější víc. */
export function learnedScores(picks: Pick[], now: number): Map<string, number> {
  const p = pragueParts(now);
  const minute = p.hour * 60 + p.minute;
  const we = weekend(p.weekday);
  const scores = new Map<string, number>();
  for (const [id, at] of picks) {
    const q = pragueParts(at);
    if (weekend(q.weekday) !== we) continue;
    let d = Math.abs(q.hour * 60 + q.minute - minute);
    d = Math.min(d, 1440 - d);
    if (d > 75) continue;
    const age = (now - at) / 86_400_000;
    const w = Math.exp(-age / 30) * (1 - d / 150);
    scores.set(id, (scores.get(id) ?? 0) + w);
  }
  return scores;
}

export function smartOrder(destinations: Destination[], now: number, learn: boolean): SmartOrder {
  const sorted = [...destinations].sort((a, b) => a.priority - b.priority);
  const p = pragueParts(now);
  const minute = p.hour * 60 + p.minute;
  const promote = (d: Destination | undefined, reason: SmartOrder["reason"]): SmartOrder | null =>
    d ? { ordered: [d, ...sorted.filter((x) => x.id !== d.id)], promotedId: d.id, reason } : null;

  // 1) vlastní pravidlo
  const byRule = sorted.find((d) => d.when?.some((r) => ruleMatches(r, p.weekday, minute)));
  const r1 = promote(byRule, "rule");
  if (r1) return r1;

  // 2) naučené (aspoň ~3 podobné jízdy a jasně víc než druhý cíl)
  if (learn && typeof localStorage !== "undefined") {
    const scores = learnedScores(load(), now);
    const ranked = sorted.map((d) => ({ d, s: scores.get(d.id) ?? 0 })).sort((a, b) => b.s - a.s);
    if (ranked[0] && ranked[0].s >= 2.2 && ranked[0].s >= 1.6 * (ranked[1]?.s ?? 0)) {
      const r2 = promote(ranked[0].d, "learned");
      if (r2) return r2;
    }
  }

  // 3) výchozí: ráno práce, odpoledne domů
  const period = dayPeriod(minute);
  const role = period === "morning" ? "work" : period === "afternoon" ? "home" : null;
  const r3 = role ? promote(sorted.find((d) => d.role === role), "role") : null;
  return r3 ?? { ordered: sorted, promotedId: null, reason: null };
}

/** Kolik jízd do cíle je v historii (pro přehled v Nastavení). */
export function pickCounts(): Map<string, number> {
  const m = new Map<string, number>();
  for (const [id] of load()) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
}
