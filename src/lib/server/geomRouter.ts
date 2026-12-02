/**
 * Trasy po skutečné síti z dat mapy (OpenStreetMap v dlaždicích PMTiles, z15 = plný detail):
 *   • walk – chodníky, pěšiny, přechody, ulice (dálnice ne), schody s mírnou penalizací,
 *   • tram – tramvajové koleje,
 *   • road – silnice pro autobusy a trolejbusy (bez pěšin).
 * Mezi dvěma body hledá nejkratší cestu (A*) v grafu poskládaném z dlaždic kolem nich.
 * Když se cesta nenajde (díra v datech, bod daleko od sítě), vrací null a klient nechá přímku.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import type { LatLon } from "../types";
import { pmtiles } from "./tiles";

export type Profile = "walk" | "tram" | "road";

const Z = 15;
const M = 111_320;

// ---- dlaždice (dekódované čáry silniční vrstvy, LRU v paměti) -------------------------
interface TileLine {
  kind: string;
  detail: string;
  /** most nebo tunel – s ničím pod/nad sebou se nekříží */
  level: boolean;
  /** [lon, lat] */
  pts: [number, number][];
}
const tileCache = new Map<string, Promise<TileLine[]>>();
const TILE_CACHE_MAX = 600;

function tile2lon(x: number) {
  return (x / 2 ** Z) * 360 - 180;
}
function tile2lat(y: number) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** Z;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}
function lon2tile(lon: number) {
  return Math.floor(((lon + 180) / 360) * 2 ** Z);
}
function lat2tile(lat: number) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** Z);
}

/** Ořez lomené čáry na čtverec [0, ext]² (Liang–Barsky po úsecích), vrací souvislé části. */
function clipToTile(pts: [number, number][], ext: number): [number, number][][] {
  const parts: [number, number][][] = [];
  let cur: [number, number][] = [];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1;
    let ok = true;
    for (const [p, q] of [[-dx, x0], [dx, ext - x0], [-dy, y0], [dy, ext - y0]] as const) {
      if (p === 0) {
        if (q < 0) ok = false;
      } else {
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
      }
    }
    if (!ok || t0 > t1) {
      if (cur.length > 1) parts.push(cur);
      cur = [];
      continue;
    }
    const a: [number, number] = [x0 + t0 * dx, y0 + t0 * dy];
    const b: [number, number] = [x0 + t1 * dx, y0 + t1 * dy];
    if (!cur.length) cur.push(a);
    else {
      const l = cur[cur.length - 1];
      if (Math.abs(l[0] - a[0]) > 1e-6 || Math.abs(l[1] - a[1]) > 1e-6) {
        if (cur.length > 1) parts.push(cur);
        cur = [a];
      }
    }
    cur.push(b);
    if (t1 < 1) {
      parts.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) parts.push(cur);
  return parts;
}

async function loadTile(x: number, y: number): Promise<TileLine[]> {
  const key = `${x}/${y}`;
  const hit = tileCache.get(key);
  if (hit) {
    tileCache.delete(key);
    tileCache.set(key, hit);
    return hit;
  }
  const p = (async () => {
    const t = await pmtiles().getZxy(Z, x, y);
    if (!t?.data?.byteLength) return [];
    const vt = new VectorTile(new Pbf(new Uint8Array(t.data)));
    const layer = vt.layers.roads;
    if (!layer) return [];
    const out: TileLine[] = [];
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 2) continue;
      const kind = String(f.properties.kind ?? "");
      const detail = String(f.properties.kind_detail ?? "");
      const level = !!(f.properties.is_bridge || f.properties.is_tunnel || (Number(f.properties.level) || 0) !== 0);
      const ext = f.extent;
      for (const ring of f.loadGeometry()) {
        if (ring.length < 2) continue;
        // ořez přesně na hranu dlaždice: sousední dlaždice pak mají v místě hrany stejný bod
        // (jinak by se ulice přes hranu bez lomového bodu v překryvu rozpadla na dva kusy)
        for (const part of clipToTile(ring.map((pt) => [pt.x, pt.y] as [number, number]), ext)) {
          out.push({ kind, detail, level, pts: part.map(([px, py]) => [tile2lon(x + px / ext), tile2lat(y + py / ext)] as [number, number]) });
        }
      }
    }
    return out;
  })();
  p.catch(() => tileCache.delete(key));
  tileCache.set(key, p);
  if (tileCache.size > TILE_CACHE_MAX) tileCache.delete(tileCache.keys().next().value!);
  return p;
}

