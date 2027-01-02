export type CatchStatus = "relaxed" | "hurry" | "run" | "missed";

export interface CatchVerdict {
  status: CatchStatus;
  /** rezerva v celých minutách (může být záporná) */
  reserveMin: number;
  label: string;
}

/**
 * Minuty, jak se ukazují v aplikaci („za 7 min“, „~8 min na zastávku“). Verdikt se počítá
 * ze stejných zaokrouhlených čísel, aby si štítek a zobrazené minuty nikdy neodporovaly
 * (dřív „za 7 min“ + „~8 min na zastávku“ jednou dalo „Vyraz hned!“ a jindy „Nestihneš“).
 */
export const shownMinutes = (min: number) => Math.max(0, Math.round(min));
export const shownWalkMinutes = (walkMin: number) => Math.max(1, Math.round(walkMin));

/** do jaké vzdálenosti (m) od zastávky už „stojíš na zastávce“ (GPS ve městě kolísá o desítky metrů) */
export const AT_STOP_M = 70;
/** chůze, pod kterou už jsi na zastávce – nepíše se „vyraz“, ale kdy vůz přijede */
export const atStopWalk = (walkMin: number) => walkMin < 0.6;

/** „za 1 min je tu“, „za 6 min“, „přijíždí“ – pro toho, kdo už na zastávce čeká */
export function arrivesLabel(untilMin: number): string {
  if (untilMin < 0.5) return "Je tu – nastup!";
  const m = shownMinutes(untilMin);
  return m <= 1 ? "Za minutu je tu" : `Je tu za ${m} min`;
}

/**
 * „Stíhám to?“ – porovná čas do odjezdu (vč. zpoždění) s odhadem času chůze.
 * zelená: vyraz do X min (rezerva ≥ 2 min), oranžová: vyraz hned (0–1 min),
 * červená: chybí minuta – jen poklusem, šedá: nestihneš.
 */
export function catchVerdict(departureMs: number, delayMin: number | null, walkMin: number, nowMs: number, moving = false): CatchVerdict {
  const effectiveDeparture = departureMs + Math.max(0, delayMin ?? 0) * 60_000;
  const untilRaw = (effectiveDeparture - nowMs) / 60_000;
  const reserveMin = (untilRaw < 0 ? Math.floor(untilRaw) : shownMinutes(untilRaw)) - shownWalkMinutes(walkMin);
  // stojíš na zastávce (nebo kousek od ní) a vůz právě odjíždí / má odjet před chvílí –
  // šaliny často jedou o chvilku později, tak ho nabídni („Nestihneš“ by tě zbytečně odradilo)
  if (walkMin <= 1.5 && untilRaw >= -1.5 && untilRaw < 2) return { status: "run", reserveMin, label: atStopWalk(walkMin) && untilRaw >= 0.5 ? arrivesLabel(untilRaw) : "Odjíždí – naskoč!" };
  // už čekáš na zastávce: žádné „vyraz“, jen kdy to přijede
  if (atStopWalk(walkMin) && untilRaw >= 0) return { status: "relaxed", reserveMin: shownMinutes(untilRaw), label: arrivesLabel(untilRaw) };
  // už jdeš (GPS ukazuje pohyb): „vyraz“ by mátlo – stačí, jestli to stíháš
  if (reserveMin >= 2) return { status: "relaxed", reserveMin, label: moving ? `Stíháš · rezerva ${reserveMin} min` : `Vyraz do ${reserveMin} min` };
  if (reserveMin >= 0) return { status: "hurry", reserveMin, label: moving ? "Přidej do kroku" : "Vyraz hned!" };
  if (reserveMin === -1) return { status: "run", reserveMin, label: "Jen poklusem" };
  return { status: "missed", reserveMin, label: "Nestihneš" };
}

/** Půjde to stihnout (i poklusem)? */
export const catchable = (v: CatchVerdict) => v.status !== "missed";

/**
 * Zpoždění úseku v minutách: hlášené zpoždění konkrétního vozu (když ho známe), jinak odhad
 * z ostatních vozů linky. Vlastní odhad příjezdu z polohy je hrubší než údaj dispečinku.
 */
export function legDelay(leg: { delayMin: number | null; vehicle?: { delayMin: number } | null }): number | null {
  return leg.vehicle ? leg.vehicle.delayMin : leg.delayMin;
}

/**
 * Zpoždění, se kterým se smí počítat při „kdy vyrazit“: jen hlášené zpoždění přímo mého vozu
 * a o minutu menší (vůz ho může dohnat). Odhad z ostatních vozů linky se nepočítá – kdyby
 * nesedělo, ujelo by ti to.
 */
export function leaveDelay(leg: { delayMin: number | null; vehicle?: { delayMin: number } | null }): number {
  return leg.vehicle ? Math.max(0, leg.vehicle.delayMin - 1) : 0;
}
