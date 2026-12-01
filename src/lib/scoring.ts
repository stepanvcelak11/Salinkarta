import { haversine, walkMinutes } from "./geo";
import type { LatLon, Mode, Stop } from "./types";

export interface ModeWeights {
  tram: number;
  trolleybus: number;
  bus: number;
}

export const DEFAULT_WEIGHTS: ModeWeights = { tram: 1.0, trolleybus: 1.5, bus: 1.8 };

export interface RankedStop {
  stop: Stop;
  distanceM: number;
  effectiveM: number;
  walkMin: number;
  primaryMode: Mode;
}

/** Nejvyšší „třída“ dopravy na zastávce: šalina > trolejbus > autobus. */
export function primaryMode(modes: Mode[]): Mode {
  if (modes.includes("tram")) return "tram";
  if (modes.includes("trolleybus")) return "trolleybus";
  return "bus";
}

export function weightFor(modes: Mode[], w: ModeWeights): number {
  return w[primaryMode(modes)];
}

/**
 * Seřadí zastávky v okruhu podle efektivní vzdálenosti
 * (reálná vzdálenost × váha typu dopravy). Šaliny mají přednost.
 */
export function rankStops(
  stops: Stop[],
  position: LatLon,
  opts: { radiusM: number; weights: ModeWeights; walkSpeedKmh: number; detour: number },
): RankedStop[] {
  const ranked: RankedStop[] = [];
  for (const stop of stops) {
    const distanceM = haversine(position, stop);
    if (distanceM > opts.radiusM) continue;
    ranked.push({
      stop,
      distanceM,
      effectiveM: distanceM * weightFor(stop.modes, opts.weights),
      walkMin: walkMinutes(distanceM, opts.walkSpeedKmh, opts.detour),
      primaryMode: primaryMode(stop.modes),
    });
  }
  ranked.sort((a, b) => a.effectiveM - b.effectiveM || a.distanceM - b.distanceM);
  return ranked;
}

/** Nejbližší zastávky bez ohledu na okruh (záchrana, když v 600 m nic není). */
export function nearestStops(stops: Stop[], position: LatLon, count: number, walkSpeedKmh: number, detour: number): RankedStop[] {
  return stops
    .map((stop) => {
      const distanceM = haversine(position, stop);
      return {
        stop,
        distanceM,
        effectiveM: distanceM,
        walkMin: walkMinutes(distanceM, walkSpeedKmh, detour),
        primaryMode: primaryMode(stop.modes),
      };
    })
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, count);
}
