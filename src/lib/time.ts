/** Práce s pražským časem nezávisle na časové zóně serveru (Vercel běží v UTC). */

export const TZ = "Europe/Prague";

export type DayType = "wd" | "sat" | "sun";

interface PragueParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = neděle
}

const dtf = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function pragueParts(epochMs: number): PragueParts {
  const parts: Record<string, string> = {};
  for (const p of dtf.formatToParts(new Date(epochMs))) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAYS[parts.weekday] ?? 0,
  };
}

/** Minuty od pražské půlnoci. */
export function pragueMinutes(epochMs: number): number {
  const p = pragueParts(epochMs);
  return p.hour * 60 + p.minute + p.second / 60;
}

/** Offset Prahy vůči UTC v ms pro daný okamžik. */
function pragueOffsetMs(epochMs: number): number {
  const p = pragueParts(epochMs);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

/** Epoch ms pražské půlnoci dne, do kterého spadá daný okamžik (posunutého o dayShift dní). */
export function pragueMidnight(epochMs: number, dayShift = 0): number {
  const p = pragueParts(epochMs);
  const utcMidnight = Date.UTC(p.year, p.month - 1, p.day + dayShift, 0, 0, 0);
  // offset odhadneme v poledne daného dne, aby přechod na letní čas nerozbil výpočet
  const offset = pragueOffsetMs(utcMidnight + 12 * 3600_000);
  return utcMidnight - offset;
}

function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

const FIXED_HOLIDAYS = ["01-01", "05-01", "05-08", "07-05", "07-06", "09-28", "10-28", "11-17", "12-24", "12-25", "12-26"];

/** Státní svátky ČR (vč. Velkého pátku a Velikonočního pondělí). */
export function isCzechHoliday(year: number, month: number, day: number): boolean {
  const key = `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (FIXED_HOLIDAYS.includes(key)) return true;
  const e = easterSunday(year);
  const easter = Date.UTC(year, e.month - 1, e.day);
  const date = Date.UTC(year, month - 1, day);
  const diffDays = Math.round((date - easter) / 86400_000);
  return diffDays === -2 || diffDays === 1;
}

/** Typ provozního dne pro jízdní řád (svátky jezdí jako neděle). */
export function dayTypeFor(epochMs: number): DayType {
  const p = pragueParts(epochMs);
  if (isCzechHoliday(p.year, p.month, p.day)) return "sun";
  if (p.weekday === 0) return "sun";
  if (p.weekday === 6) return "sat";
  return "wd";
}

export function formatClock(epochMs: number): string {
  const p = pragueParts(epochMs);
  return `${p.hour}:${String(p.minute).padStart(2, "0")}`;
}

/** „za 5 min“, „za 1 h 10 min“ */
export function formatIn(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

/** Krátká poznámka o zvláštním provozu v daný den (svátky), jinak null. */
export function serviceNote(epochMs: number): string | null {
  const p = pragueParts(epochMs);
  const md = `${p.month}-${p.day}`;
  if (md === "12-24") return "Štědrý den – jezdí se podle zvláštního jízdního řádu, večer v menších intervalech.";
  if (md === "12-31") return "Silvestr – jezdí se podle zvláštního jízdního řádu.";
  if (isCzechHoliday(p.year, p.month, p.day)) return "Státní svátek – jezdí se podle nedělního jízdního řádu.";
  return null;
}
