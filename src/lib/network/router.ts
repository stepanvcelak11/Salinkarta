import { haversine, walkMinutes } from "../geo";
import { dayTypeFor, pragueMidnight } from "../time";
import type { Connection, LatLon, Leg, Stop } from "../types";
import type { NetworkData, Pattern } from "./model";

interface StopVisit {
  p: number;
  pos: number;
}

export interface NetworkIndex {
  data: NetworkData;
  byId: Map<string, number>;
  visits: StopVisit[][];
}

export function indexNetwork(data: NetworkData): NetworkIndex {
  const byId = new Map<string, number>();
  data.stops.forEach((s, i) => byId.set(s.id, i));
  const visits: StopVisit[][] = data.stops.map(() => []);
  data.patterns.forEach((pattern, p) => {
    pattern.stops.forEach((s, pos) => {
      if (pos < pattern.stops.length - 1) visits[s].push({ p, pos });
    });
  });
  return { data, byId, visits };
}

interface ServiceDay {
  base: number; // epoch ms půlnoci provozního dne
  dayType: ReturnType<typeof dayTypeFor>;
}

function serviceDays(nowMs: number): ServiceDay[] {
  return [-1, 0, 1].map((shift) => {
    const base = pragueMidnight(nowMs, shift);
    return { base, dayType: dayTypeFor(base + 12 * 3600_000) };
  });
}

