/** Styl cestování – ovlivňuje minimální čas na přestup a „cenu“ přestupu při výběru spojů. */
export const TRAVEL_STYLES = ["comfort", "balanced", "rush"] as const;
export type TravelStyle = (typeof TRAVEL_STYLES)[number];

export interface TravelStyleParams {
  label: string;
  hint: string;
  /** minimální čas na přestup (min) */
  transferMin: number;
  /** přestup se vyplatí, jen pokud ušetří víc než tolik minut */
  transferPenaltyMin: number;
  /** násobek času docházky mezi nástupišti (spěch = rychlá chůze) */
  transferWalkFactor: number;
  /** rezerva navíc k docházce (min) */
  transferBufferMin: number;
}

export const TRAVEL_STYLE_PARAMS: Record<TravelStyle, TravelStyleParams> = {
  comfort: { label: "V pohodě", hint: "Na přestup docházka + 2 min rezerva (aspoň 4 min), přestupuješ jen když to výrazně ušetří čas.", transferMin: 4, transferPenaltyMin: 8, transferWalkFactor: 1, transferBufferMin: 2 },
  balanced: { label: "Vyváženě", hint: "Na přestup normální docházka mezi nástupišti (aspoň 2 min), přestup jen když se vyplatí.", transferMin: 2, transferPenaltyMin: 3, transferWalkFactor: 1, transferBufferMin: 0 },
  rush: { label: "Spěchám", hint: "Rychlá chůze mezi nástupišti (aspoň 1 min), hledám nejrychlejší příjezd.", transferMin: 1, transferPenaltyMin: 0, transferWalkFactor: 0.75, transferBufferMin: 0 },
};

export function isTravelStyle(v: unknown): v is TravelStyle {
  return typeof v === "string" && (TRAVEL_STYLES as readonly string[]).includes(v);
}
