/**
 * Poloha slunce nad Brnem. 3D pohled se řídí skutečnou denní dobou (ne světlým/tmavým
 * motivem aplikace), aby domy, ulice, auta i obloha měly stejné světlo.
 */
import { ANCHOR } from "./local";
import type { MapVariant } from "./style";

/** výška a azimut slunce (rad, azimut od severu po směru hodin) – přibližný výpočet NOAA */
export function sunPosition(d: Date, lat: number, lon: number): { alt: number; az: number } {
  const rad = Math.PI / 180;
  const day = d.getTime() / 86_400_000 - 10_957.5; // dny od J2000
  const g = (357.529 + 0.98560028 * day) * rad;
  const q = 280.459 + 0.98564736 * day;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * day) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * day) % 24;
  const ha = ((gmst * 15 + lon) * rad - ra);
  const phi = lat * rad;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { alt: alt / rad, az: (az + 2 * Math.PI) % (2 * Math.PI) };
}


/** paleta 3D scény podle slunce: od soumraku (slunce pod −3°) noční, jinak denní */
export function sceneVariant(d = new Date()): MapVariant {
  return sunPosition(d, ANCHOR.lat, ANCHOR.lon).alt > -3 ? "den" : "noc";
}
