/**
 * Předpočítá tvar všech linek MHD po skutečné síti (koleje / silnice z dat mapy):
 * každý úsek mezi dvěma po sobě jdoucími nástupišti se protrasuje jednou.
 *   data/line-geometry.json – úseky pro server (/api/geometry je vrací bez počítání)
 *   public/map/linky.json    – síť linek pro vrstvu v mapě (šaliny červeně, trolejbusy zeleně, autobusy žlutě)
 * Spuštění: npx tsx scripts/build-lines.ts  (potřebuje síť, čte dlaždice z PMTiles)
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { NetworkData } from "../src/lib/network/model";
import { routePair, type Profile } from "../src/lib/server/geomRouter";
import type { LatLon, Mode } from "../src/lib/types";

const data = JSON.parse(readFileSync("data/network.gtfs.json", "utf8")) as NetworkData;
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const key = (p: LatLon) => `${r5(p.lat).toFixed(5)},${r5(p.lon).toFixed(5)}`;

interface Seg { profile: Profile; mode: Mode; a: LatLon; b: LatLon; lines: Set<string> }
const segs = new Map<string, Seg>();
for (const pat of data.patterns) {
  if (pat.night) continue;
  const pts = pat.stops.map((si, i) => {
    const pl = pat.platforms[i] >= 0 ? data.platforms[pat.platforms[i]] : null;
    return pl && !pl.approximate ? { lat: pl.lat, lon: pl.lon } : { lat: data.stops[si].lat, lon: data.stops[si].lon };
  });
  const profile: Profile = pat.mode === "tram" ? "tram" : "road";
  for (let i = 1; i < pts.length; i++) {
    const k = `${profile}|${pat.mode}|${key(pts[i - 1])}|${key(pts[i])}`;
    let s = segs.get(k);
    if (!s) segs.set(k, (s = { profile, mode: pat.mode, a: pts[i - 1], b: pts[i], lines: new Set() }));
    s.lines.add(pat.line);
  }
}
console.log("úseků:", segs.size);
if (process.argv.includes("--count")) process.exit(0);

/** Douglas–Peucker v metrech. */
function simplify(p: LatLon[], tol: number): LatLon[] {
  if (p.length < 3) return p;
  const kx = 111320 * Math.cos((p[0].lat * Math.PI) / 180);
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack: [number, number][] = [[0, p.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    const ax = p[lo].lon * kx, ay = p[lo].lat * 111320, bx = p[hi].lon * kx, by = p[hi].lat * 111320;
    let best = -1, bd = tol;
    for (let i = lo + 1; i < hi; i++) {
      const x = p[i].lon * kx, y = p[i].lat * 111320;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      const d = Math.hypot(ax + t * dx - x, ay + t * dy - y);
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([lo, best], [best, hi]); }
  }
  return p.filter((_, i) => keep[i]);
}

(async () => {
  const list = [...segs.entries()];
  const pairs: Record<string, [number, number][]> = {};
  const features: GeoJSON.Feature[] = [];
  let done = 0, ok = 0;
  const t0 = Date.now();
  const worker = async () => {
    for (;;) {
      const item = list.shift();
      if (!item) return;
      const [k, s] = item;
      let path: LatLon[] | null = null;
      try { path = await routePair(s.profile, s.a, s.b, { maxM: 20000, maxTiles: 400 }); } catch { path = null; }
      done++;
      if (path) {
        ok++;
        const simple = simplify(path, 1.5).map((p) => [r5(p.lat), r5(p.lon)] as [number, number]);
        pairs[`${s.profile}|${key(s.a)}|${key(s.b)}`] = simple;
        features.push({ type: "Feature", properties: { m: s.mode === "tram" ? 0 : s.mode === "trolleybus" ? 1 : 2, l: [...s.lines].sort((x, y) => x.localeCompare(y, "cs", { numeric: true })).join(" ") }, geometry: { type: "LineString", coordinates: simple.map(([lat, lon]) => [lon, lat]) } });
      } else {
        features.push({ type: "Feature", properties: { m: s.mode === "tram" ? 0 : s.mode === "trolleybus" ? 1 : 2, l: [...s.lines].join(" "), s: 1 }, geometry: { type: "LineString", coordinates: [[r5(s.a.lon), r5(s.a.lat)], [r5(s.b.lon), r5(s.b.lat)]] } });
      }
      if (done % 250 === 0) console.log(`${done}/${segs.size} ok ${ok} · ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  writeFileSync("data/line-geometry.json", JSON.stringify({ generatedAt: new Date().toISOString(), pairs }));
  writeFileSync("public/map/linky.json", JSON.stringify({ type: "FeatureCollection", features }));
  console.log(`hotovo: ${ok}/${segs.size} úseků po síti, ${Math.round((Date.now() - t0) / 1000)} s`);
})();
