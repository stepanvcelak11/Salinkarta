/**
 * Kolejová síť pro simulátor řidiče šaliny.
 *
 * Z tvarů tramvajových úseků mezi nástupišti (data/line-geometry.json, klíče „tram|lat,lon|lat,lon“)
 * poskládá orientovaný graf: uzel = nástupiště (označník), hrana = kolej k dalšímu nástupišti
 * v jednom směru jízdy. Kde z nástupiště vede víc hran, je za ním výhybka – místo, kde se koleje
 * rozdělí, se najde podle toho, kde se tvary hran od sebe vzdálí.
 */

export type XY = [number, number];

/** počátek místních souřadnic (střed Brna); x = východ (m), y = sever (m) */
export const LAT0 = 49.195;
export const LON0 = 16.608;
const M = 111_320;
export const KX = M * Math.cos((LAT0 * Math.PI) / 180);

export const toXY = (lat: number, lon: number): XY => [(lon - LON0) * KX, (lat - LAT0) * M];
export const toLatLon = (x: number, y: number): { lat: number; lon: number } => ({ lat: LAT0 + y / M, lon: LON0 + x / KX });

export interface Edge {
  id: number;
  from: string;
  to: string;
  xy: XY[];
  cum: number[];
  len: number;
  /** nejvyšší rychlost (m/s) v bodech xy podle poloměru oblouku */
  curve: number[];
}

export interface Branch {
  edge: Edge;
  /** kde se kolej odpojí od poslední ze sousedních větví (m od začátku hrany) */
  split: number;
  /** všechny výhybky na této větvi (m od začátku hrany) – rozjíždí se tu od některé jiné větve */
  switches: number[];
  /** stočení větve za výhybkou (°, + doprava) */
  turn: number;
}

export interface SimNode {
  key: string;
  x: number;
  y: number;
  name: string;
  out: Edge[];
  in: Edge[];
  /** větve seřazené zleva doprava (jen kde je víc než jedna) */
  branches: Branch[];
  /** první výhybka za nástupištěm – do té doby musí být směr zvolený (m) */
  decide: number;
  /** společný začátek dvou větví (m): klíč „idA-idB“ */
  prefix: Map<string, number>;
}

export interface TrackGraph {
  nodes: Map<string, SimNode>;
  edges: Edge[];
}

/** nejvyšší rychlost v oblouku: boční zrychlení ~1 m/s² (pohodlí cestujících), strop 50 km/h */
export const CITY_MAX = 50 / 3.6;
const LAT_ACC = 1.1;

function curveLimits(xy: XY[], cum: number[], latAcc = LAT_ACC): number[] {
  const n = xy.length;
  const e = { xy, cum, len: cum[n - 1] };
  const out = new Array<number>(n).fill(CITY_MAX);
  // poloměr kružnice přes body 10 m před a za (šum v datech krátké „zuby“ nepřehodnotí)
  for (let i = 0; i < n; i++) {
    const s = cum[i];
    if (s < 10 || s > e.len - 10) continue;
    const a = at(e, s - 10), b = at(e, s), c = at(e, s + 10);
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
    const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    if (area2 < 1e-3) continue;
    const r = (ab * bc * ca) / (2 * area2);
    out[i] = Math.max(12 / 3.6, Math.min(CITY_MAX, Math.sqrt(latAcc * r)));
  }
  // v okolí bodu platí nejnižší omezení (celý vůz musí obloukem projet)
  const res = out.slice();
  for (let i = 0; i < n; i++) for (let k = i + 1; k < n && cum[k] - cum[i] < 8; k++) {
    res[i] = Math.min(res[i], out[k]);
    res[k] = Math.min(res[k], out[i]);
  }
  return res;
}