// ---- profily ----------------------------------------------------------------------------
/** cenový násobek délky; null = po tomhle se nejde/nejede */
function costFactor(profile: Profile, kind: string, detail: string, relaxed = false): number | null {
  if (profile === "tram") return kind === "rail" && detail === "tram" ? 1 : null;
  if (profile === "road") {
    if (kind === "major_road" || kind === "highway") return 1;
    if (kind === "minor_road") return detail === "service" ? 1.6 : 1.12;
    if (kind === "other") return detail === "busway" ? 0.9 : detail === "living_street" ? 1.3 : null;
    return null;
  }
  // chůze
  if (kind === "rail" || kind === "ferry" || kind === "aerialway") return null;
  // dálnice a rychlostní silnice jen v nouzi (záložní pokus) a draze – lepší než přímka přes domy
  if (kind === "highway") return relaxed && detail !== "motorway" ? 3 : null;
  if (kind === "path") return detail === "steps" ? 1.35 : detail === "track" ? 1.1 : 1;
  if (kind === "minor_road") return 1.05;
  if (kind === "major_road") return detail === "trunk" || detail === "motorway" ? (relaxed ? 2.5 : null) : 1.25;
  if (kind === "other") return detail === "platform" ? 1 : 1.05;
  return null;
}
const SNAP_M: Record<Profile, number> = { walk: 90, tram: 45, road: 60 };

// ---- graf a A* --------------------------------------------------------------------------
interface Graph {
  xy: number[]; // [x0, y0, x1, y1, …] v metrech vůči počátku
  adj: { to: number; w: number }[][];
}

function buildGraph(lines: TileLine[], profile: Profile, lat0: number, lon0: number, relaxed = false): Graph & { segs: [number, number, number][] } {
  const kx = M * Math.cos((lat0 * Math.PI) / 180);
  const xy: number[] = [];
  const adj: { to: number; w: number }[][] = [];
  const grid = new Map<string, number[]>();
  const segs: [number, number, number][] = []; // [a, b, factor]
  const segLevel: boolean[] = [];
  const CELL = 1.2;
  const node = (lon: number, lat: number) => {
    const x = (lon - lon0) * kx;
    const y = (lat - lat0) * M;
    const cx = Math.round(x / CELL), cy = Math.round(y / CELL);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        for (const id of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (Math.hypot(xy[2 * id] - x, xy[2 * id + 1] - y) <= CELL) return id;
      }
    const id = adj.length;
    xy.push(x, y);
    adj.push([]);
    const k = `${cx},${cy}`;
    const cell = grid.get(k);
    if (cell) cell.push(id);
    else grid.set(k, [id]);
    return id;
  };
  for (const ln of lines) {
    const f = costFactor(profile, ln.kind, ln.detail, relaxed);
    if (f === null) continue;
    let prev = node(ln.pts[0][0], ln.pts[0][1]);
    for (let i = 1; i < ln.pts.length; i++) {
      const cur = node(ln.pts[i][0], ln.pts[i][1]);
      if (cur === prev) continue;
      const d = Math.hypot(xy[2 * cur] - xy[2 * prev], xy[2 * cur + 1] - xy[2 * prev + 1]);
      adj[prev].push({ to: cur, w: d * f });
      adj[cur].push({ to: prev, w: d * f });
      segs.push([prev, cur, f]);
      segLevel.push(ln.level);
      prev = cur;
    }
  }
  // zacelení křížení: pěší síť vždy, silnice a koleje taky (mosty a tunely se nekříží)
  healCrossings(xy, adj, segs, segLevel);
  return { xy, adj, segs };
}

/**
 * „Zacelení“ pěší sítě: v datech dlaždic (zjednodušených) se cesty často kříží nebo dobíhají
 * k jiné cestě bez společného bodu – graf by je bral jako nespojené a trasa by šla oklikou.
 * Tady se doplní uzel do každého křížení a konec cesty do 2,5 m od jiné cesty se k ní připojí.
 * Mosty a tunely se s okolím nekříží (lávka nad silnicí ≠ přechod).
 */
