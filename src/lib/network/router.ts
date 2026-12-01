import { haversine, walkMinutes } from "../geo";
import type { Platform } from "../types";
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
  /** (z nástupiště, na nástupiště) → oficiální min. čas přestupu v minutách */
  transferTimes: Map<number, number>;
}

const pairKey = (a: number, b: number) => a * 1_000_000 + b;

export function indexNetwork(data: NetworkData): NetworkIndex {
  const byId = new Map<string, number>();
  data.stops.forEach((s, i) => byId.set(s.id, i));
  const visits: StopVisit[][] = data.stops.map(() => []);
  data.patterns.forEach((pattern, p) => {
    pattern.stops.forEach((s, pos) => {
      if (pos < pattern.stops.length - 1) visits[s].push({ p, pos });
    });
  });
  const transferTimes = new Map<number, number>();
  const t = data.transfers ?? [];
  for (let i = 0; i + 2 < t.length; i += 3) transferTimes.set(pairKey(t[i], t[i + 1]), t[i + 2]);
  return { data, byId, visits, transferTimes };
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

export interface TransferEstimate {
  /** odhad docházky mezi nástupišti (min) */
  walkMin: number;
  distanceM: number | null;
  official: boolean;
}

/**
 * Docházka při přestupu mezi dvěma nástupišti: oficiální údaj IDS JMK, jinak odhad
 * ze vzdálenosti nástupišť (nad ~35 m počítá s přecházením ulice / semaforem).
 */
export function transferWalk(idx: NetworkIndex, fromPlatform: number, toPlatform: number): TransferEstimate {
  const a: Platform | undefined = idx.data.platforms[fromPlatform];
  const b: Platform | undefined = idx.data.platforms[toPlatform];
  const distanceM = a && b ? haversine(a, b) : null;
  const official = fromPlatform >= 0 && toPlatform >= 0 ? idx.transferTimes.get(pairKey(fromPlatform, toPlatform)) : undefined;
  if (official !== undefined) return { walkMin: official, distanceM, official: true };
  if (fromPlatform === toPlatform && fromPlatform >= 0) return { walkMin: 0, distanceM: 0, official: false };
  if (distanceM === null) return { walkMin: 1.5, distanceM: null, official: false };
  const walk = distanceM <= 15 ? 0.5 : walkMinutes(distanceM, 4.8, 1.3) + (distanceM > 35 ? 1 : 0);
  return { walkMin: Math.round(walk * 10) / 10, distanceM, official: false };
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

/** Uživatelem zvolené cílové zastávky; chůze se počítá k souřadnicím cíle (max. 20 min). */
export function explicitTargets(idx: NetworkIndex, ids: string[], target: LatLon, walkSpeedKmh: number, detour: number): TargetStop[] {
  const out: TargetStop[] = [];
  for (const id of ids) {
    const index = idx.byId.get(id);
    if (index === undefined) continue;
    const stop = idx.data.stops[index];
    const distanceM = haversine(stop, target);
    out.push({ index, stop, distanceM, walkMin: Math.min(20, walkMinutes(distanceM, walkSpeedKmh, detour)) });
  }
  return out;
}

export interface BoardDeparture {
  id: string;
  line: string;
  mode: Leg["mode"];
  night: boolean;
  headsign: string;
  departure: number;
  platform: Platform | null;
}

/** Odjezdová tabule: všechny odjezdy ze zastávky v časovém okně. */
export function departuresFrom(idx: NetworkIndex, stopId: string, fromMs: number, horizonMin: number, limit: number): BoardDeparture[] {
  const s = idx.byId.get(stopId);
  if (s === undefined) return [];
  const days = serviceDays(fromMs);
  const untilMs = fromMs + horizonMin * 60_000;
  const seen = new Set<string>();
  const out: BoardDeparture[] = [];
  for (const v of idx.visits[s]) {
    const pattern = idx.data.patterns[v.p];
    for (const trip of nextTrips(pattern, v.pos, fromMs, days, 12, untilMs)) {
      const departure = trip.start + pattern.offsets[v.pos] * 60_000;
      const key = `${pattern.line}|${pattern.headsign}|${departure}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id: key, line: pattern.line, mode: pattern.mode, night: pattern.night, headsign: pattern.headsign, departure, platform: platformAt(idx, pattern, v.pos) });
    }
  }
  return out.sort((a, b) => a.departure - b.departure).slice(0, limit);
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
  /** „cena“ jednoho přestupu v minutách při výběru spojů (výchozí 3) */
  transferPenaltyMin?: number;
  /** násobek docházky mezi nástupišti (výchozí 1) */
  transferWalkFactor?: number;
  /** rezerva k docházce při přestupu (min, výchozí 0) */
  transferBufferMin?: number;
  /** konkrétní cílové zastávky (místo okruhu kolem cíle) */
  targetStopIds?: string[];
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
  const targets = (
    options.targetStopIds && options.targetStopIds.length > 0
      ? explicitTargets(idx, options.targetStopIds, target, options.walkSpeedKmh, options.detour)
      : targetStops(idx, target, options.targetRadiusM, options.walkSpeedKmh, options.detour)
  ).filter((t) => t.index !== origin);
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
          const tw = transferWalk(idx, pattern.platforms?.[k] ?? -1, second.platforms?.[o.pos] ?? -1);
          const needMin = Math.max(options.transferMin, tw.walkMin * (options.transferWalkFactor ?? 1) + (options.transferBufferMin ?? 0));
          const next = nextTrips(second, o.pos, arriveAt + Math.ceil(needMin * 60) * 1000, days, 1, untilMs + 60 * 60_000);
          if (next.length === 0) continue;
          const leg2 = makeLeg(idx, o.p, o.pos, exit2.pos, next[0]);
          leg2.transferWalkMin = tw.walkMin;
          leg2.transferDistanceM = tw.distanceM === null ? null : Math.round(tw.distanceM);
          leg2.transferOfficial = tw.official;
          push([makeLeg(idx, visit.p, visit.pos, k, trip), leg2], exit2.walkMin);
        }
      }
    }
  }

  return selectConnections([...results.values()], options.limit, options.maxSpreadMin ?? 75, options.transferPenaltyMin ?? 3);
}

/**
 * Odstraní dominované spoje a vrátí nejbližší odjezdy.
 * Spoje se porovnávají podle „zobecněného příjezdu“ = příjezd + přestupy × penalizace,
 * takže přestup vyhraje nad přímým spojem, jen když ušetří víc než penalizaci.
 */
export function selectConnections(all: Connection[], limit: number, maxSpreadMin = 75, transferPenaltyMin = 3): Connection[] {
  const g = (c: Connection) => c.arrival + c.transfers * transferPenaltyMin * 60_000;
  // pro každý odjezd z výchozí zastávky ponecháme nejlepší variantu
  const byDeparture = new Map<string, Connection>();
  for (const c of all) {
    const key = `${c.legs[0].line}@${c.departure}`;
    const prev = byDeparture.get(key);
    if (!prev || g(c) < g(prev) || (g(c) === g(prev) && c.arrival < prev.arrival)) byDeparture.set(key, c);
  }
  const candidates = [...byDeparture.values()];
  const nonDominated = candidates.filter(
    (c) =>
      !candidates.some(
        (o) =>
          o !== c &&
          o.departure >= c.departure &&
          g(o) <= g(c) &&
          (o.departure > c.departure || g(o) < g(c) || o.transfers < c.transfers),
      ),
  );
  // stejný odjezd i příjezd různými linkami (např. 1/25/37 na stejný přestup) → jen jedna varianta,
  // a to ta s nejdelším časem na přestup
  const minGap = (c: Connection) => (c.legs.length > 1 ? c.legs[1].departure - c.legs[0].arrival : Infinity);
  const unique = new Map<string, Connection>();
  for (const c of nonDominated) {
    const key = `${c.departure}|${c.arrival}|${c.transfers}|${c.legs[c.legs.length - 1].line}`;
    const prev = unique.get(key);
    if (!prev || minGap(c) > minGap(prev)) unique.set(key, c);
  }
  const deduped = [...unique.values()];
  nonDominated.length = 0;
  nonDominated.push(...deduped);
  nonDominated.sort((a, b) => a.departure - b.departure || a.arrival - b.arrival);
  if (nonDominated.length === 0) return [];
  const best = Math.min(...nonDominated.map(g));
  return nonDominated.filter((c) => g(c) - best <= maxSpreadMin * 60_000).slice(0, limit);
}
