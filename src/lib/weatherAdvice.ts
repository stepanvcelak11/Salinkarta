import type { Connection, Weather } from "./types";

export type BadWeather = { kind: "rain" | "snow" | "storm" | "cold" | "heat"; label: string; icon: string } | null;

// kódy počasí WMO (Open-Meteo)
const RAIN = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const STORM = new Set([95, 96, 99]);

/** Je venku počasí, kdy se vyplatí co nejmíň chodit? */
export function badWeather(w: Weather | null | undefined): BadWeather {
  if (!w) return null;
  if (STORM.has(w.weatherCode)) return { kind: "storm", label: "Bouřka", icon: "⛈️" };
  if (SNOW.has(w.weatherCode)) return { kind: "snow", label: "Sněží", icon: "🌨️" };
  if (RAIN.has(w.weatherCode) || w.precipitationMm >= 0.3) return { kind: "rain", label: "Prší", icon: "☔" };
  if (w.temperatureC <= -6) return { kind: "cold", label: "Mrzne", icon: "🥶" };
  if (w.temperatureC >= 31) return { kind: "heat", label: "Vedro", icon: "🥵" };
  return null;
}

/** Minuty venku: chůze na zastávku, při přestupech a do cíle. */
export function outdoorMinutes(c: Connection, walkMin: number): number {
  const transfers = c.legs.slice(1).reduce((s, l) => s + (l.transferWalkMin ?? 0), 0);
  return (c.originWalkMin ?? walkMin) + transfers + c.walkToTargetMin;
}

/**
 * Spoj s nejmenší chůzí, pokud ušetří aspoň 2 min venku a do cíle dorazí nejvýš o 8 min později
 * než nejrychlejší spoj.
 */
export function leastWalking(list: Connection[], walkMin: number): { id: string; savedMin: number; laterMin: number } | null {
  if (list.length < 2) return null;
  const fastest = list.reduce((a, b) => (b.arrival < a.arrival ? b : a));
  const best = list.reduce((a, b) => (outdoorMinutes(b, walkMin) < outdoorMinutes(a, walkMin) ? b : a));
  const saved = outdoorMinutes(fastest, walkMin) - outdoorMinutes(best, walkMin);
  const later = (best.arrival - fastest.arrival) / 60_000;
  if (best.id === fastest.id || saved < 2 || later > 8) return null;
  return { id: best.id, savedMin: Math.round(saved), laterMin: Math.max(0, Math.round(later)) };
}
