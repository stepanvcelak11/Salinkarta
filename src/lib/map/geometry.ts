/** Tvar trasy po skutečné síti (koleje, silnice, chodníky) z /api/geometry – s mezipamětí. */
import type { LatLon, Mode } from "../types";

export type GeomProfile = "walk" | "tram" | "road";

export const profileFor = (mode: Mode): GeomProfile => (mode === "tram" ? "tram" : "road");

const cache = new Map<string, Promise<LatLon[] | null>>();

export function fetchGeometry(profile: GeomProfile, pts: LatLon[]): Promise<LatLon[] | null> {
  if (pts.length < 2) return Promise.resolve(null);
  const q = pts.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(";");
  const key = `${profile}|${q}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = fetch(`/api/geometry?p=${profile}&pts=${encodeURIComponent(q)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ path: [number, number][]; matched: number }>) : null))
      .then((b) => (b && b.matched > 0 ? b.path.map(([lat, lon]) => ({ lat, lon })) : null))
      .catch(() => null);
    hit.then((v) => v === null && cache.delete(key));
    cache.set(key, hit);
  }
  return hit;
}

/** Delší pěší úseky (nad ~15 m) má smysl trasovat, kratší nechat rovně. */
export function worthRouting(a: LatLon, b: LatLon): boolean {
  const kx = 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot((b.lon - a.lon) * kx, (b.lat - a.lat) * 111_320) > 15;
}
