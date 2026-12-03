/**
 * Kalendář „živého města“ ve 3D: kolik je venku aut a lidí podle hodiny, dne v týdnu, svátků,
 * roční doby a adventu (vánoční trhy, ruské kolo a kluziště na Moravském náměstí).
 * Čísla jsou odhad podle běžného průběhu dne ve městě – skutečné počty veřejně nejsou.
 */

/** Velikonoční neděle (gregoriánský kalendář) */
export function easter(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

const FIXED = ["1-1", "5-1", "5-8", "7-5", "7-6", "9-28", "10-28", "11-17", "12-24", "12-25", "12-26"];

/** státní svátek v Česku (vč. Velkého pátku a Velikonočního pondělí) */
export function isHoliday(d: Date): boolean {
  if (FIXED.includes(`${d.getMonth() + 1}-${d.getDate()}`)) return true;
  const e = easter(d.getFullYear());
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - e.getTime()) / 86_400_000);
  return diff === -2 || diff === 1;
}

export type DayType = "work" | "fri" | "sat" | "sun";
export function dayType(d: Date): DayType {
  if (isHoliday(d)) return "sun";
  const w = d.getDay();
  return w === 0 ? "sun" : w === 6 ? "sat" : w === 5 ? "fri" : "work";
}

// průběh dne po hodinách (0–1)
const CARS: Record<DayType, number[]> = {
  work: [0.08, 0.05, 0.04, 0.04, 0.08, 0.25, 0.6, 0.95, 0.85, 0.6, 0.55, 0.58, 0.62, 0.62, 0.7, 0.85, 0.95, 0.9, 0.7, 0.5, 0.38, 0.28, 0.2, 0.12],
  fri: [0.08, 0.05, 0.04, 0.04, 0.08, 0.22, 0.55, 0.9, 0.8, 0.6, 0.58, 0.62, 0.68, 0.72, 0.85, 0.95, 0.95, 0.85, 0.7, 0.55, 0.45, 0.35, 0.26, 0.16],
  sat: [0.14, 0.09, 0.06, 0.05, 0.05, 0.08, 0.15, 0.25, 0.4, 0.55, 0.62, 0.65, 0.62, 0.58, 0.55, 0.55, 0.55, 0.52, 0.45, 0.4, 0.35, 0.3, 0.25, 0.18],
  sun: [0.14, 0.1, 0.07, 0.05, 0.04, 0.05, 0.08, 0.12, 0.2, 0.3, 0.38, 0.42, 0.42, 0.4, 0.42, 0.45, 0.47, 0.45, 0.4, 0.33, 0.26, 0.2, 0.14, 0.1],
};
const PEOPLE: Record<DayType, number[]> = {
  work: [0.05, 0.03, 0.02, 0.02, 0.04, 0.12, 0.35, 0.65, 0.55, 0.45, 0.5, 0.65, 0.8, 0.7, 0.65, 0.78, 0.9, 0.85, 0.72, 0.58, 0.45, 0.33, 0.2, 0.1],
  fri: [0.06, 0.04, 0.02, 0.02, 0.04, 0.11, 0.32, 0.6, 0.52, 0.45, 0.52, 0.68, 0.82, 0.75, 0.72, 0.85, 0.95, 0.92, 0.85, 0.75, 0.65, 0.55, 0.42, 0.26],
  sat: [0.22, 0.15, 0.08, 0.04, 0.03, 0.04, 0.08, 0.15, 0.3, 0.5, 0.68, 0.8, 0.85, 0.85, 0.85, 0.85, 0.82, 0.78, 0.72, 0.65, 0.58, 0.5, 0.4, 0.3],
  sun: [0.25, 0.16, 0.08, 0.04, 0.03, 0.03, 0.05, 0.1, 0.18, 0.3, 0.45, 0.55, 0.58, 0.58, 0.62, 0.65, 0.62, 0.55, 0.45, 0.35, 0.26, 0.18, 0.12, 0.08],
};

const interp = (arr: number[], d: Date) => {
  const h = d.getHours() + d.getMinutes() / 60;
  const i = Math.floor(h), f = h - i;
  return arr[i] * (1 - f) + arr[(i + 1) % 24] * f;
};

/** Advent v Brně: trhy na nám. Svobody, Zelném trhu, Moravském a Dominikánském náměstí. */
export function marketsOn(d: Date): boolean {
  const m = d.getMonth() + 1, day = d.getDate();
  return (m === 11 && day >= 20) || (m === 12 && day <= 23);
}
/** Ruské kolo, kluziště a vánoční strom stojí i po Štědrém dni (do Tří králů). */
export function adventDecorOn(d: Date): boolean {
  const m = d.getMonth() + 1, day = d.getDate();
  return (m === 11 && day >= 20) || m === 12 || (m === 1 && day <= 6);
}
/** stánky / kolo / kluziště mají otevřeno (cca 10–22 h) */
export function attractionsOpen(d: Date): boolean {
  const h = d.getHours();
  return h >= 10 && h < 22;
}

/** podíl aut na silnicích (0–1) */
export function carActivity(d: Date): number {
  let a = interp(CARS[dayType(d)], d);
  // Štědrý den odpoledne a Silvestr večer: města se vyprázdní
  const m = d.getMonth() + 1, day = d.getDate(), h = d.getHours();
  if (m === 12 && day === 24 && h >= 14) a *= 0.35;
  // letní prázdniny: o něco klidnější špičky
  if (m === 7 || m === 8) a *= 0.85;
  return Math.min(1, a);
}

/** podíl chodců v ulicích (0–1, před nádobením mírou centra) */
export function peopleActivity(d: Date): number {
  let a = interp(PEOPLE[dayType(d)], d);
  const m = d.getMonth() + 1, day = d.getDate(), h = d.getHours();
  // advent: trhy táhnou lidi do centra hlavně odpoledne a večer
  if (marketsOn(d) && h >= 15 && h < 22) a *= 1.45;
  if (m === 12 && day === 24 && h >= 14) a *= 0.3;
  if (m === 12 && day === 31 && h >= 20) a *= 1.4;
  // v zimě a v noci méně lidí, v létě večer víc
  if ((m <= 2 || m === 12) && (h < 7 || h >= 21)) a *= 0.75;
  if (m >= 6 && m <= 8 && h >= 18 && h < 23) a *= 1.25;
  return Math.min(1, a);
}

export type Season = "winter" | "spring" | "summer" | "autumn";
export function season(d: Date): Season {
  const m = d.getMonth() + 1;
  return m <= 3 || m === 12 ? "winter" : m <= 5 ? "spring" : m <= 9 ? "summer" : "autumn";
}

/** Kolik lidí chodí do budov / z budov: ráno ven, večer domů, přes den do obchodů a úřadů. */
export function buildingFlow(d: Date): { enter: number; exit: number } {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 6 && h < 9.5) return { enter: 0.35, exit: 0.65 };
  if (h >= 16 && h < 21) return { enter: 0.62, exit: 0.38 };
  return { enter: 0.5, exit: 0.5 };
}
