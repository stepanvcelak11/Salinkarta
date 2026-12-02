import { haversine, walkMinutes } from "../geo";
import { dayTypeFor, pragueMidnight } from "../time";
import type { Connection, LatLon, Leg, Platform, Stop } from "../types";
import type { NetworkData, Pattern } from "./model";

interface StopVisit {
  p: number;
  pos: number;
}

/** Pěší přesun mezi dvěma různými zastávkami (stanicemi) při přestupu. */
export interface WalkLink {
  to: number;
  walkMin: number;
  distanceM: number;
  official: boolean;
}

export interface NetworkIndex {
  data: NetworkData;
  byId: Map<string, number>;
  visits: StopVisit[][];
  /** výskyty stanice ve vzorech od 2. pozice (kde lze vystoupit) */
  alights: StopVisit[][];
  /** (z nástupiště, na nástupiště) → oficiální min. čas přestupu v minutách */
  transferTimes: Map<number, number>;
  /** stanice → sousední stanice dosažitelné pěšky (přestup mezi různě pojmenovanými zastávkami) */
  neighbors: WalkLink[][];
  /** epoch ms pražské půlnoci prvního dne přesného kalendáře (nebo null) */
  datedStartMs: number | null;
}

const pairKey = (a: number, b: number) => a * 1_000_000 + b;
/** do jaké vzdálenosti nabízet pěší přestup mezi různými zastávkami, když chybí oficiální údaj */
const NEIGHBOR_RADIUS_M = 250;

export function indexNetwork(data: NetworkData): NetworkIndex {
  const byId = new Map<string, number>();
  data.stops.forEach((s, i) => byId.set(s.id, i));
  const visits: StopVisit[][] = data.stops.map(() => []);
  const alights: StopVisit[][] = data.stops.map(() => []);
  const platformStation = new Map<number, number>();
  data.patterns.forEach((pattern, p) => {
    pattern.stops.forEach((s, pos) => {
      if (pos < pattern.stops.length - 1) visits[s].push({ p, pos });
      if (pos > 0) alights[s].push({ p, pos });
      const pl = pattern.platforms?.[pos];
      if (pl !== undefined && pl >= 0) platformStation.set(pl, s);
    });
  });
  const transferTimes = new Map<number, number>();
  const linkMap = data.stops.map(() => new Map<number, WalkLink>());
  const t = data.transfers ?? [];
  for (let i = 0; i + 2 < t.length; i += 3) {
    transferTimes.set(pairKey(t[i], t[i + 1]), t[i + 2]);
    const a = platformStation.get(t[i]);
    const b = platformStation.get(t[i + 1]);
    if (a === undefined || b === undefined || a === b) continue;
    const prev = linkMap[a].get(b);
    if (!prev || prev.walkMin > t[i + 2]) linkMap[a].set(b, { to: b, walkMin: t[i + 2], distanceM: Math.round(haversine(data.stops[a], data.stops[b])), official: true });
  }
  // doplnění blízkých zastávek podle vzdálenosti (chůze + případné přecházení)
  for (let a = 0; a < data.stops.length; a++) {
    for (let b = 0; b < data.stops.length; b++) {
      if (a === b || linkMap[a].has(b)) continue;
      const d = haversine(data.stops[a], data.stops[b]);
      if (d > NEIGHBOR_RADIUS_M) continue;
      linkMap[a].set(b, { to: b, walkMin: Math.round((walkMinutes(d, 4.8, 1.3) + 1) * 10) / 10, distanceM: Math.round(d), official: false });
    }
  }
  const neighbors = linkMap.map((m) => [...m.values()].filter((l) => l.walkMin <= 10).sort((x, y) => x.walkMin - y.walkMin).slice(0, 8));
  let datedStartMs: number | null = null;
  if (data.datedStart && data.datedDays) {
    const [y, m, d] = data.datedStart.split("-").map(Number);
    datedStartMs = pragueMidnight(Date.UTC(y, m - 1, d, 12));
  }
  return { data, byId, visits, alights, transferTimes, neighbors, datedStartMs };
}

export interface ServiceDay {
  base: number; // epoch ms půlnoci provozního dne
  dayType: ReturnType<typeof dayTypeFor>;
  /** index dne v přesném kalendáři (nebo -1) */
  dateIdx: number;
}

