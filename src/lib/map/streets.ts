/**
 * Ulice pro „živé město“ ve 3D, poskládané z dlaždic mapy (OpenStreetMap / Protomaps):
 *   • silnice rozdělené na úseky mezi křižovatkami, s počtem pruhů podle třídy, jednosměrkami,
 *     tramvajovým pásem uprostřed (koleje leží v ose), parkováním u obrubníku a chodníky,
 *   • šířka ulice se přizpůsobí domům kolem (v úzké ulici se neparkuje, chodník je užší),
 *   • síť pro chodce: chodníky podél silnic + pěšiny, přechody, pěší zóny z dat,
 *   • fasády domů (kam lidé vcházejí), parky (stromy), volná místa na náměstích.
 * Všechno v místních metrech (x východ, y sever). Čisté funkce – testovatelné bez mapy.
 */
export type XY = [number, number];

export interface LineIn {
  kind: string;
  detail: string;
  oneway: boolean;
  bridge: boolean;
  tunnel: boolean;
  access: string;
  pts: XY[];
}
export interface PolyIn {
  kind: string;
  rings: XY[][];
  height?: number;
}
export interface PointIn {
  kind: string;
  name: string;
  p: XY;
}

// ---- mřížka pro hledání v okolí -----------------------------------------------------------
export class Grid<T> {
  private m = new Map<number, T[]>();
  constructor(readonly cell: number) {}
  private k(ix: number, iy: number) {
    return (ix + 60000) * 120000 + (iy + 60000);
  }
  add(x0: number, y0: number, x1: number, y1: number, v: T) {
    const c = this.cell;
    for (let ix = Math.floor(Math.min(x0, x1) / c); ix <= Math.floor(Math.max(x0, x1) / c); ix++)
      for (let iy = Math.floor(Math.min(y0, y1) / c); iy <= Math.floor(Math.max(y0, y1) / c); iy++) {
        const key = this.k(ix, iy);
        const a = this.m.get(key);
        if (a) a.push(v);
        else this.m.set(key, [v]);
      }
  }
  /** položky z buněk v okolí (může vrátit tutéž vícekrát) */
  near(x: number, y: number, r: number, cb: (v: T) => void) {
    const c = this.cell;
    for (let ix = Math.floor((x - r) / c); ix <= Math.floor((x + r) / c); ix++)
      for (let iy = Math.floor((y - r) / c); iy <= Math.floor((y + r) / c); iy++) {
        const a = this.m.get(this.k(ix, iy));
        if (a) for (const v of a) cb(v);
      }
  }
}

// ---- lomené čáry ---------------------------------------------------------------------------
export function cumulative(pts: XY[]): number[] {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return c;
}

/** bod a směr (jednotkový) ve vzdálenosti s po čáře */
export function sample(pts: XY[], cum: number[], s: number): { x: number; y: number; dx: number; dy: number } {
  const n = pts.length;
  if (n < 2) return { x: pts[0][0], y: pts[0][1], dx: 1, dy: 0 };
  s = Math.max(0, Math.min(cum[n - 1], s));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const a = pts[lo], b = pts[hi];
  const L = cum[hi] - cum[lo] || 1;
  const t = (s - cum[lo]) / L;
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / L, dy: (b[1] - a[1]) / L };
}

/** posun čáry o d metrů doprava (záporné = doleva) */
export function offsetLine(pts: XY[], d: number): XY[] {
  const n = pts.length;
  const out: XY[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n - 1, i + 1)];
    let ax = 0, ay = 0;
    if (i > 0) {
      const l = Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1]) || 1;
      ax += (pts[i][0] - p[0]) / l;
      ay += (pts[i][1] - p[1]) / l;
    }
    if (i < n - 1) {
      const l = Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]) || 1;
      ax += (q[0] - pts[i][0]) / l;
      ay += (q[1] - pts[i][1]) / l;
    }
    const l = Math.hypot(ax, ay) || 1;
    const tx = ax / l, ty = ay / l;
    // normála doprava; v ohybu prodloužit (s mezí), ať má pás stejnou šířku
    let k = 1;
    if (i > 0 && i < n - 1) {
      const l1 = Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1]) || 1;
      const cos = ((pts[i][0] - p[0]) / l1) * tx + ((pts[i][1] - p[1]) / l1) * ty;
      k = Math.min(2, 1 / Math.max(0.5, cos));
    }
    out.push([pts[i][0] + ty * d * k, pts[i][1] - tx * d * k]);
  }
  return out;
}