function lowerBound(arr: number[], value: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface Trip {
  /** epoch ms výjezdu spoje z první zastávky vzoru */
  start: number;
}

/** Nejbližší spoje vzoru odjíždějící z pozice pos v čase ≥ fromMs. */
export function nextTrips(pattern: Pattern, pos: number, fromMs: number, days: ServiceDay[], count: number, untilMs: number): Trip[] {
  const out: Trip[] = [];
  const offset = pattern.offsets[pos];
  for (const day of days) {
    const times = pattern.times[day.dayType];
    if (!times || times.length === 0) continue;
    const threshold = (fromMs - day.base) / 60_000 - offset;
    let i = lowerBound(times, threshold);
    let taken = 0;
    while (i < times.length && taken < count) {
      const start = day.base + times[i] * 60_000;
      if (start + offset * 60_000 > untilMs) break;
      out.push({ start });
      i++;
      taken++;
    }
  }
  out.sort((a, b) => a.start - b.start);
  // duplicitní výjezdy (stejný čas z různých dnů) odstraníme
  const uniq: Trip[] = [];
  for (const t of out) if (uniq.length === 0 || uniq[uniq.length - 1].start !== t.start) uniq.push(t);
  return uniq.slice(0, count);
}

export function platformAt(idx: NetworkIndex, pattern: Pattern, pos: number) {
  const i = pattern.platforms?.[pos] ?? -1;
  return i >= 0 ? (idx.data.platforms[i] ?? null) : null;
}

function makeLeg(idx: NetworkIndex, p: number, fromPos: number, toPos: number, trip: Trip): Leg {
  const pattern = idx.data.patterns[p];
  const from = idx.data.stops[pattern.stops[fromPos]];
  const to = idx.data.stops[pattern.stops[toPos]];
  return {
    line: pattern.line,
    mode: pattern.mode,
    night: pattern.night,
    headsign: pattern.headsign,
    fromStopId: from.id,
    fromStopName: from.name,
    toStopId: to.id,
    toStopName: to.name,
    departure: trip.start + pattern.offsets[fromPos] * 60_000,
    arrival: trip.start + pattern.offsets[toPos] * 60_000,
    delayMin: null,
    stopsCount: toPos - fromPos,
    fromPlatform: platformAt(idx, pattern, fromPos),
  };
}

export interface TargetStop {
  index: number;
  stop: Stop;
  distanceM: number;
  walkMin: number;
}

/** Zastávky v docházkové vzdálenosti od cíle (min. 3 nejbližší, aby šlo vždy něco najít). */
export function targetStops(idx: NetworkIndex, target: LatLon, radiusM: number, walkSpeedKmh: number, detour: number): TargetStop[] {
  const all = idx.data.stops
    .map((stop, index) => {
      const distanceM = haversine(stop, target);
      return { index, stop, distanceM, walkMin: walkMinutes(distanceM, walkSpeedKmh, detour) };
    })
    .sort((a, b) => a.distanceM - b.distanceM);
  const inRadius = all.filter((s) => s.distanceM <= radiusM);
  if (inRadius.length >= 1) return inRadius.slice(0, 12);
  return all.filter((s) => s.distanceM <= 2500).slice(0, 3);
}

export interface RouteOptions {
  nowMs: number;
  limit: number;
  horizonMin: number;
  /** kolik nejbližších odjezdů každého vzoru z výchozí zastávky zkoumat */
  departuresPerPattern: number;
  transferMin: number;
  walkSpeedKmh: number;
  detour: number;
  targetRadiusM: number;
  patternFilter?: (p: Pattern) => boolean;
  /** hledat spoje odjíždějící od tohoto času (výchozí nowMs) */
  fromMs?: number;
  /** max. rozdíl příjezdu oproti nejrychlejšímu spoji (min), výchozí 75 */
  maxSpreadMin?: number;
}

export const DEFAULT_ROUTE_OPTIONS: Omit<RouteOptions, "nowMs"> = {
  limit: 4,
  horizonMin: 150,
  departuresPerPattern: 4,
  transferMin: 2,
  walkSpeedKmh: 4.8,
  detour: 1.25,
  targetRadiusM: 650,
};

interface DestHit {
  pos: number;
  walkMin: number;
}

function connectionId(legs: Leg[]): string {
  return legs.map((l) => `${l.line}@${l.fromStopId}@${l.departure}`).join("|");
}

/** Vyhledá přímé spoje a spoje s jedním přestupem z výchozí zastávky k cílovým souřadnicím. */
export function findConnections(idx: NetworkIndex, originId: string, target: LatLon, options: RouteOptions): Connection[] {
  const origin = idx.byId.get(originId);
  if (origin === undefined) return [];
  const fromMs = options.fromMs ?? options.nowMs;
  const untilMs = fromMs + options.horizonMin * 60_000;
  const days = serviceDays(fromMs);
  const patternOk = options.patternFilter ?? (() => true);
  const targets = targetStops(idx, target, options.targetRadiusM, options.walkSpeedKmh, options.detour).filter((t) => t.index !== origin);
  if (targets.length === 0) return [];

  // vzor -> pozice, kde lze vystoupit u cíle
  const destByPattern = new Map<number, DestHit[]>();
  for (const t of targets) {
    idx.data.patterns.forEach((pattern, p) => {
      if (!patternOk(pattern)) return;
      pattern.stops.forEach((s, pos) => {
        if (s === t.index && pos > 0) {
          const list = destByPattern.get(p) ?? [];
          list.push({ pos, walkMin: t.walkMin });
          destByPattern.set(p, list);
        }
      });
    });
  }

  // přestupní zastávky: stop -> [{vzor, pozice nástupu}]
  const transferAt = new Map<number, { p: number; pos: number }[]>();
  for (const [p, hits] of destByPattern) {
    const pattern = idx.data.patterns[p];
    const maxPos = Math.max(...hits.map((h) => h.pos));
    for (let pos = 0; pos < maxPos; pos++) {
      const s = pattern.stops[pos];
      const list = transferAt.get(s) ?? [];
      list.push({ p, pos });
      transferAt.set(s, list);
    }
  }

  const bestExit = (p: number, afterPos: number): DestHit | null => {
    const hits = destByPattern.get(p);
    if (!hits) return null;
    const pattern = idx.data.patterns[p];
    let best: DestHit | null = null;
    let bestCost = Infinity;
    for (const h of hits) {
      if (h.pos <= afterPos) continue;
      const cost = pattern.offsets[h.pos] + h.walkMin;
      if (cost < bestCost) {
        bestCost = cost;
        best = h;
      }
    }
    return best;
  };

  const results = new Map<string, Connection>();
  const push = (legs: Leg[], walkMin: number) => {
    const id = connectionId(legs);
    const last = legs[legs.length - 1];
    const conn: Connection = {
      id,
      legs,
      walkToTargetMin: Math.round(walkMin),
      departure: legs[0].departure,
      arrival: last.arrival + Math.round(walkMin) * 60_000,
      transfers: legs.length - 1,
    };
    const prev = results.get(id);
    if (!prev || prev.arrival > conn.arrival) results.set(id, conn);
  };

  for (const visit of idx.visits[origin]) {
    const pattern = idx.data.patterns[visit.p];
    if (!patternOk(pattern)) continue;
    const trips = nextTrips(pattern, visit.pos, fromMs, days, options.departuresPerPattern, untilMs);
    if (trips.length === 0) continue;

    // přímé spojení
    const exit = bestExit(visit.p, visit.pos);
    if (exit) {
      for (const trip of trips) push([makeLeg(idx, visit.p, visit.pos, exit.pos, trip)], exit.walkMin);
    }

    // jeden přestup
    for (const trip of trips) {
      for (let k = visit.pos + 1; k < pattern.stops.length; k++) {
        const s = pattern.stops[k];
        const options2 = transferAt.get(s);
        if (!options2) continue;
        const arriveAt = trip.start + pattern.offsets[k] * 60_000;
        for (const o of options2) {
          const second = idx.data.patterns[o.p];
          if (second.line === pattern.line) continue;
          const exit2 = bestExit(o.p, o.pos);
          if (!exit2) continue;
          const next = nextTrips(second, o.pos, arriveAt + options.transferMin * 60_000, days, 1, untilMs + 60 * 60_000);
          if (next.length === 0) continue;
          push([makeLeg(idx, visit.p, visit.pos, k, trip), makeLeg(idx, o.p, o.pos, exit2.pos, next[0])], exit2.walkMin);
        }
      }
    }
  }

  return selectConnections([...results.values()], options.limit, options.maxSpreadMin ?? 75);
}

/** Odstraní dominované spoje a vrátí nejbližší odjezdy. */
export function selectConnections(all: Connection[], limit: number, maxSpreadMin = 75): Connection[] {
  // pro každý odjezd z výchozí zastávky ponecháme nejlepší variantu
  const byDeparture = new Map<string, Connection>();
  for (const c of all) {
    const key = `${c.legs[0].line}@${c.departure}`;
    const prev = byDeparture.get(key);
    if (!prev || c.arrival < prev.arrival || (c.arrival === prev.arrival && c.transfers < prev.transfers)) byDeparture.set(key, c);
  }
  const candidates = [...byDeparture.values()];
  const nonDominated = candidates.filter(
    (c) =>
      !candidates.some(
        (o) =>
          o !== c &&
          o.departure >= c.departure &&
          o.arrival <= c.arrival &&
          o.transfers <= c.transfers &&
          (o.departure > c.departure || o.arrival < c.arrival || o.transfers < c.transfers),
      ),
  );
  nonDominated.sort((a, b) => a.departure - b.departure || a.arrival - b.arrival);
  if (nonDominated.length === 0) return [];
  const bestArrival = Math.min(...nonDominated.map((c) => c.arrival));
  return nonDominated.filter((c) => c.arrival - bestArrival <= maxSpreadMin * 60_000).slice(0, limit);
}
