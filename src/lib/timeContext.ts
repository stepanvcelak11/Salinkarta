import type { Destination } from "./settings";

export type DayPeriod = "morning" | "afternoon" | "other";

/** Ráno 05:00–10:30, odpoledne a večer 14:00–22:30. */
export function dayPeriod(minutesOfDay: number): DayPeriod {
  if (minutesOfDay >= 5 * 60 && minutesOfDay < 10 * 60 + 30) return "morning";
  if (minutesOfDay >= 14 * 60 && minutesOfDay < 22 * 60 + 30) return "afternoon";
  return "other";
}

/** Kontextové řazení cílů: ráno Práce/Škola první, odpoledne Domů první, jinak dle priority uživatele. */
export function orderDestinations(destinations: Destination[], minutesOfDay: number): Destination[] {
  const sorted = [...destinations].sort((a, b) => a.priority - b.priority);
  const period = dayPeriod(minutesOfDay);
  const promote = period === "morning" ? "work" : period === "afternoon" ? "home" : null;
  if (!promote) return sorted;
  const idx = sorted.findIndex((d) => d.role === promote);
  if (idx <= 0) return sorted;
  const [item] = sorted.splice(idx, 1);
  return [item, ...sorted];
}

/** Noční režim tlačítka „Poslední rozjezd“ (21:00–05:00). */
export function isNightTime(minutesOfDay: number): boolean {
  return minutesOfDay >= 21 * 60 || minutesOfDay < 5 * 60;
}
