import { haversine, walkMinutes } from "../geo";
import type { LatLon } from "../types";
import { nextTrips, serviceDays, type NetworkIndex } from "./router";

export interface ReachOptions {
  nowMs: number;
  /** jak daleko dopředu (min) */
  horizonMin: number;
  walkSpeedKmh: number;
  detour: number;
  /** max. docházka z výchozího bodu na zastávku (m) */
  accessM?: number;
  /** rezerva na přestup (min) */
  transferMin?: number;
}

/**
 * „Kam to stihnu?“ – nejdřívější příjezd na všechny zastávky z daného místa (časově závislý
 * Dijkstra po jízdním řádu: chůze na okolní zastávky, jízda, přestupy i pěší přesuny mezi
 * zastávkami). Vrací minuty od teď pro zastávky dosažitelné v horizontu.
 */
export function reachFrom(idx: NetworkIndex, origin: LatLon, o: ReachOptions): { stop: number; min: number }[] {
  const { data } = idx;
  const n = data.stops.length;
  const until = o.nowMs + o.horizonMin * 60_000;
  const best = new Float64Array(n).fill(Infinity);
  /** příjezd vozidlem (k nástupu je potřeba rezerva na přestup) */
  const byRide = new Uint8Array(n);
  const days = serviceDays(idx, o.nowMs);
  const transfer = (o.transferMin ?? 1) * 60_000;
  const heap: [number, number][] = [];
  const push = (t: number, s: number) => {
    heap.push([t, s]);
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
  const relax = (s: number, t: number, ride: boolean) => {
    if (t > until || t >= best[s]) return;
    best[s] = t;
    byRide[s] = ride ? 1 : 0;
    push(t, s);
  };

  const accessM = o.accessM ?? 900;
  for (let s = 0; s < n; s++) {
    const d = haversine(origin, data.stops[s]);
    if (d <= accessM) relax(s, o.nowMs + walkMinutes(d, o.walkSpeedKmh, o.detour) * 60_000, false);
  }

  const boarded = new Set<number>(); // vzor+spoj už projetý (nemá smysl znovu)
  while (heap.length) {
    const [t, s] = pop();
    if (t > best[s]) continue;
    const ready = t + (byRide[s] ? transfer : 0);
    for (const v of idx.visits[s]) {
      const pat = data.patterns[v.p];
      const [trip] = nextTrips(pat, v.pos, ready, days, 1, until);
      if (!trip) continue;
      const key = v.p * 1e7 + Math.round(trip.start / 60_000) % 1e7;
      if (boarded.has(key * 1000 + v.pos)) continue;
      boarded.add(key * 1000 + v.pos);
      for (let k = v.pos + 1; k < pat.stops.length; k++) relax(pat.stops[k], trip.start + pat.offsets[k] * 60_000, true);
    }
    for (const link of idx.neighbors[s]) relax(link.to, t + link.walkMin * 60_000, false);
  }
  const out: { stop: number; min: number }[] = [];
  for (let s = 0; s < n; s++) if (best[s] <= until) out.push({ stop: s, min: Math.round(((best[s] - o.nowMs) / 60_000) * 10) / 10 });
  return out;
}
