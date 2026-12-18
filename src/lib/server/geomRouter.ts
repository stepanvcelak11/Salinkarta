/**
 * Serverová strana tras po síti: dlaždice ze souboru PMTiles + předpočítané úseky linek.
 * Samotný výpočet je v lib/map/netRouter (stejný kód běží offline i v telefonu).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { LatLon } from "../types";
import { configureNetRouter, type Profile } from "../map/netRouter";
import { pmtiles } from "./tiles";

const M = 111_320;

export { despike, routeChain, routePair, snapEnds, type Profile } from "../map/netRouter";

/** Předpočítané úseky linek (scripts/build-lines.ts) – jízdy MHD se pak nemusí počítat. */
interface PrebuiltSeg { profile: string; a: LatLon; b: LatLon; path: [number, number][] }
let prebuilt: Promise<{ exact: Record<string, [number, number][]>; grid: Map<string, PrebuiltSeg[]> }> | null = null;
const CELL_DEG = 0.0003; // ~33 m na šířku
const cellOf = (p: LatLon) => `${Math.floor(p.lat / CELL_DEG)},${Math.floor(p.lon / CELL_DEG)}`;
function prebuiltPairs() {
  if (process.env.LINES_FRESH) return Promise.resolve({ exact: {} as Record<string, [number, number][]>, grid: new Map<string, PrebuiltSeg[]>() });
  prebuilt ??= readFile(path.join(process.cwd(), "data", "line-geometry.json"), "utf8")
    .then((t) => (JSON.parse(t) as { pairs: Record<string, [number, number][]> }).pairs)
    .catch(() => ({}) as Record<string, [number, number][]>)
    .then((exact) => {
      // mřížka podle začátku úseku: jízdní řády se přegenerují při každém buildu a souřadnice
      // nástupišť se mezi verzemi občas posunou o metr – úsek se pak najde i bez přesné shody
      const grid = new Map<string, PrebuiltSeg[]>();
      for (const [k, p] of Object.entries(exact)) {
        const [profile, sa, sb] = k.split("|");
        const [alat, alon] = sa.split(",").map(Number);
        const [blat, blon] = sb.split(",").map(Number);
        const seg = { profile, a: { lat: alat, lon: alon }, b: { lat: blat, lon: blon }, path: p };
        const c = cellOf(seg.a);
        const list = grid.get(c);
        if (list) list.push(seg);
        else grid.set(c, [seg]);
      }
      return { exact, grid };
    });
  return prebuilt;
}
const k5 = (p: LatLon) => `${(Math.round(p.lat * 1e5) / 1e5).toFixed(5)},${(Math.round(p.lon * 1e5) / 1e5).toFixed(5)}`;
const distM = (p: LatLon, q: LatLon) => Math.hypot((p.lon - q.lon) * M * Math.cos((p.lat * Math.PI) / 180), (p.lat - q.lat) * M);

/** Předpočítaný úsek: přesná shoda klíče, jinak úsek s oběma konci do 12 m. */
export async function prebuiltPath(profile: Profile, a: LatLon, b: LatLon): Promise<LatLon[] | null> {
  const { exact, grid } = await prebuiltPairs();
  const hit = exact[`${profile}|${k5(a)}|${k5(b)}`];
  if (hit) return hit.map(([lat, lon]) => ({ lat, lon }));
  const la = Math.floor(a.lat / CELL_DEG), lo = Math.floor(a.lon / CELL_DEG);
  let best: PrebuiltSeg | null = null;
  let bd = Infinity;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const s of grid.get(`${la + i},${lo + j}`) ?? []) {
        if (s.profile !== profile) continue;
        const da = distM(a, s.a), db = distM(b, s.b);
        if (da <= 12 && db <= 12 && da + db < bd) (bd = da + db), (best = s);
      }
  if (!best) return null;
  const pts = best.path.map(([lat, lon]) => ({ lat, lon }));
  // konce na skutečná nástupiště
  pts[0] = a;
  pts[pts.length - 1] = b;
  return pts;
}

configureNetRouter({
  tileBytes: async (x, y) => {
    const t = await pmtiles().getZxy(15, x, y);
    return t?.data?.byteLength ? new Uint8Array(t.data) : null;
  },
  prebuilt: (profile, a, b) => prebuiltPath(profile, a, b),
});