/** bod na hraně ve vzdálenosti s (mimo rozsah prodlouží krajní úsek) */
export function at(e: Pick<Edge, "xy" | "cum" | "len">, s: number): XY {
  const n = e.cum.length;
  let i = 1;
  if (s <= 0) i = 1;
  else if (s >= e.len) i = n - 1;
  else {
    let lo = 1, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (e.cum[mid] < s) lo = mid + 1;
      else hi = mid;
    }
    i = lo;
  }
  const a = e.xy[i - 1], b = e.xy[i];
  const seg = e.cum[i] - e.cum[i - 1] || 1;
  const u = (s - e.cum[i - 1]) / seg;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

/** směr jízdy (° od severu) na hraně ve vzdálenosti s */
export function headingAt(e: Pick<Edge, "xy" | "cum" | "len">, s: number): number {
  const p = at(e, Math.min(e.len - 0.5, Math.max(0, s - 1.5)));
  const q = at(e, Math.max(0.5, Math.min(e.len, s + 1.5)));
  return ((Math.atan2(q[0] - p[0], q[1] - p[1]) * 180) / Math.PI + 360) % 360;
}

/** vzdálenost bodu od hrany v okolí s (hledá jen úseky do ±range m) */
function distTo(e: Edge, x: number, y: number): number {
  let best = Infinity;
  for (let i = 1; i < e.xy.length; i++) {
    const [ax, ay] = e.xy[i - 1], [bx, by] = e.xy[i];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const d = Math.hypot(ax + u * dx - x, ay + u * dy - y);
    if (d < best) best = d;
  }
  return best;
}

const angle = (a: number) => ((a + 540) % 360) - 180;

export interface PlatformName {
  name: string;
  lat: number;
  lon: number;
}

/** Graf z tvarů úseků; názvy uzlů podle nejbližšího nástupiště (do 60 m). */
export interface GraphOptions {
  /** „tram“ = koleje, „road“ = silnice (autobusy, trolejbusy) */
  kind?: "tram" | "road";
  /** jen úseky, jejichž oba konce jsou u nástupiště ze seznamu (trolejbus = jen zastávky trolejbusů) */
  named?: boolean;
}

export function buildGraph(pairs: Record<string, [number, number][]>, platforms: PlatformName[] = [], opt: GraphOptions = {}): TrackGraph {
  const kind = opt.kind ?? "tram";
  // autobus v ostré zatáčce na křižovatce zvládne víc než šalina v oblouku
  const latAcc = kind === "tram" ? LAT_ACC : 1.6;
  const nodes = new Map<string, SimNode>();
  const edges: Edge[] = [];
  const pxy = platforms.map((p) => ({ name: p.name, xy: toXY(p.lat, p.lon) }));
  const nameAt = (key: string): string => {
    const [la, lo] = key.split(",").map(Number);
    const [x, y] = toXY(la, lo);
    let name = "", bd = 60;
    for (const p of pxy) {
      const d = Math.hypot(p.xy[0] - x, p.xy[1] - y);
      if (d < bd) (bd = d), (name = p.name);
    }
    return name;
  };
  const node = (key: string): SimNode => {
    let n = nodes.get(key);
    if (!n) {
      const [la, lo] = key.split(",").map(Number);
      const [x, y] = toXY(la, lo);
      n = { key, x, y, name: nameAt(key), out: [], in: [], branches: [], decide: Infinity, prefix: new Map() };
      nodes.set(key, n);
    }
    return n;
  };
  for (const [k, pts] of Object.entries(pairs)) {
    if (!k.startsWith(`${kind}|`) || !pts || pts.length < 2) continue;
    const [, a, b] = k.split("|");
    if (a === b) continue;
    if (opt.named && (!nameAt(a) || !nameAt(b))) continue;
    const xy: XY[] = [];
    for (const [la, lo] of pts) {
      const p = toXY(la, lo);
      const q = xy[xy.length - 1];
      if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.3) xy.push(p);
    }
    if (xy.length < 2) continue;
    const cum = [0];
    for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
    const len = cum[cum.length - 1];
    if (len < 5) continue;
    const e: Edge = { id: edges.length, from: a, to: b, xy, cum, len, curve: curveLimits(xy, cum, latAcc) };
    edges.push(e);
    node(a).out.push(e);
    node(b).in.push(e);
  }
  for (const n of nodes.values()) {
    if (n.out.length < 2) continue;
    n.branches = n.out
      .map((e) => {
        // společný začátek s ostatními větvemi: dokud je kolej do 1,6 m od některé jiné
        const sw: number[] = [];
        for (const o of n.out) {
          if (o === e) continue;
          let s = 0;
          while (s < e.len - 2 && distTo(o, ...at(e, s + 2)) < 1.6) s += 2;
          n.prefix.set(`${e.id}-${o.id}`, s);
          if (!sw.some((x) => Math.abs(x - s) < 6)) sw.push(s);
        }
        sw.sort((a, b) => a - b);
        const split = sw[sw.length - 1];
        const h0 = headingAt(e, Math.max(0, split - 4));
        const h1 = headingAt(e, Math.min(e.len, split + 30));
        return { edge: e, split, switches: sw, turn: angle(h1 - h0) };
      })
      .sort((p, q) => p.turn - q.turn);
    n.decide = Math.min(...n.branches.map((b) => b.switches[0]));
  }
  return { nodes, edges };
}

