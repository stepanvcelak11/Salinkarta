import type { LatLon } from "./types";

const R = 6371008.8;
const toRad = (d: number) => (d * Math.PI) / 180;

/** Vzdálenost dvou bodů po povrchu Země (Haversine) v metrech. */
export function haversine(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export const WALK_SPEED_KMH = 4.8;
export const URBAN_DETOUR = 1.25;

/** Odhad času chůze v minutách (vzdušná čára × koeficient zástavby). */
export function walkMinutes(distanceM: number, speedKmh = WALK_SPEED_KMH, detour = URBAN_DETOUR): number {
  const metersPerMin = (speedKmh * 1000) / 60;
  return (distanceM * detour) / metersPerMin;
}

/** Ray-casting test bodu v polygonu. Prstenec je pole [lon, lat]. */
export function pointInRing(p: LatLon, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Bod je v polygonu, pokud je v sudém počtu prstenců (podporuje díry). */
export function pointInPolygon(p: LatLon, rings: [number, number][][]): boolean {
  let count = 0;
  for (const ring of rings) if (pointInRing(p, ring)) count++;
  return count % 2 === 1;
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

/** Hrubý obdélník Brna a nejbližšího okolí. */
export const BRNO_BBOX = { minLat: 49.08, maxLat: 49.32, minLon: 16.42, maxLon: 16.78 };

export function inBrno(p: LatLon): boolean {
  return p.lat >= BRNO_BBOX.minLat && p.lat <= BRNO_BBOX.maxLat && p.lon >= BRNO_BBOX.minLon && p.lon <= BRNO_BBOX.maxLon;
}
