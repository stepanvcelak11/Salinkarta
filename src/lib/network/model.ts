import type { DataSource, Mode, Platform, Stop } from "../types";
import type { DayType } from "../time";

/** Vzor trasy – posloupnost zastávek se shodnými jízdními dobami. */
export interface Pattern {
  id: string;
  line: string;
  mode: Mode;
  night: boolean;
  headsign: string;
  /** indexy do NetworkData.stops */
  stops: number[];
  /** minuty od výjezdu spoje k odjezdu z dané zastávky */
  offsets: number[];
  /** index do NetworkData.platforms pro každou pozici (-1 = neznámé) */
  platforms: number[];
  /** výjezdy z první zastávky v minutách od půlnoci provozního dne (mohou přesáhnout 1440) */
  times: Record<DayType, number[]>;
  /**
   * Přesný kalendář: dvojice [bitová maska dní od NetworkData.datedStart, výjezdy].
   * Bit i = spoj jede v den datedStart + i. Když chybí nebo je datum mimo rozsah, použije se `times`.
   */
  dated?: [number, number[]][];
}

export interface NetworkData {
  source: DataSource;
  generatedAt: string;
  /** odkud data pocházejí (např. URL feedu) */
  origin: string;
  stops: Stop[];
  platforms: Platform[];
  patterns: Pattern[];
  /** oficiální minimální časy přestupu IDS JMK: ploché trojice [z nástupiště, na nástupiště, minuty] */
  transfers?: number[];
  /** první den přesného kalendáře (YYYY-MM-DD, pražské datum) */
  datedStart?: string;
  /** počet dní přesného kalendáře (max. 30) */
  datedDays?: number;
}

export function isNightLine(line: string): boolean {
  return /^N\d+/i.test(line);
}

/** Trolejbus v Brně: route_type 11/800, případně linky 24–39 označené v GTFS jako bus. */
export function modeFromRouteType(routeType: number, shortName: string): Mode | null {
  if (routeType === 0 || routeType === 900 || (routeType >= 900 && routeType < 1000)) return "tram";
  if (routeType === 11 || routeType === 800) return "trolleybus";
  if (routeType === 3 || (routeType >= 700 && routeType < 800)) {
    const n = Number(shortName);
    if (Number.isInteger(n) && n >= 24 && n <= 39) return "trolleybus";
    return "bus";
  }
  return null;
}