/**
 * Nejkratší cesta (Dijkstra) z uzlu do uzlu; na konečné se pokračuje smyčkou (turnaround).
 * Vrací posloupnost uzlů včetně začátku a cíle.
 */
export function route(g: TrackGraph, from: string, to: string): string[] | null {
  if (from === to) return [from];
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const open = new Set<string>([from]);
  const loops = new Map<string, SimNode | null>();
  while (open.size) {
    let cur = "", bd = Infinity;
    for (const k of open)
      if ((dist.get(k) ?? Infinity) < bd) {
        bd = dist.get(k)!;
        cur = k;
      }
    open.delete(cur);
    if (cur === to) break;
    const n = g.nodes.get(cur);
    if (!n) continue;
    const next: [string, number][] = n.out.map((e) => [e.to, e.len]);
    if (!n.out.length) {
      if (!loops.has(cur)) {
        const last = n.in[0];
        loops.set(cur, last ? turnaround(g, cur, headingAt(last, last.len)) : null);
      }
      const t = loops.get(cur);
      if (t) next.push([t.key, Math.hypot(t.x - n.x, t.y - n.y) * 1.5 + 200]);
    }
    for (const [k, l] of next) {
      const d = bd + l;
      if (d < (dist.get(k) ?? Infinity)) {
        dist.set(k, d);
        prev.set(k, cur);
        open.add(k);
      }
    }
  }
  if (!prev.has(to)) return null;
  const out = [to];
  for (let k = to; k !== from; ) {
    k = prev.get(k)!;
    out.unshift(k);
  }
  return out;
}

/** Popis směru větve pro řidiče. */
export function turnLabel(turn: number): "vlevo" | "rovně" | "vpravo" {
  return turn < -12 ? "vlevo" : turn > 12 ? "vpravo" : "rovně";
}

/**
 * Smyčka na konečné: z uzlu bez pokračování najdi nejbližší nástupiště v opačném směru
 * (do 600 m), kde jízda pokračuje.
 */
export function turnaround(g: TrackGraph, key: string, heading: number): SimNode | null {
  const n = g.nodes.get(key);
  if (!n) return null;
  let best: SimNode | null = null, bd = 600;
  for (const m of g.nodes.values()) {
    if (m === n || !m.out.length) continue;
    const d = Math.hypot(m.x - n.x, m.y - n.y);
    if (d >= bd) continue;
    const h = headingAt(m.out[0], 3);
    if (Math.abs(angle(h - heading)) < 90) continue;
    bd = d;
    best = m;
  }
  return best;
}