function healCrossings(xy: number[], adj: { to: number; w: number }[][], segs: [number, number, number][], segLevel: boolean[]) {
  const C = 25;
  const cells = new Map<string, number[]>();
  segs.forEach(([a, b], i) => {
    const x0 = Math.floor(Math.min(xy[2 * a], xy[2 * b]) / C), x1 = Math.floor(Math.max(xy[2 * a], xy[2 * b]) / C);
    const y0 = Math.floor(Math.min(xy[2 * a + 1], xy[2 * b + 1]) / C), y1 = Math.floor(Math.max(xy[2 * a + 1], xy[2 * b + 1]) / C);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const k = `${x},${y}`;
        const c = cells.get(k);
        if (c) c.push(i);
        else cells.set(k, [i]);
      }
  });
  const link = (px: number, py: number, ends: [number, number, number][]) => {
    const id = adj.length;
    xy.push(px, py);
    adj.push([]);
    for (const [n, , f] of ends) {
      const w = Math.hypot(xy[2 * n] - px, xy[2 * n + 1] - py) * f + 0.5;
      adj[id].push({ to: n, w });
      adj[n].push({ to: id, w });
    }
  };
  const done = new Set<number>();
  for (const list of cells.values()) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const si = list[i], sj = list[j];
        const pk = si < sj ? si * 1e6 + sj : sj * 1e6 + si;
        if (done.has(pk)) continue;
        done.add(pk);
        if (segLevel[si] || segLevel[sj]) continue;
        const [a, b, fa] = segs[si];
        const [c, d, fc] = segs[sj];
        if (a === c || a === d || b === c || b === d) continue;
        const ax = xy[2 * a], ay = xy[2 * a + 1], bx = xy[2 * b], by = xy[2 * b + 1];
        const cx = xy[2 * c], cy = xy[2 * c + 1], dx = xy[2 * d], dy = xy[2 * d + 1];
        const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
        const den = rx * sy - ry * sx;
        if (Math.abs(den) > 1e-9) {
          const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
          const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
          if (t > 0 && t < 1 && u > 0 && u < 1) {
            link(ax + t * rx, ay + t * ry, [[a, 0, fa], [b, 0, fa], [c, 0, fc], [d, 0, fc]]);
            continue;
          }
        }
        // konec jedné cesty těsně u druhé (T-křižovatka bez společného bodu)
        for (const [e, sa, sb, f] of [[a, c, d, fc], [b, c, d, fc], [c, a, b, fa], [d, a, b, fa]] as const) {
          if (adj[e].length > 1) continue; // není konec cesty
          const ex = xy[2 * e], ey = xy[2 * e + 1];
          const qx = xy[2 * sa], qy = xy[2 * sa + 1], wx = xy[2 * sb] - qx, wy = xy[2 * sb + 1] - qy;
          const l2 = wx * wx + wy * wy;
          if (!l2) continue;
          const t = Math.max(0, Math.min(1, ((ex - qx) * wx + (ey - qy) * wy) / l2));
          const px = qx + t * wx, py = qy + t * wy;
          if (Math.hypot(px - ex, py - ey) <= 2.5) link(px, py, [[e, 0, 1], [sa, 0, f], [sb, 0, f]]);
        }
      }
  }
}

/**
 * Napojí bod na síť: vloží virtuální uzel v místě bodu a spojí ho s několika nejbližšími úseky
 * (různé ulice/koleje). Přípojka stojí 3× vzdálenost, takže vyhraje nejbližší úsek, ze kterého
 * vede rozumná cesta – a ne slepá vedlejší ulička, která jen náhodou leží o metr blíž.
 */
function snap(g: Graph & { segs: [number, number, number][] }, x: number, y: number, maxM: number): number | null {
  const cands: { d: number; s: [number, number, number]; px: number; py: number }[] = [];
  for (const s of g.segs) {
    const ax = g.xy[2 * s[0]], ay = g.xy[2 * s[0] + 1], bx = g.xy[2 * s[1]], by = g.xy[2 * s[1] + 1];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const px = ax + t * dx, py = ay + t * dy;
    const d = Math.hypot(px - x, py - y);
    if (d <= maxM) cands.push({ d, s, px, py });
  }
  if (!cands.length) return null;
  cands.sort((p, q) => p.d - q.d);
  const dMin = cands[0].d;
  const id = g.adj.length;
  g.xy.push(x, y);
  g.adj.push([]);
  for (const c of cands.filter((c) => c.d <= dMin + 25).slice(0, 6)) {
    const mid = g.adj.length;
    g.xy.push(c.px, c.py);
    g.adj.push([]);
    const [a, b, f] = c.s;
    for (const n of [a, b]) {
      const w = Math.hypot(g.xy[2 * n] - c.px, g.xy[2 * n + 1] - c.py) * f;
      g.adj[mid].push({ to: n, w });
      g.adj[n].push({ to: mid, w });
    }
    const wc = c.d * 3;
    g.adj[mid].push({ to: id, w: wc });
    g.adj[id].push({ to: mid, w: wc });
  }
  return id;
}

