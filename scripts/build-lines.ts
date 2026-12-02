/**
 * Předpočítá tvar všech linek MHD po skutečné síti (koleje / silnice z dat mapy):
 * každý úsek mezi dvěma po sobě jdoucími nástupišti se protrasuje jednou.
 *   data/line-geometry.json – úseky pro server (/api/geometry je vrací bez počítání)
 *   public/map/linky.json    – síť linek pro vrstvu v mapě (šaliny červeně, trolejbusy zeleně, autobusy žlutě)
 * Spuštění: npx tsx scripts/build-lines.ts  (potřebuje síť, čte dlaždice z PMTiles)
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { NetworkData } from "../src/lib/network/model";
import { despike, routePair, snapEnds, type Profile } from "../src/lib/server/geomRouter";
import type { LatLon, Mode } from "../src/lib/types";

const data = JSON.parse(readFileSync("data/network.gtfs.json", "utf8")) as NetworkData;
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const key = (p: LatLon) => `${r5(p.lat).toFixed(5)},${r5(p.lon).toFixed(5)}`;

interface Seg { profile: Profile; mode: Mode; a: LatLon; b: LatLon; lines: Set<string>; sa: number; sb: number }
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
    if (!s) segs.set(k, (s = { profile, mode: pat.mode, a: pts[i - 1], b: pts[i], lines: new Set(), sa: pat.stops[i - 1], sb: pat.stops[i] }));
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
  /** pro mapu: jeden úsek na dvojici stanic a druh dopravy (oba směry dohromady) */
  const merged = new Map<string, { m: number; lines: Set<string>; coords: [number, number][] | null }>();
  const mergeKey = (s: Seg) => `${s.mode}|${Math.min(s.sa, s.sb)}|${Math.max(s.sa, s.sb)}`;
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
      }
      const mk = mergeKey(s);
      let mg = merged.get(mk);
      if (!mg) merged.set(mk, (mg = { m: s.mode === "tram" ? 0 : s.mode === "trolleybus" ? 1 : 2, lines: new Set(), coords: null }));
      s.lines.forEach((l) => mg!.lines.add(l));
      // do mapy jen část po silnici/kolejích – bez přípojky k bodu nástupiště (jinak „háček“ u zastávky)
      const onNet = path ? despike(snapEnds(path)) : null;
      if (onNet && !mg.coords) mg.coords = simplify(onNet, 1.5).map((p) => [r5(p.lon), r5(p.lat)] as [number, number]);
      if (done % 250 === 0) console.log(`${done}/${segs.size} ok ${ok} · ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const features: GeoJSON.Feature[] = [];
  for (const mg of merged.values()) {
    if (!mg.coords || mg.coords.length < 2) continue; // úsek, který nejde po síti, do mapy nekreslíme
    // jednotný směr (na „východ“, u svislých na „sever“): odsazení druhů dopravy vedle sebe
    // pak drží stranu po celé ulici
    const [x0, y0] = mg.coords[0];
    const [x1, y1] = mg.coords[mg.coords.length - 1];
    const dx = (x1 - x0) * Math.cos((y0 * Math.PI) / 180), dy = y1 - y0;
    if (dx < 0 || (Math.abs(dx) < 1e-9 && dy < 0)) mg.coords.reverse();
    features.push({ type: "Feature", properties: { m: mg.m, l: [...mg.lines].sort((x, y) => x.localeCompare(y, "cs", { numeric: true })).join(" · ") }, geometry: { type: "LineString", coordinates: mg.coords } });
  }
  // ---- kontrola všech tras všech linek: návaznost úseků a objížďky ---------------------------
  const geoOf = new Map<string, [number, number][]>(); // mergeKey → souřadnice [lon, lat]
  for (const [mk, mg] of merged) if (mg.coords && mg.coords.length >= 2) geoOf.set(mk, mg.coords);
  const dm = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * 111320 * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * 111320);
  const lenOf = (c: [number, number][]) => c.slice(1).reduce((t, p, i) => t + dm(c[i], p), 0);
  const joins = new Map<string, { m: number; lines: Set<string>; a: LatLon; b: LatLon; profile: Profile }>();
  let gaps = 0, detours = 0, missing = 0;
  const detourList = new Map<string, string>();
  for (const pat of data.patterns) {
    if (pat.night) continue;
    const profile: Profile = pat.mode === "tram" ? "tram" : "road";
    const m = pat.mode === "tram" ? 0 : pat.mode === "trolleybus" ? 1 : 2;
    const at = (i: number): [number, number] => {
      const pl = pat.platforms[i] >= 0 ? data.platforms[pat.platforms[i]] : null;
      const p = pl && !pl.approximate ? pl : data.stops[pat.stops[i]];
      return [p.lon, p.lat];
    };
    let prevEnd: [number, number] | null = null;
    for (let i = 1; i < pat.stops.length; i++) {
      const sa = pat.stops[i - 1], sb = pat.stops[i];
      const mk = `${pat.mode}|${Math.min(sa, sb)}|${Math.max(sa, sb)}`;
      const c0 = geoOf.get(mk);
      if (!c0) {
        missing++;
        prevEnd = null;
        continue;
      }
      // směr pro tento vzor: začátek blíž k nástupišti, odkud se jede
      const A = at(i - 1), B = at(i);
      const c = dm(c0[0], A) + dm(c0[c0.length - 1], B) <= dm(c0[c0.length - 1], A) + dm(c0[0], B) ? c0 : [...c0].reverse();
      if (prevEnd && dm(prevEnd, c[0]) > 6) {
        gaps++;
        const jk = `${pat.mode}|${prevEnd.join()}|${c[0].join()}`;
        const rk = `${pat.mode}|${c[0].join()}|${prevEnd.join()}`;
        const j = joins.get(jk) ?? joins.get(rk);
        if (j) j.lines.add(pat.line);
        else joins.set(jk, { m, lines: new Set([pat.line]), a: { lon: prevEnd[0], lat: prevEnd[1] }, b: { lon: c[0][0], lat: c[0][1] }, profile });
      }
      const straight = dm(A, B);
      const len = lenOf(c);
      if (straight > 150 && len > straight * 2.2 + 150) {
        detours++;
        const dk = `${pat.mode}|${Math.min(sa, sb)}|${Math.max(sa, sb)}`;
        const prev = detourList.get(dk);
        detourList.set(dk, `${prev ? prev.split(":")[0] + "," + pat.line : pat.line}: ${data.stops[sa].name} ↔ ${data.stops[sb].name} (${Math.round(len)} m, vzdušně ~${Math.round(straight)} m)`);
      }
      prevEnd = c[c.length - 1];
    }
  }
  // spojky mezi navazujícími úseky (zastávka na rohu: přijede jednou ulicí, odjede druhou)
  let joinOk = 0;
  for (const j of joins.values()) {
    let path: LatLon[] | null = null;
    try { path = await routePair(j.profile, j.a, j.b, { maxM: 400, maxTiles: 16 }); } catch { path = null; }
    const pts = path && path.length >= 2 ? path : [j.a, j.b];
    const c = pts.map((p) => [r5(p.lon), r5(p.lat)] as [number, number]);
    if (dm(c[0], c[c.length - 1]) > 400) continue;
    if (path) joinOk++;
    features.push({ type: "Feature", properties: { m: j.m, l: [...j.lines].sort((x, y) => x.localeCompare(y, "cs", { numeric: true })).join(" · ") }, geometry: { type: "LineString", coordinates: c } });
  }
  console.log(`kontrola: ${gaps} míst bez návaznosti → ${joins.size} spojek (${joinOk} po síti), ${missing} chybějících úseků, ${detours} podezřelých objížděk`);
  console.log(`různých podezřelých úseků: ${detourList.size}`);
  [...detourList.values()].forEach((d) => console.log("  objížďka?", d));

  writeFileSync("data/line-geometry.json", JSON.stringify({ generatedAt: new Date().toISOString(), pairs }));
  writeFileSync("public/map/linky.json", JSON.stringify({ type: "FeatureCollection", features }));
  console.log(`hotovo: ${ok}/${segs.size} úseků po síti, ${Math.round((Date.now() - t0) / 1000)} s`);
})();