/** zhuštění čáry, ať úseky nejsou delší než step (kvůli terénu) */
export function densify(pts: XY[], step: number): XY[] {
  const out: XY[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/** ořez lomené čáry na obdélník (dlaždici) – vrací souvislé kusy uvnitř */
export function clipLine(pts: XY[], r: { x0: number; x1: number; y0: number; y1: number }): XY[][] {
  const out: XY[][] = [];
  let cur: XY[] = [];
  const inside = (p: XY) => p[0] >= r.x0 && p[0] <= r.x1 && p[1] >= r.y0 && p[1] <= r.y1;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    // Liang–Barsky
    let t0 = 0, t1 = 1;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    let ok = true;
    for (const [p, q] of [[-dx, a[0] - r.x0], [dx, r.x1 - a[0]], [-dy, a[1] - r.y0], [dy, r.y1 - a[1]]] as const) {
      if (p === 0) {
        if (q < 0) ok = false;
      } else {
        const t = q / p;
        if (p < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
      }
    }
    if (!ok || t0 > t1) {
      if (cur.length > 1) out.push(cur);
      cur = [];
      continue;
    }
    const pa: XY = t0 > 0 ? [a[0] + dx * t0, a[1] + dy * t0] : a;
    const pb: XY = t1 < 1 ? [a[0] + dx * t1, a[1] + dy * t1] : b;
    if (!cur.length) cur.push(pa);
    cur.push(pb);
    if (t1 < 1) {
      if (cur.length > 1) out.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) out.push(cur);
  return out.filter((c) => c.length > 1 && (inside(c[0]) || inside(c[c.length - 1]) || true));
}

export function pointInRing(x: number, y: number, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** vzdálenost bodu od úsečky a nejbližší bod */
function segDist(x: number, y: number, ax: number, ay: number, bx: number, by: number): { d: number; px: number; py: number; t: number } {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  const px = ax + t * dx, py = ay + t * dy;
  return { d: Math.hypot(x - px, y - py), px, py, t };
}

// ---- silnice -------------------------------------------------------------------------------
/** třída silnice: 0 hlavní (primary/trunk), 1 secondary, 2 tertiary, 3 obytná, 4 obslužná/obytná zóna; null = auta ne */
export function roadClass(kind: string, detail: string): number | null {
  if (kind === "highway") return 0;
  if (kind === "major_road") return detail.startsWith("primary") || detail.startsWith("trunk") || detail.startsWith("motorway") ? 0 : detail.startsWith("secondary") ? 1 : 2;
  if (kind === "minor_road") return detail === "service" ? 4 : detail === "pedestrian" ? null : 3;
  if (kind === "other" && (detail === "living_street" || detail === "busway")) return 4;
  return null;
}

export interface Road {
  id: number;
  pts: XY[];
  cum: number[];
  len: number;
  cls: number;
  link: boolean;
  oneway: boolean;
  bridge: boolean;
  /** pruhů v jednom směru (u jednosměrky celkem) */
  lanes: number;
  /** šířka pruhu (m) */
  lw: number;
  /** tramvajový pás v ose (polovina jeho šířky, 0 = není) */
  inner: number;
  parkL: boolean;
  parkR: boolean;
  /** okraje vozovky vlevo/vpravo od osy (ve směru kreslení, vč. parkování) */
  edgeL: number;
  edgeR: number;
  /** šířka chodníku vlevo/vpravo (0 = není) */
  swL: number;
  swR: number;
  a: number;
  b: number;
  /** zkrácení konců na křižovatce (dělicí čáry, chodníky) */
  trimA: number;
  trimB: number;
}

export interface RNode {
  x: number;
  y: number;
  out: { road: number; dir: 1 | -1 }[];
  /** počet silnic v uzlu */
  deg: number;
}

/** Příčný posun pruhu i (0 = nejvnitřnější) ve směru dir, měřený doprava od osy ve směru kreslení. */
export function laneOffset(r: Road, dir: 1 | -1, i: number): number {
  if (!r.oneway) return dir * (r.inner + (i + 0.5) * r.lw);
  if (r.inner > 0) return r.inner + (i + 0.5) * r.lw;
  return (i - (r.lanes - 1) / 2) * r.lw;
}

export interface Walk {
  pts: XY[];
  cum: number[];
  len: number;
  /** přechod přes silnici (chodec je při něm na vozovce) */
  crossing: boolean;
}

export interface Facade {
  x: number;
  y: number;
  /** jednotková normála od domu ven */
  nx: number;
  ny: number;
  d: number;
}

export interface Streets {
  cx: number;
  cy: number;
  roads: Road[];
  nodes: RNode[];
  roadGrid: Grid<[number, number]>;
  rails: XY[][];
  railGrid: Grid<[number, number]>;
  walks: Walk[];
  walkGrid: Grid<[number, number]>;
  buildings: PolyIn[];
  squares: PolyIn[];
  parks: PolyIn[];
  trees: XY[];
  stopsPts: XY[];
  inBuilding(x: number, y: number): boolean;
  facade(x: number, y: number, max: number): Facade | null;
  /** nejbližší silnice (úsek, bod, příčná poloha) do r metrů */
  roadAt(x: number, y: number, r: number): { road: Road; s: number; lat: number; dx: number; dy: number } | null;
  /** je bod volný (ne v domě, ne na silnici/kolejích, s odstupem clear) */
  free(x: number, y: number, clear: number): boolean;
}

const RAIL_HALF = 3.2;

export function buildStreets(input: { lines: LineIn[]; buildings: PolyIn[]; landuse: PolyIn[]; points: PointIn[]; cx: number; cy: number }): Streets {
  const { cx, cy } = input;
  // ---- domy
  const bGrid = new Grid<number>(25);
  const eGrid = new Grid<[number, number, number, number]>(10);
  input.buildings.forEach((b, i) => {
    const r = b.rings[0];
    if (!r || r.length < 3) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of r) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    bGrid.add(x0, y0, x1, y1, i);
    for (let k = 1; k < r.length; k++) {
      const e: [number, number, number, number] = [r[k - 1][0], r[k - 1][1], r[k][0], r[k][1]];
      eGrid.add(e[0], e[1], e[2], e[3], e);
    }
  });
  const inBuilding = (x: number, y: number) => {
    let hit = false;
    bGrid.near(x, y, 0, (i) => {
      if (!hit && pointInRing(x, y, input.buildings[i].rings[0])) hit = true;
    });
    return hit;
  };
  const facade = (x: number, y: number, max: number): Facade | null => {
    let best = null as Facade | null;
    eGrid.near(x, y, max, ([ax, ay, bx, by]) => {
      const s = segDist(x, y, ax, ay, bx, by);
      if (s.d > max || (best && s.d >= best.d) || s.d < 0.05) return;
      best = { x: s.px, y: s.py, nx: (x - s.px) / s.d, ny: (y - s.py) / s.d, d: s.d };
    });
    return best;
  };

  // ---- koleje
  const rails: XY[][] = [];
  const railGrid = new Grid<[number, number]>(12);
  for (const l of input.lines) {
    if (l.kind !== "rail" || l.detail !== "tram" || l.tunnel) continue;
    const i = rails.length;
    rails.push(l.pts);
    for (let k = 1; k < l.pts.length; k++) railGrid.add(l.pts[k - 1][0], l.pts[k - 1][1], l.pts[k][0], l.pts[k][1], [i, k]);
  }
  const railNear = (x: number, y: number, dx: number, dy: number, r: number) => {
    let found = false;
    railGrid.near(x, y, r, ([i, k]) => {
      if (found) return;
      const a = rails[i][k - 1], b = rails[i][k];
      const s = segDist(x, y, a[0], a[1], b[0], b[1]);
      if (s.d > r) return;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (Math.abs(((b[0] - a[0]) * dx + (b[1] - a[1]) * dy) / l) > 0.82) found = true;
    });
    return found;
  };

  // ---- silnice: výběr, zacelení T-křižovatek, rozdělení na úseky mezi křižovatkami
  type L = { pts: XY[]; cls: number; link: boolean; oneway: boolean; bridge: boolean };
  const cars: L[] = [];
  for (const l of input.lines) {
    if (l.tunnel || l.pts.length < 2) continue;
    if (l.access === "private" || l.access === "no") continue;
    const cls = roadClass(l.kind, l.detail);
    if (cls === null) continue;
    cars.push({ pts: l.pts.map((p) => [p[0], p[1]] as XY), cls, link: l.detail.endsWith("_link"), oneway: l.oneway, bridge: l.bridge });
  }
  // stejné kusy z překryvu dlaždic pryč (po ořezu na hranu jich je málo)
  const segGrid = new Grid<[number, number]>(15);
  cars.forEach((l, i) => {
    for (let k = 1; k < l.pts.length; k++) segGrid.add(l.pts[k - 1][0], l.pts[k - 1][1], l.pts[k][0], l.pts[k][1], [i, k]);
  });
  const vGrid = new Grid<[number, number]>(4);
  cars.forEach((l, i) => l.pts.forEach((p, k) => vGrid.add(p[0], p[1], p[0], p[1], [i, k])));
  // T-křižovatky: konec silnice těsně u jiné bez společného bodu → vložit bod
  const inserts = new Map<number, { k: number; t: number; p: XY }[]>();
  cars.forEach((l, i) => {
    for (const end of [0, l.pts.length - 1]) {
      const [x, y] = l.pts[end];
      let shared = false;
      vGrid.near(x, y, 1.5, ([j, k]) => {
        if (j !== i && Math.hypot(cars[j].pts[k][0] - x, cars[j].pts[k][1] - y) <= 1.5) shared = true;
      });
      if (shared) continue;
      let best: { j: number; k: number; t: number; px: number; py: number; d: number } | null = null;
      segGrid.near(x, y, 3.5, ([j, k]) => {
        if (j === i) return;
        const a = cars[j].pts[k - 1], b = cars[j].pts[k];
        const s = segDist(x, y, a[0], a[1], b[0], b[1]);
        if (s.d <= 3.5 && (!best || s.d < best.d)) best = { j, k, t: s.t, px: s.px, py: s.py, d: s.d };
      });
      if (!best) continue;
      const bb = best as { j: number; k: number; t: number; px: number; py: number };
      const p: XY = [bb.px, bb.py];
      l.pts[end] = p;
      const arr = inserts.get(bb.j) ?? [];
      arr.push({ k: bb.k, t: bb.t, p });
      inserts.set(bb.j, arr);
    }
  });
  for (const [j, arr] of inserts) {
    arr.sort((a, b) => b.k - a.k || b.t - a.t);
    for (const ins of arr) if (ins.t > 0.001 && ins.t < 0.999) cars[j].pts.splice(ins.k, 0, ins.p);
  }
  // shluky bodů (uzly): bod společný dvěma silnicím nebo konec = uzel
  const nodes: RNode[] = [];
  const nGrid = new Grid<number>(3);
  const nodeTouch: Set<number>[] = [];
  const nodeOf = (x: number, y: number) => {
    let id = -1;
    nGrid.near(x, y, 1.5, (n) => {
      if (id < 0 && Math.hypot(nodes[n].x - x, nodes[n].y - y) <= 1.5) id = n;
    });
    if (id >= 0) return id;
    id = nodes.length;
    nodes.push({ x, y, out: [], deg: 0 });
    nodeTouch.push(new Set());
    nGrid.add(x, y, x, y, id);
    return id;
  };
  const vnode = cars.map((l, i) =>
    l.pts.map((p) => {
      const n = nodeOf(p[0], p[1]);
      nodeTouch[n].add(i);
      return n;
    }),
  );
  const roads: Road[] = [];
  const seen = new Set<string>();
  cars.forEach((l, i) => {
    const vn = vnode[i];
    let start = 0;
    for (let k = 1; k < l.pts.length; k++) {
      const end = k === l.pts.length - 1;
      if (!end && nodeTouch[vn[k]].size < 2) continue;
      const a = vn[start], b = vn[k];
      const pts = l.pts.slice(start, k + 1).map((p) => [p[0], p[1]] as XY);
      pts[0] = [nodes[a].x, nodes[a].y];
      pts[pts.length - 1] = [nodes[b].x, nodes[b].y];
      start = k;
      if (a === b) continue;
      const cum = cumulative(pts);
      const len = cum[cum.length - 1];
      if (len < 1) continue;
      const key = `${Math.min(a, b)}-${Math.max(a, b)}-${Math.round(len / 3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      roads.push({ id: roads.length, pts, cum, len, cls: l.cls, link: l.link, oneway: l.oneway, bridge: l.bridge, lanes: 1, lw: 3, inner: 0, parkL: false, parkR: false, edgeL: 3, edgeR: 3, swL: 0, swR: 0, a, b, trimA: 0, trimB: 0 });
    }
  });

  // ---- příčný profil: tramvajový pás, pruhy, parkování, chodníky podle místa mezi domy
  const stopsPts = input.points.filter((p) => p.kind === "bus_stop" || p.kind === "tram_stop" || p.kind === "platform").map((p) => p.p);
  const stopGrid = new Grid<XY>(30);
  for (const p of stopsPts) stopGrid.add(p[0], p[1], p[0], p[1], p);
  const nearStop = (x: number, y: number) => {
    let hit = false;
    stopGrid.near(x, y, 28, (p) => {
      if (!hit && Math.hypot(p[0] - x, p[1] - y) < 28) hit = true;
    });
    return hit;
  };
  for (const r of roads) {
    // tramvaj v ose ulice?
    let hits = 0, n = 0;
    for (let s = Math.min(4, r.len / 2); s < r.len; s += 8) {
      const p = sample(r.pts, r.cum, s);
      n++;
      if (railNear(p.x, p.y, p.dx, p.dy, 3.4)) hits++;
    }
    r.inner = n && hits / n >= 0.4 ? RAIL_HALF : 0;
    r.lw = r.cls <= 1 ? 3.25 : r.cls === 4 ? 2.75 : 3.0;
    r.lanes = r.link ? 1 : r.oneway ? (r.cls <= 1 ? 2 : 1) : r.cls === 0 && !r.inner ? 2 : 1;
    const laneEdge = (side: -1 | 1) => (r.oneway ? (r.inner ? (side === 1 ? r.inner + r.lanes * r.lw : r.inner) : (r.lanes * r.lw) / 2) : r.inner + r.lanes * r.lw);
    // volné místo k domům po obou stranách (paprsky kolmo od osy)
    const free = { [-1]: [] as number[], [1]: [] as number[] } as Record<-1 | 1, number[]>;
    for (let s = Math.min(5, r.len / 2); s < r.len - 2 || s === r.len / 2; s += 9) {
      const p = sample(r.pts, r.cum, s);
      for (const side of [-1, 1] as const) {
        const nx = p.dy * side, ny = -p.dx * side;
        let d = 1;
        for (; d <= 22; d += 0.75) if (inBuilding(p.x + nx * d, p.y + ny * d)) break;
        free[side].push(d > 22 ? Infinity : d);
      }
      if (r.len < 6) break;
    }
    const pct = (a: number[]) => {
      if (!a.length) return Infinity;
      const s = [...a].sort((x, y) => x - y);
      return s[Math.floor(s.length * 0.3)];
    };
    const mid = sample(r.pts, r.cum, r.len / 2);
    const parkable = r.cls === 3 && !r.inner && !r.link && r.len > 18 && !nearStop(mid.x, mid.y);
    for (const side of [-1, 1] as const) {
      const space = pct(free[side]);
      const le = laneEdge(side);
      let park = parkable && space >= le + 2.1 + 1.4;
      const edge = le + (park ? 2.1 : 0);
      let sw = 0;
      if (r.cls === 0 && space === Infinity && !r.inner && r.lanes >= 2) sw = 0; // výpadovka bez domů
      else if (space === Infinity) sw = r.cls <= 2 ? 3 : 2.2;
      else sw = Math.max(0, Math.min(r.cls <= 2 ? 3.5 : 2.6, space - edge - 0.3));
      if (sw < 0.9) sw = 0;
      if (r.cls === 4) {
        park = false;
        sw = Math.min(sw, 1.6);
      }
      if (side === -1) {
        r.parkL = park;
        r.edgeL = le + (park ? 2.1 : 0);
        r.swL = sw;
      } else {
        r.parkR = park;
        r.edgeR = le + (park ? 2.1 : 0);
        r.swR = sw;
      }
    }
  }
  // uzly: výjezdy a zkrácení čar na křižovatkách
  for (const r of roads) {
    nodes[r.a].deg++;
    nodes[r.b].deg++;
    nodes[r.a].out.push({ road: r.id, dir: 1 });
    if (!r.oneway) nodes[r.b].out.push({ road: r.id, dir: -1 });
  }
  for (const r of roads) {
    for (const end of ["a", "b"] as const) {
      const n = nodes[r[end]];
      if (n.deg < 3) continue;
      let t = 0;
      for (const o of n.out) if (o.road !== r.id) t = Math.max(t, Math.max(roads[o.road].edgeL, roads[o.road].edgeR));
      // i jednosměrky, které do uzlu jen vjíždějí
      for (const q of roads) if (q.id !== r.id && q.oneway && q.b === r[end]) t = Math.max(t, Math.max(q.edgeL, q.edgeR));
      const trim = Math.min(r.len / 2 - 0.5, t + 1.2);
      if (end === "a") r.trimA = Math.max(0, trim);
      else r.trimB = Math.max(0, trim);
    }
  }
  const roadGrid = new Grid<[number, number]>(15);
  for (const r of roads) for (let k = 1; k < r.pts.length; k++) roadGrid.add(r.pts[k - 1][0], r.pts[k - 1][1], r.pts[k][0], r.pts[k][1], [r.id, k]);
  type RoadHit = { road: Road; s: number; lat: number; dx: number; dy: number; d: number };
  const roadAt = (x: number, y: number, rad: number): RoadHit | null => {
    let best = null as RoadHit | null;
    roadGrid.near(x, y, rad, ([id, k]) => {
      const r = roads[id];
      const a = r.pts[k - 1], b = r.pts[k];
      const s = segDist(x, y, a[0], a[1], b[0], b[1]);
      if (s.d > rad || (best && s.d >= best.d)) return;
      const L = r.cum[k] - r.cum[k - 1] || 1;
      const dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
      // doprava od směru kreslení = (dy, −dx)
      const lat = (x - s.px) * dy - (y - s.py) * dx;
      best = { road: r, s: r.cum[k - 1] + s.t * L, lat, dx, dy, d: s.d };
    });
    return best;
  };

  // ---- síť pro chodce
  const walks: Walk[] = [];
  const pushWalk = (pts: XY[], crossing: boolean) => {
    if (pts.length < 2) return;
    const cum = cumulative(pts);
    const len = cum[cum.length - 1];
    if (len < 2) return;
    walks.push({ pts, cum, len, crossing });
  };
  const cut = (r: Road, pts: XY[]) => {
    const cum = cumulative(pts);
    const len = cum[cum.length - 1];
    const s0 = r.trimA * (len / r.len), s1 = len - r.trimB * (len / r.len);
    if (s1 - s0 < 2) return [];
    const out: XY[] = [];
    const a = sample(pts, cum, s0);
    out.push([a.x, a.y]);
    for (let i = 1; i < pts.length - 1; i++) if (cum[i] > s0 && cum[i] < s1) out.push(pts[i]);
    const b = sample(pts, cum, s1);
    out.push([b.x, b.y]);
    return out;
  };
  for (const r of roads) {
    if (r.swR > 0) pushWalk(cut(r, offsetLine(r.pts, r.edgeR + r.swR / 2)), false);
    if (r.swL > 0) pushWalk(cut(r, offsetLine(r.pts, -(r.edgeL + r.swL / 2))), false);
  }
  const WALK_DETAILS = new Set(["footway", "sidewalk", "pedestrian", "crossing", "steps", "path", "living_street", "platform", "corridor"]);
  for (const l of input.lines) {
    if (l.tunnel || l.pts.length < 2) continue;
    const ok = l.kind === "path" ? l.detail !== "cycleway" && l.detail !== "track" && l.detail !== "bridleway" : (l.kind === "other" || l.kind === "minor_road") && WALK_DETAILS.has(l.detail);
    if (ok) pushWalk(l.pts, l.detail === "crossing");
  }
  const walkGrid = new Grid<[number, number]>(10);
  walks.forEach((w, i) => {
    for (let s = 0; s <= w.len; s += 4) {
      const p = sample(w.pts, w.cum, s);
      walkGrid.add(p.x, p.y, p.x, p.y, [i, s]);
    }
    walkGrid.add(w.pts[w.pts.length - 1][0], w.pts[w.pts.length - 1][1], w.pts[w.pts.length - 1][0], w.pts[w.pts.length - 1][1], [i, w.len]);
  });

  const squares = input.landuse.filter((p) => p.kind === "pedestrian");
  const parks = input.landuse.filter((p) => ["park", "garden", "village_green", "recreation_ground", "cemetery", "forest", "wood", "grass"].includes(p.kind));
  const trees = input.points.filter((p) => p.kind === "tree").map((p) => p.p);

  const free = (x: number, y: number, clear: number) => {
    if (inBuilding(x, y)) return false;
    const f = facade(x, y, clear);
    if (f) return false;
    const r = roadAt(x, y, 25);
    if (r && Math.abs(r.lat) < (r.lat > 0 ? r.road.edgeR : r.road.edgeL) + clear) return false;
    let rail = false;
    railGrid.near(x, y, clear + 1.5, ([i, k]) => {
      const a = rails[i][k - 1], b = rails[i][k];
      if (!rail && segDist(x, y, a[0], a[1], b[0], b[1]).d < clear + 1.5) rail = true;
    });
    return !rail;
  };

  return { cx, cy, roads, nodes, roadGrid, rails, railGrid, walks, walkGrid, buildings: input.buildings, squares, parks, trees, stopsPts, inBuilding, facade, roadAt, free };
}

/**
 * O kolik (m, doprava od směru jízdy) posunout vůz MHD, aby jel ve svém pruhu / po své koleji.
 * Šalina: z dvojkolejné trati vybere pravou kolej (v Česku se jezdí vpravo). Autobus a
 * trolejbus: z osy silnice do pravého pruhu.
 */
export function mhdShift(st: Streets, tram: boolean, x: number, y: number, dx: number, dy: number): number {
  // doprava od směru jízdy
  const rx = dy, ry = -dx;
  if (tram) {
    const offs: number[] = [];
    st.railGrid.near(x, y, 4.5, ([i, k]) => {
      const a = st.rails[i][k - 1], b = st.rails[i][k];
      const s = segDist(x, y, a[0], a[1], b[0], b[1]);
      if (s.d > 4.5) return;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (Math.abs(((b[0] - a[0]) * dx + (b[1] - a[1]) * dy) / l) < 0.9) return;
      offs.push((s.px - x) * rx + (s.py - y) * ry);
    });
    if (!offs.length) return 0;
    // koleje do 1,2 m = na koleji; pravá kolej max ~3,6 m vpravo
    const near = offs.reduce((m, o) => (Math.abs(o) < Math.abs(m) ? o : m), Infinity);
    if (Math.abs(near) > 2.2) return 0; // mimo koleje (data nesedí) – nic neměnit
    const right = offs.filter((o) => o > near + 2.2 && o < near + 4.2);
    if (right.length) return Math.min(...right);
    return near;
  }
  const r = st.roadAt(x, y, 4.5);
  if (!r) return 0;
  const cos = r.dx * dx + r.dy * dy;
  if (Math.abs(cos) < 0.75) return 0;
  const dir: 1 | -1 = cos > 0 ? 1 : -1;
  const want = laneOffset(r.road, dir, r.road.oneway ? r.road.lanes - 1 : r.road.lanes - 1);
  // posun doprava od směru jízdy
  return (want - r.lat) * dir;
}
