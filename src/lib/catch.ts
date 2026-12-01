export type CatchStatus = "relaxed" | "hurry" | "missed";

export interface CatchVerdict {
  status: CatchStatus;
  /** rezerva v celých minutách (může být záporná) */
  reserveMin: number;
  label: string;
}

/**
 * „Stíhám to?“ – porovná čas do odjezdu (vč. zpoždění) s časem chůze.
 * zelená: rezerva ≥ 2 min, oranžová: 0–2 min, šedá: nestíháš.
 */
export function catchVerdict(departureMs: number, delayMin: number | null, walkMin: number, nowMs: number): CatchVerdict {
  const effectiveDeparture = departureMs + Math.max(0, delayMin ?? 0) * 60_000;
  const untilDepartureMin = (effectiveDeparture - nowMs) / 60_000;
  const reserve = untilDepartureMin - walkMin;
  const reserveMin = Math.floor(reserve);
  if (untilDepartureMin < walkMin) {
    return { status: "missed", reserveMin, label: "Nestíháš" };
  }
  if (reserve >= 2) {
    return { status: "relaxed", reserveMin, label: `V klidu • rezerva ${reserveMin} min` };
  }
  return { status: "hurry", reserveMin, label: `Přidej do kroku! • rezerva ${Math.max(0, reserveMin)} min` };
}
