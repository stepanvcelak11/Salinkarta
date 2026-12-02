/** Rychlé dohledání názvu zastávky podle čísla KORDIS (z živých poloh vozů). */
import type { Stop } from "./types";

let byU = new Map<number, string>();

export function setStopNames(stops: Stop[]) {
  const m = new Map<number, string>();
  for (const s of stops) for (const u of s.u ?? []) m.set(u, s.name);
  if (m.size) byU = m;
}

export const stopNameByU = (u: number | null | undefined): string | null => (u == null ? null : (byU.get(u) ?? null));
