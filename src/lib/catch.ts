export type CatchStatus = "relaxed" | "hurry" | "missed";

export interface CatchVerdict {
  status: CatchStatus;
  /** rezerva v celých minutách (může být záporná) */
  reserveMin: number;
  label: string;
}

/**
 * „Stíhám to?“ – porovná čas do odjezdu (vč. zpoždění) s odhadem času chůze.
 * zelená: vyraz do X min (rezerva ≥ 2 min), oranžová: vyraz hned (0–2 min), šedá: nestihneš.
 */
export function catchVerdict(departureMs: number, delayMin: number | null, walkMin: number, nowMs: number): CatchVerdict {
  const effectiveDeparture = departureMs + Math.max(0, delayMin ?? 0) * 60_000;
  const untilDepartureMin = (effectiveDeparture - nowMs) / 60_000;
  const reserve = untilDepartureMin - walkMin;
  const reserveMin = Math.floor(reserve);
  if (untilDepartureMin < walkMin) {
    return { status: "missed", reserveMin, label: "Nestihneš" };
  }
  if (reserve >= 2) {
    return { status: "relaxed", reserveMin, label: `Vyraz do ${reserveMin} min` };
  }
  return { status: "hurry", reserveMin, label: "Vyraz hned!" };
}
