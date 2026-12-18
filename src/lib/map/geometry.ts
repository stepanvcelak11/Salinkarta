/** Tvar trasy po skutečné síti (koleje, silnice, chodníky) z /api/geometry – s mezipamětí. */
import type { LatLon, Mode } from "../types";

export type GeomProfile = "walk" | "tram" | "road";

export const profileFor = (mode: Mode): GeomProfile => (mode === "tram" ? "tram" : "road");

const cache = new Map<string, Promise<LatLon[] | null>>();

/** Výpočet tras v telefonu – přednačíst, dokud je signál (stejný import = stejný soubor v mezipaměti). */
export const loadLocalGeometry = () => import("./localGeometry");

/** Bez signálu (server neodpoví): spočítat trasu v telefonu z uložených dlaždic mapy. */
const local = (profile: GeomProfile, pts: LatLon[]) => loadLocalGeometry().then((m) => m.localRoute(profile, pts)).catch(() => null);

export function fetchGeometry(profile: GeomProfile, pts: LatLon[]): Promise<LatLon[] | null> {
  if (pts.length < 2) return Promise.resolve(null);
  const q = pts.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(";");
  const key = `${profile}|${q}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = fetch(`/api/geometry?p=${profile}&pts=${encodeURIComponent(q)}`)
      .then(async (r) => {
        if (!r.ok) return local(profile, pts);
        const b = (await r.json()) as { path: [number, number][]; matched: number };
        if (b.matched <= 0) return null;
        const path = b.path.map(([lat, lon]) => ({ lat, lon }));
        // pěší trasa: dlaždice kolem ní do telefonu, ať jde přepočítat i bez signálu
        if (profile === "walk") loadLocalGeometry().then((m) => m.warmTiles(path)).catch(() => {});
        return path;
      })
      .catch(() => local(profile, pts));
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
