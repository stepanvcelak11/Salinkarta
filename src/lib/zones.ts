import { pointInPolygon } from "./geo";
import { pragueMinutes, pragueParts } from "./time";
import type { LatLon, ParkingZone, ZoneRule } from "./types";

const DAY_NAMES = ["Ne", "Po", "Út", "St", "Čt", "Pá", "So"];

/** Najde zónu, ve které bod leží (vnitřní zóny A → B → C mají přednost). */
export function findZone(p: LatLon, zones: ParkingZone[]): ParkingZone | null {
  const sorted = [...zones].sort((a, b) => a.code.localeCompare(b.code));
  return sorted.find((z) => pointInPolygon(p, z.rings)) ?? null;
}

export interface ZoneStatus {
  paid: boolean;
  activeRule: ZoneRule | null;
  /** popis režimu („Po–Pá 8:00–18:00“) */
  schedule: string;
  /** od kdy se začne platit (pokud je teď zdarma), např. „zítra 8:00“ */
  nextPaid: string | null;
}

const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

export function describeDays(days: number[]): string {
  const s = [...days].sort((a, b) => a - b);
  if (s.length === 7) return "denně";
  if (s.join() === "1,2,3,4,5") return "Po–Pá";
  if (s.join() === "1,2,3,4,5,6") return "Po–So";
  return s.map((d) => DAY_NAMES[d]).join(", ");
}

export function describeRule(r: ZoneRule): string {
  const time = r.fromMin === 0 && r.toMin >= 1440 ? "nonstop" : `${hm(r.fromMin)}–${hm(r.toMin === 1440 ? 1440 : r.toMin).replace("24:00", "24:00")}`;
  return `${describeDays(r.days)} ${time}`;
}

export function zoneStatus(zone: ParkingZone, nowMs: number): ZoneStatus {
  const p = pragueParts(nowMs);
  const minutes = pragueMinutes(nowMs);
  const active = zone.rules.find((r) => r.days.includes(p.weekday) && minutes >= r.fromMin && minutes < r.toMin) ?? null;
  let nextPaid: string | null = null;
  if (!active) {
    for (let add = 0; add < 8 && !nextPaid; add++) {
      const day = (p.weekday + add) % 7;
      const candidates = zone.rules.filter((r) => r.days.includes(day) && (add > 0 || r.fromMin > minutes)).sort((a, b) => a.fromMin - b.fromMin);
      if (candidates.length) nextPaid = `${add === 0 ? "dnes" : add === 1 ? "zítra" : DAY_NAMES[day]} od ${hm(candidates[0].fromMin)}`;
    }
  }
  return { paid: !!active, activeRule: active, schedule: zone.rules.map(describeRule).join(", "), nextPaid };
}