function astar(g: Graph, from: number, to: number): number[] | null {
  const n = g.adj.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const tx = g.xy[2 * to], ty = g.xy[2 * to + 1];
  const h = (i: number) => Math.hypot(g.xy[2 * i] - tx, g.xy[2 * i + 1] - ty) * 0.9;
  // binární halda [f, uzel]
  const heap: [number, number][] = [];
  const push = (item: [number, number]) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  dist[from] = 0;
  push([h(from), from]);
  let steps = 0;
  while (heap.length) {
    const [, u] = pop();
    if (u === to) break;
    if (++steps > 400_000) return null;
    for (const { to: v, w } of g.adj[u]) {
      const nd = dist[u] + w;
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = u;
        push([nd + h(v), v]);
      }
    }
  }
  if (!isFinite(dist[to])) return null;
  const path: number[] = [];
  for (let u = to; u !== -1; u = prev[u]) path.push(u);
  return path.reverse();
}

const pairCache = new Map<string, LatLon[] | null>();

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

/** Trasa mezi dvěma body po síti profilu; null = nenašlo se (klient nechá přímku). */
export async function routePair(profile: Profile, a: LatLon, b: LatLon, opts: { maxM?: number; maxTiles?: number } = {}): Promise<LatLon[] | null> {
  const key = `${profile}|${a.lat.toFixed(5)},${a.lon.toFixed(5)}|${b.lat.toFixed(5)},${b.lon.toFixed(5)}`;
  if (pairCache.has(key)) return pairCache.get(key)!;
  if (profile !== "walk") {
    const pre = await prebuiltPath(profile, a, b);
    if (pre) return pre;
  }
  const kx = M * Math.cos((a.lat * Math.PI) / 180);
  const straight = Math.hypot((b.lon - a.lon) * kx, (b.lat - a.lat) * M);
  if (straight < 3) return [a, b];
  if (straight > (opts.maxM ?? 6000)) return null;
  const big = !!opts.maxTiles;
  // 1. běžně; 2. větší výřez (objížďka přes podchod, lávku…); 3. u chůze v nouzi i podél velké silnice
  const attempts: { margin: number; relaxed: boolean }[] = [
    { margin: Math.min(big ? 1500 : 600, 150 + straight * 0.4), relaxed: false },
    { margin: Math.min(big ? 2500 : 1200, 400 + straight * 0.8), relaxed: false },
  ];
  if (profile === "walk") attempts.push({ margin: Math.min(1200, 400 + straight * 0.8), relaxed: true });
  let result: LatLon[] | null = null;
  for (const at of attempts) {
    result = await attempt(profile, a, b, straight, kx, at.margin, at.relaxed, opts.maxTiles ?? 64);
    if (result) break;
  }
  pairCache.set(key, result);
  if (pairCache.size > 5000) pairCache.delete(pairCache.keys().next().value!);
  return result;
}

async function attempt(profile: Profile, a: LatLon, b: LatLon, straight: number, kx: number, margin: number, relaxed: boolean, maxTiles: number): Promise<LatLon[] | null> {
  const dLat = margin / M, dLon = margin / kx;
  const x0 = lon2tile(Math.min(a.lon, b.lon) - dLon), x1 = lon2tile(Math.max(a.lon, b.lon) + dLon);
  const y0 = lat2tile(Math.max(a.lat, b.lat) + dLat), y1 = lat2tile(Math.min(a.lat, b.lat) - dLat);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > maxTiles) return null;
  const tiles: Promise<TileLine[]>[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push(loadTile(x, y));
  const lines = (await Promise.all(tiles)).flat();
  const g = buildGraph(lines, profile, a.lat, a.lon, relaxed);
  const bx = (b.lon - a.lon) * kx, by = (b.lat - a.lat) * M;
  const s = snap(g, 0, 0, SNAP_M[profile]);
  const t = snap(g, bx, by, SNAP_M[profile]);
  if (s === null || t === null) return null;
  let ids = astar(g, s, t);
  let tail: "a" | "b" | null = null;
  if (!ids) {
    // cíl (nebo start) leží na odtrženém kousku sítě (dvůr, park bez zmapovaného vstupu):
    // dojít po síti co nejblíž a jen zbytek (max ~150 m) vzdušnou čarou
    const reach = (from: number) => {
      const seen = new Set([from]);
      const st = [from];
      while (st.length) {
        const u = st.pop()!;
        for (const { to } of g.adj[u]) if (!seen.has(to)) (seen.add(to), st.push(to));
      }
      return seen;
    };
    const nearest = (set: Set<number>, x: number, y: number) => {
      let best = -1, bd = Infinity;
      for (const i of set) {
        const d = Math.hypot(g.xy[2 * i] - x, g.xy[2 * i + 1] - y);
        if (d < bd) (bd = d), (best = i);
      }
      return { best, bd };
    };
    const fromS = nearest(reach(s), bx, by);
    const fromT = nearest(reach(t), 0, 0);
    if (fromS.bd <= fromT.bd && fromS.bd <= 150) {
      ids = astar(g, s, fromS.best);
      tail = "b";
    } else if (fromT.bd <= 150) {
      ids = astar(g, fromT.best, t);
      tail = "a";
    }
  }
  if (!ids) return null;
  const pts = ids.map((i) => ({ lat: a.lat + g.xy[2 * i + 1] / M, lon: a.lon + g.xy[2 * i] / kx }));
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot((pts[i].lon - pts[i - 1].lon) * kx, (pts[i].lat - pts[i - 1].lat) * M);
  // nesmyslná objížďka = spíš díra v datech → raději přímka
  const limit = profile === "walk" ? 3 : 3.2;
  if (len > straight * limit + 200) return null;
  if (tail === "b") return [a, ...pts.slice(1), b];
  if (tail === "a") return [a, ...pts.slice(0, -1), b];
  return [a, ...pts.slice(1, -1), b];
}