export function serviceDays(idx: NetworkIndex, nowMs: number): ServiceDay[] {
  return [-1, 0, 1].map((shift) => {
    const base = pragueMidnight(nowMs, shift);
    let dateIdx = -1;
    if (idx.datedStartMs !== null && idx.data.datedDays) {
      const i = Math.round((base - idx.datedStartMs) / 86400_000);
      if (i >= 0 && i < idx.data.datedDays) dateIdx = i;
    }
    return { base, dayType: dayTypeFor(base + 12 * 3600_000), dateIdx };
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

const datedCache = new WeakMap<Pattern, Map<number, number[]>>();

/** Výjezdy vzoru v daný provozní den – přesně podle kalendáře, jinak podle typu dne. */
export function timesFor(pattern: Pattern, day: ServiceDay): number[] {
  if (day.dateIdx < 0 || !pattern.dated) return pattern.times[day.dayType] ?? [];
  let byDay = datedCache.get(pattern);
  if (!byDay) {
    byDay = new Map();
    datedCache.set(pattern, byDay);
  }
  let list = byDay.get(day.dateIdx);
  if (!list) {
    const bit = 1 << day.dateIdx;
    const merged: number[] = [];
    for (const [mask, times] of pattern.dated) if (mask & bit) merged.push(...times);
    list = [...new Set(merged)].sort((a, b) => a - b);
    byDay.set(day.dateIdx, list);
  }
  return list;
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
    const times = timesFor(pattern, day);
    if (times.length === 0) continue;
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
    patternId: pattern.id,
    fromPos,
    path: pattern.stops.slice(fromPos, toPos + 1).map((si, i) => {
      const st = idx.data.stops[si];
      // poloha nástupiště (pokud je známá a ne jen odhadnutá) – trasa pak sedí na koleje/silnici
      const pl = platformAt(idx, pattern, fromPos + i);
      const at = pl && !pl.approximate ? pl : st;
      return { name: st.name, lat: at.lat, lon: at.lon, time: trip.start + pattern.offsets[fromPos + i] * 60_000 };
    }),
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
  const days = serviceDays(idx, fromMs);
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
  /** max. počet přestupů (1 nebo 2, výchozí 2) */
  maxTransfers?: 1 | 2;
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

/**
 * Pěší přestup mezi dvěma nástupišti / zastávkami: kolik minut je potřeba podle stylu cestování
 * a informace pro zobrazení.
 */
function transferNeed(idx: NetworkIndex, options: RouteOptions, fromPl: number, toPl: number, link: WalkLink | null): { needMin: number; info: TransferEstimate } {
  let info: TransferEstimate;
  if (link) {
    const official = fromPl >= 0 && toPl >= 0 ? idx.transferTimes.get(pairKey(fromPl, toPl)) : undefined;
    info = official !== undefined ? { walkMin: official, distanceM: link.distanceM, official: true } : { walkMin: link.walkMin, distanceM: link.distanceM, official: link.official };
  } else info = transferWalk(idx, fromPl, toPl);
  const needMin = Math.max(options.transferMin, info.walkMin * (options.transferWalkFactor ?? 1) + (options.transferBufferMin ?? 0));
  return { needMin, info };
}

function annotateTransfer(leg: Leg, info: TransferEstimate) {
  leg.transferWalkMin = info.walkMin;
  leg.transferDistanceM = info.distanceM === null ? null : Math.round(info.distanceM);
  leg.transferOfficial = info.official;
}

/**
 * Vyhledá přímé spoje a spoje s jedním či dvěma přestupy z výchozí zastávky k cílovým souřadnicím.
 * Přestupovat lze na stejné zastávce i pěšky na sousední zastávku (oficiální časy IDS JMK / vzdálenost).
 */
export function findConnections(idx: NetworkIndex, originId: string, target: LatLon, options: RouteOptions): Connection[] {
  const origin = idx.byId.get(originId);
  if (origin === undefined) return [];
  const fromMs = options.fromMs ?? options.nowMs;
  const untilMs = fromMs + options.horizonMin * 60_000;
  const days = serviceDays(idx, fromMs);
  const patternOk = options.patternFilter ?? (() => true);
  const targets = (
    options.targetStopIds && options.targetStopIds.length > 0
      ? explicitTargets(idx, options.targetStopIds, target, options.walkSpeedKmh, options.detour)
      : targetStops(idx, target, options.targetRadiusM, options.walkSpeedKmh, options.detour)
  ).filter((t) => t.index !== origin);
  if (targets.length === 0) return [];
  const targetWalk = new Map(targets.map((t) => [t.index, t.walkMin]));

  // vzor -> pozice, kde lze vystoupit u cíle
  const destByPattern = new Map<number, DestHit[]>();
  for (const [stopIdx, walkMin] of targetWalk) {
    for (const v of idx.alights[stopIdx]) {
      if (!patternOk(idx.data.patterns[v.p])) continue;
      const list = destByPattern.get(v.p) ?? [];
      list.push({ pos: v.pos, walkMin });
      destByPattern.set(v.p, list);
    }
  }

  // přestupní zastávky do „cílových“ vzorů: stanice -> [{vzor, pozice nástupu}]
  const transferAt = new Map<number, { p: number; pos: number }[]>();
  for (const [p, hits] of destByPattern) {
    const pattern = idx.data.patterns[p];
    const maxPos = Math.max(...hits.map((h) => h.pos));
    for (let pos = 0; pos < maxPos; pos++) {
      const st = pattern.stops[pos];
      const list = transferAt.get(st) ?? [];
      list.push({ p, pos });
      transferAt.set(st, list);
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

  const penaltyMs = (options.transferPenaltyMin ?? 3) * 60_000;
  const results = new Map<string, Connection>();
  /** nejlepší zobecněný příjezd pro každý odjezd z výchozí zastávky – levné předfiltrování kandidátů */
  const bestByDep = new Map<string, number>();
  const worthIt = (depKey: string, arrival: number, transfers: number) => {
    const g = arrival + transfers * penaltyMs;
    const prev = bestByDep.get(depKey);
    if (prev !== undefined && prev <= g) return false;
    bestByDep.set(depKey, g);
    return true;
  };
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

  /** z dané stanice lze přestoupit na ni samotnou nebo dojít na sousední */
  const boardStations = (st: number): { station: number; link: WalkLink | null }[] => [{ station: st, link: null }, ...idx.neighbors[st].map((l) => ({ station: l.to, link: l }))];
  const canFinishAt = (st: number) => transferAt.has(st) || idx.neighbors[st].some((l) => transferAt.has(l.to));

  /** dokončení cesty: z (pattern A, pozice k, příjezd) přestup do cílového vzoru; úseky se staví až při zlepšení */
  const finish = (depKey: string, prevCount: number, prevLegs: () => Leg[], fromPattern: Pattern, k: number, arriveAt: number) => {
    const st = fromPattern.stops[k];
    for (const { station, link } of boardStations(st)) {
      const opts = transferAt.get(station);
      if (!opts) continue;
      for (const o of opts) {
        const second = idx.data.patterns[o.p];
        if (second.line === fromPattern.line) continue;
        const exit2 = bestExit(o.p, o.pos);
        if (!exit2) continue;
        const { needMin, info } = transferNeed(idx, options, fromPattern.platforms?.[k] ?? -1, second.platforms?.[o.pos] ?? -1, link);
        const next = nextTrips(second, o.pos, arriveAt + Math.ceil(needMin * 60) * 1000, days, 1, untilMs + 60 * 60_000);
        if (next.length === 0) continue;
        const arrival = next[0].start + second.offsets[exit2.pos] * 60_000 + Math.round(exit2.walkMin) * 60_000;
        if (!worthIt(depKey, arrival, prevCount)) continue;
        const leg = makeLeg(idx, o.p, o.pos, exit2.pos, next[0]);
        annotateTransfer(leg, info);
        push([...prevLegs(), leg], exit2.walkMin);
      }
    }
  };

  // odjezdy z výchozí zastávky
  const originTrips: { visit: StopVisit; pattern: Pattern; trip: Trip; depKey: string; dep: number }[] = [];
  for (const visit of idx.visits[origin]) {
    const pattern = idx.data.patterns[visit.p];
    if (!patternOk(pattern)) continue;
    for (const trip of nextTrips(pattern, visit.pos, fromMs, days, options.departuresPerPattern, untilMs)) {
      const dep = trip.start + pattern.offsets[visit.pos] * 60_000;
      originTrips.push({ visit, pattern, trip, dep, depKey: `${pattern.line}@${dep}` });
    }
  }

  // přímé spoje a jeden přestup
  for (const { visit, pattern, trip, depKey } of originTrips) {
    const exit = bestExit(visit.p, visit.pos);
    if (exit) {
      const arrival = trip.start + pattern.offsets[exit.pos] * 60_000 + Math.round(exit.walkMin) * 60_000;
      if (worthIt(depKey, arrival, 0)) push([makeLeg(idx, visit.p, visit.pos, exit.pos, trip)], exit.walkMin);
    }
    for (let k = visit.pos + 1; k < pattern.stops.length; k++) {
      if (!canFinishAt(pattern.stops[k])) continue;
      finish(depKey, 1, () => [makeLeg(idx, visit.p, visit.pos, k, trip)], pattern, k, trip.start + pattern.offsets[k] * 60_000);
    }
  }

  // dva přestupy – jen když předchozí kola nenašla dost spojů (typicky cesty z okraje na okraj)
  // stačí, když máme aspoň 2 spoje a nejrychlejší cesta trvá do 30 min (delší cesty mívají lepší variantu se 2 přestupy)
  const bestArrival = Math.min(...[...results.values()].map((c) => c.arrival));
  const enough = results.size >= 2 && bestArrival - fromMs <= 30 * 60_000;
  if (options.maxTransfers !== 1 && !enough) {
    const seen = new Set<string>();
    const firstTrips = [...originTrips].sort((a, b) => a.dep - b.dep).filter((o) => (seen.has(o.depKey) ? false : (seen.add(o.depKey), true))).slice(0, 8);
    for (const { visit, pattern, trip, depKey } of firstTrips) {
      const labels = new Map<number, { arr: number; k: number; p: number; boardPos: number; pos: number; start: number; info: TransferEstimate }>();
      for (let k = visit.pos + 1; k < pattern.stops.length; k++) {
        const arr1 = trip.start + pattern.offsets[k] * 60_000;
        for (const { station, link } of boardStations(pattern.stops[k])) {
          const triedLines = new Set<string>();
          for (const v of idx.visits[station]) {
            const mid = idx.data.patterns[v.p];
            if (mid.line === pattern.line || !patternOk(mid) || destByPattern.has(v.p)) continue;
            const { needMin, info } = transferNeed(idx, options, pattern.platforms?.[k] ?? -1, mid.platforms?.[v.pos] ?? -1, link);
            const nt = nextTrips(mid, v.pos, arr1 + Math.ceil(needMin * 60) * 1000, days, 1, untilMs);
            if (nt.length === 0) continue;
            const lineKey = `${mid.line}|${mid.headsign}|${nt[0].start + mid.offsets[v.pos] * 60_000}`;
            if (triedLines.has(lineKey)) continue;
            triedLines.add(lineKey);
            for (let m = v.pos + 1; m < mid.stops.length; m++) {
              const arr2 = nt[0].start + mid.offsets[m] * 60_000;
              const st = mid.stops[m];
              const prev = labels.get(st);
              if (prev && prev.arr <= arr2) continue;
              labels.set(st, { arr: arr2, k, p: v.p, boardPos: v.pos, pos: m, start: nt[0].start, info });
            }
          }
        }
      }
      for (const lab of labels.values()) {
        const midPattern = idx.data.patterns[lab.p];
        if (!canFinishAt(midPattern.stops[lab.pos])) continue;
        finish(
          depKey,
          2,
          () => {
            const legB = makeLeg(idx, lab.p, lab.boardPos, lab.pos, { start: lab.start });
            annotateTransfer(legB, lab.info);
            return [makeLeg(idx, visit.p, visit.pos, lab.k, trip), legB];
          },
          midPattern,
          lab.pos,
          lab.arr,
        );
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
  const minGap = (c: Connection) => (c.legs.length > 1 ? Math.min(...c.legs.slice(1).map((l, i) => l.departure - c.legs[i].arrival)) : Infinity);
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
