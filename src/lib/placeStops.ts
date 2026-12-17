/**
 * Zastávky uložené u místa (Domov: třeba šalina i autobus). Když u takového místa jsi,
 * hledá se ze všech jeho zastávek najednou – i z té, která je dál než běžné okolí.
 */
import { haversine } from "./geo";
import type { Destination } from "./settings";
import type { LatLon } from "./types";

/** do jaké vzdálenosti od uloženého místa „jsi u něj“ */
const AT_PLACE_M = 300;

export function stopsOfPlaceAt(destinations: Destination[], pos: LatLon | null): string[] {
  if (!pos) return [];
  let best: { d: number; ids: string[] } | null = null;
  for (const dest of destinations) {
    if (!dest.stops.length) continue;
    const d = haversine(dest, pos);
    if (d <= AT_PLACE_M && (!best || d < best.d)) best = { d, ids: dest.stops.map((s) => s.id) };
  }
  return best?.ids ?? [];
}