/**
 * Konce jízdy „na síť“: nástupiště leží pár metrů vedle silnice/koleje, takže trasa začíná
 * krátkou přípojkou („háčkem“) z bodu nástupiště na síť. Ta se zahodí – ale jen když je to
 * opravdu háček (krátký a ostře zalomený). Dřív se konec promítal na směr dalšího úseku;
 * když byl ten úsek krátký kus oblouku, promítnutý bod „přestřelil“ o desítky metrů a v mapě
 * vznikl bodec (např. u České nebo u Nerudovy).
 */
export function snapEnds(path: LatLon[]): LatLon[] {
  if (path.length < 3) return path;
  const kx = M * Math.cos((path[0].lat * Math.PI) / 180);
  const v = (p: LatLon, q: LatLon) => [(q.lon - p.lon) * kx, (q.lat - p.lat) * M] as const;
  const isHook = (end: LatLon, net: LatLon, next: LatLon) => {
    const [ax, ay] = v(end, net);
    const [bx, by] = v(net, next);
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 0.5) return true;
    if (la > 30 || lb < 0.5) return false;
    const cos = (ax * bx + ay * by) / (la * lb);
    return cos < Math.cos((45 * Math.PI) / 180); // zalomení o víc než 45°
  };
  let lo = 0, hi = path.length - 1;
  if (isHook(path[0], path[1], path[2])) lo = 1;
  if (hi - lo >= 2 && isHook(path[hi], path[hi - 1], path[hi - 2])) hi -= 1;
  return path.slice(lo, hi + 1);
}

/**
 * Odstraní „bodce“: vrchol, ve kterém se čára otočí skoro o 180° a jedno z ramen je krátké
 * (přípojka na vedlejší kolej, napojení úseků u zastávky na rohu). Vozidlo se tak neotáčí.
 */
export function despike(path: LatLon[]): LatLon[] {
  if (path.length < 3) return path;
  const kx = M * Math.cos((path[0].lat * Math.PI) / 180);
  const out = path.slice();
  for (let i = 1; i < out.length - 1; ) {
    const a = out[i - 1], b = out[i], c = out[i + 1];
    const ax = (b.lon - a.lon) * kx, ay = (b.lat - a.lat) * M, bx = (c.lon - b.lon) * kx, by = (c.lat - b.lat) * M;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    const spike = la > 0.1 && lb > 0.1 && Math.min(la, lb) < 40 && (ax * bx + ay * by) / (la * lb) < -0.87;
    if (spike) {
      out.splice(i, 1);
      if (i > 1) i--;
    } else i++;
  }
  return out;
}

/** Celá trasa přes více bodů (zastávky jízdy, nebo začátek–konec chůze). */
export async function routeChain(profile: Profile, pts: LatLon[]): Promise<{ path: LatLon[]; matched: number }> {
  const out: LatLon[] = [pts[0]];
  let matched = 0;
  const parts = await Promise.all(pts.slice(1).map((p, i) => routePair(profile, pts[i], p).catch(() => null)));
  parts.forEach((part, i) => {
    if (part) {
      matched++;
      // jízda: jen po silnici/kolejích (bez přípojek k bodům nástupišť – jinak „háčky“ u zastávek);
      // chůze naopak začíná a končí přesně v bodě (poloha, nástupiště)
      if (profile !== "walk") {
        const sn = snapEnds(part);
        if (i === 0) out[0] = sn[0];
        out.push(...sn.slice(1));
      } else out.push(...part.slice(1));
    } else out.push(pts[i + 1]);
  });
  return { path: profile === "walk" ? out : despike(out), matched };
}
