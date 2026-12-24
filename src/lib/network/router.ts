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
    if (!prev || prev.walkMin > t[i + 2])
      linkMap[a].set(b, {
        to: b,
        walkMin: t[i + 2],
        distanceM: Math.round(haversine(data.stops[a], data.stops[b])),
        official: true,
      });
  }
  // doplnění blízkých zastávek podle vzdálenosti (chůze + případné přecházení)
  for (let a = 0; a < data.stops.length; a++) {
    for (let b = 0; b < data.stops.length; b++) {
      if (a === b || linkMap[a].has(b)) continue;
      const d = haversine(data.stops[a], data.stops[b]);
      if (d > NEIGHBOR_RADIUS_M) continue;
      linkMap[a].set(b, {
        to: b,
        walkMin: Math.round((walkMinutes(d, 4.8, 1.3) + 1) * 10) / 10,
        distanceM: Math.round(d),
        official: false,
      });
    }
  }
  const neighbors = linkMap.map((m) =>
    [...m.values()]
      .filter((l) => l.walkMin <= 10)
      .sort((x, y) => x.walkMin - y.walkMin)
      .slice(0, 8),
  );
  let datedStartMs: number | null = null;
  if (data.datedStart && data.datedDays) {
    const [y, m, d] = data.datedStart.split("-").map(Number);
    datedStartMs = pragueMidnight(Date.UTC(y, m - 1, d, 12));
  }
  return {
    data,
    byId,
    visits,
    alights,
    transferTimes,
    neighbors,
    datedStartMs,
  };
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
      return {
        name: st.name,
        lat: at.lat,
        lon: at.lon,
        time: trip.start + pattern.offsets[fromPos + i] * 60_000,
      };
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
      return {
        index,
        stop,
        distanceM,
        walkMin: walkMinutes(distanceM, walkSpeedKmh, detour),
      };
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
    out.push({
      index,
      stop,
      distanceM,
      walkMin: Math.min(20, walkMinutes(distanceM, walkSpeedKmh, detour)),
    });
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
      out.push({
        id: key,
        line: pattern.line,
        mode: pattern.mode,
        night: pattern.night,
        headsign: pattern.headsign,
        departure,
        platform: platformAt(idx, pattern, v.pos),
      });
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
  /**
   * další výchozí zastávky v docházce (start z více zastávek najednou): `fromMs` = kdy tam nejdřív
   * jsi, `walkMin` = chůze z polohy (ukáže se u spoje), `shiftMin` = o kolik dřív musíš vyrazit
   * oproti hlavní zastávce (může být i záporné)
   */
  extraOrigins?: { id: string; fromMs: number; walkMin: number; shiftMin: number }[];
  /** max. počet přestupů (výchozí 3) */
  maxTransfers?: 1 | 2 | 3;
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
    info =
      official !== undefined
        ? { walkMin: official, distanceM: link.distanceM, official: true }
        : {
            walkMin: link.walkMin,
            distanceM: link.distanceM,
            official: link.official,
          };
  } else info = transferWalk(idx, fromPl, toPl);
  const needMin = Math.max(options.transferMin, info.walkMin * (options.transferWalkFactor ?? 1) + (options.transferBufferMin ?? 0));
  return { needMin, info };
}

function annotateTransfer(leg: Leg, info: TransferEstimate) {
  leg.transferWalkMin = info.walkMin;
  leg.transferDistanceM = info.distanceM === null ? null : Math.round(info.distanceM);
  leg.transferOfficial = info.official;
}

/** zpětné hrany sítě: do stanice b → [stanice a, nejkratší jízda/chůze a→b v ms] (pro dolní odhad doby do cíle) */
/** odjezdy z výchozí zastávky, které se zkoumají vždy */
const SOON_WINDOW_MS = 60 * 60_000;

const reverseCache = new WeakMap<NetworkIndex, Map<number, number>[]>();
function reverseEdges(idx: NetworkIndex): Map<number, number>[] {
  let rev = reverseCache.get(idx);
  if (rev) return rev;
  rev = idx.data.stops.map(() => new Map<number, number>());
  const add = (a: number, b: number, ms: number) => {
    const m = rev![b];
    const prev = m.get(a);
    if (prev === undefined || prev > ms) m.set(a, ms);
  };
  for (const pat of idx.data.patterns) {
    for (let i = 0; i + 1 < pat.stops.length; i++) add(pat.stops[i], pat.stops[i + 1], Math.max(0, pat.offsets[i + 1] - pat.offsets[i]) * 60_000);
  }
  idx.neighbors.forEach((links, a) => links.forEach((l) => add(a, l.to, l.walkMin * 60_000)));
  reverseCache.set(idx, rev);
  return rev;
}

/** Dolní odhad, za jak dlouho se lze ze stanice dostat do cíle (bez čekání a přestupů). */
function lowerBounds(idx: NetworkIndex, targets: [number, number][]): Float64Array {
  const rev = reverseEdges(idx);
  const dist = new Float64Array(idx.data.stops.length).fill(Infinity);
  const done = new Uint8Array(dist.length);
  for (const [s, w] of targets) dist[s] = Math.min(dist[s], Math.round(w) * 60_000);
  // sítí je pár set stanic – stačí jednoduchý Dijkstra bez haldy
  for (;;) {
    let u = -1;
    for (let i = 0; i < dist.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0) break;
    done[u] = 1;
    for (const [a, ms] of rev[u]) if (dist[u] + ms < dist[a]) dist[a] = dist[u] + ms;
  }
  return dist;
}

export interface Routes {
  /** vzory se stejnou posloupností zastávek (liší se jen jízdními dobami) */
  routes: { stops: number[]; members: number[]; hop: number[] }[];
  routeOf: Int32Array;
  /** vzor → číslo linky */
  lineId: Int32Array;
  /** stanice → [trasa, pozice], kde lze nastoupit */
  visits: { r: number; pos: number }[][];
}
const routesCache = new WeakMap<NetworkIndex, Routes>();
/** Vzory sloučené do tras – RAPTOR pak prochází každou trasu jednou, ne každou variantu jízdních dob. */
export function routesOf(idx: NetworkIndex): Routes {
  let out = routesCache.get(idx);
  if (out) return out;
  const byKey = new Map<string, number>();
  const routes: Routes["routes"] = [];
  const routeOf = new Int32Array(idx.data.patterns.length);
  const lineId = new Int32Array(idx.data.patterns.length);
  const ldKeys = new Map<string, number>();
  idx.data.patterns.forEach((pat, p) => {
    const key = pat.stops.join(",");
    let ri = byKey.get(key);
    if (ri === undefined) {
      ri = routes.length;
      byKey.set(key, ri);
      routes.push({
        stops: pat.stops,
        members: [],
        hop: pat.stops.slice(1).map(() => Infinity),
      });
    }
    const route = routes[ri];
    route.members.push(p);
    for (let i = 0; i + 1 < pat.stops.length; i++) route.hop[i] = Math.min(route.hop[i], Math.max(0, pat.offsets[i + 1] - pat.offsets[i]) * 60_000);
    routeOf[p] = ri;
    if (!ldKeys.has(pat.line)) ldKeys.set(pat.line, ldKeys.size);
    lineId[p] = ldKeys.get(pat.line)!;
  });
  const visits: Routes["visits"] = idx.data.stops.map(() => []);
  routes.forEach((route, r) => route.stops.forEach((s, pos) => pos < route.stops.length - 1 && visits[s].push({ r, pos })));
  out = { routes, routeOf, lineId, visits };
  routesCache.set(idx, out);
  return out;
}

/** Začátek nejbližšího spoje vzoru, který z pozice pos odjíždí v čase ≥ fromMs (nebo -1). */
function earliestTrip(pattern: Pattern, pos: number, fromMs: number, days: ServiceDay[], untilMs: number, times3: (d: number) => number[]): number {
  const offset = pattern.offsets[pos];
  let best = -1;
  for (let d = 0; d < days.length; d++) {
    const day = days[d];
    const times = times3(d);
    if (times.length === 0) continue;
    const i = lowerBound(times, (fromMs - day.base) / 60_000 - offset);
    if (i >= times.length) continue;
    const start = day.base + times[i] * 60_000;
    if (start + offset * 60_000 > untilMs) continue;
    if (best < 0 || start < best) best = start;
  }
  return best;
}

/**
 * Vyhledá přímé spoje a spoje s jedním či dvěma přestupy z výchozí zastávky k cílovým souřadnicím.
 * Přestupovat lze na stejné zastávce i pěšky na sousední zastávku (oficiální časy IDS JMK / vzdálenost).
 */
export function findConnections(idx: NetworkIndex, originId: string, target: LatLon, options: RouteOptions): Connection[] {
  const origin = idx.byId.get(originId);
  if (origin === undefined) return [];
  const fromMs = options.fromMs ?? options.nowMs;
  const extra = (options.extraOrigins ?? []).flatMap((e) => {
    const index = idx.byId.get(e.id);
    return index === undefined || index === origin ? [] : [{ ...e, index }];
  });
  const untilMs = fromMs + options.horizonMin * 60_000;
  const days = serviceDays(idx, fromMs);
  const patternOk = options.patternFilter ?? (() => true);
  const targets = (
    options.targetStopIds && options.targetStopIds.length > 0
      ? explicitTargets(idx, options.targetStopIds, target, options.walkSpeedKmh, options.detour)
      : targetStops(idx, target, options.targetRadiusM, options.walkSpeedKmh, options.detour)
  ).filter((t) => t.index !== origin);
  if (targets.length === 0) return [];
  // vedlejší výchozí zastávka, která je zároveň cílová, nemá smysl (tam dojdeš pěšky)
  for (let i = extra.length - 1; i >= 0; i--) if (targets.some((t) => t.index === extra[i].index)) extra.splice(i, 1);
  const targetWalk = new Map(targets.map((t) => [t.index, t.walkMin]));

  const targetList = [...targetWalk.entries()];
  const N = idx.data.stops.length;
  const maxRides = (options.maxTransfers ?? 3) + 1;
  const laterUntil = untilMs + 60 * 60_000;
  const results = new Map<string, Connection>();
  const push = (legs: Leg[], walkMin: number, from: { walkMin: number | undefined; dep: number; leave: number }) => {
    const id = connectionId(legs);
    const last = legs[legs.length - 1];
    const conn: Connection = {
      id,
      legs,
      walkToTargetMin: Math.round(walkMin),
      departure: legs[0].departure,
      arrival: last.arrival + Math.round(walkMin) * 60_000,
      transfers: legs.length - 1,
      ...(from.walkMin !== undefined ? { originWalkMin: Math.round(from.walkMin) } : {}),
    };
    if (from.leave !== from.dep) leaveShift.set(conn, from.dep - from.leave);
    const prev = results.get(id);
    if (!prev || prev.arrival > conn.arrival) results.set(id, conn);
  };

  /**
   * Přesné hledání (RAPTOR) pro každý odjezd z výchozí zastávky zvlášť: 1. jízda je daná, pak
   * kola po jednom přestupu (i pěšky na sousední zastávku). Z každého kola, které zlepší příjezd
   * do cíle, vznikne spoj – výběr mezi „rychleji“ a „méně přestupů“ udělá selectConnections.
   */
  interface Label {
    t: number;
    /** nástupiště příjezdu */
    pl: number;
    p: number;
    boardPos: number;
    alightPos: number;
    start: number;
    /** stanice (v předchozím kole), odkud se přestupovalo */
    prev: number;
    info: TransferEstimate | null;
  }
  /** `leave` = odjezd posunutý o rozdíl chůze – srovnatelný čas „kdy vyrazit“ mezi zastávkami */
  const originTrips: { o: number; walkMin: number | undefined; p: number; pos: number; start: number; dep: number; leave: number }[] = [];
  const seenDep = new Set<string>();
  for (const og of [{ index: origin, fromMs, walkMin: undefined as number | undefined, shiftMin: 0 }, ...extra]) {
    for (const visit of idx.visits[og.index]) {
      const pattern = idx.data.patterns[visit.p];
      if (!patternOk(pattern)) continue;
      for (const trip of nextTrips(pattern, visit.pos, og.fromMs, days, options.departuresPerPattern, untilMs)) {
        const dep = trip.start + pattern.offsets[visit.pos] * 60_000;
        // stejný spoj ve dvou vzorech (varianty trasy) – stačí jednou za vzor
        const k = `${og.index}@${visit.p}@${trip.start}`;
        if (seenDep.has(k)) continue;
        seenDep.add(k);
        originTrips.push({ o: og.index, walkMin: og.walkMin, p: visit.p, pos: visit.pos, start: trip.start, dep, leave: dep - og.shiftMin * 60_000 });
      }
    }
  }

  // rRAPTOR: odjezdy od nejpozdějšího; nejlepší příjezdy (po kolech) se mezi nimi sdílejí, takže
  // dřívější odjezd vytvoří spoj jen tehdy, když opravdu dorazí dřív (jinak je lepší počkat)
  // vzdálené odjezdy (řídké linky mají 4 spoje klidně na 3 hodiny) jen když blízkých není dost –
  // ukazuje se pár nejbližších spojů a každý odjezd navíc je celé hledání
  originTrips.sort((a, b) => a.leave - b.leave);
  const soonCount = originTrips.filter((o) => o.leave <= fromMs + SOON_WINDOW_MS).length;
  originTrips.length = Math.max(soonCount, Math.min(originTrips.length, options.limit * 3));
  // od nejpozdějšího vyražení: kdo vyrazí dřív, může vždy počkat na pozdější plán (sdílení je správné)
  originTrips.sort((a, b) => b.leave - a.leave || a.p - b.p);
  const tau = Array.from({ length: maxRides }, () => new Float64Array(N).fill(Infinity));
  const bestTarget = new Array<number>(maxRides).fill(Infinity);
  /** výjezdy vzorů po dnech – v rámci hledání se ptáme pořád dokola */
  const timesCache: (number[] | undefined)[] = [];
  const lb = lowerBounds(idx, targetList);
  const routes = routesOf(idx);
  /** dolní odhad doby do cíle po nástupu do trasy na dané pozici (trasy „opačným směrem“ hned odpadnou) */
  const routeLb = new Map<number, Float64Array>();
  const boardLb = (ri: number, pos: number) => {
    let arr = routeLb.get(ri);
    if (!arr) {
      const { stops, hop } = routes.routes[ri];
      arr = new Float64Array(stops.length).fill(Infinity);
      for (let m = stops.length - 2; m >= 0; m--) arr[m] = hop[m] + Math.min(arr[m + 1], lb[stops[m + 1]]);
      routeLb.set(ri, arr);
    }
    return arr[pos];
  };
  /** přestupní časy podle dvojice nástupišť / pěšího propojení – v rámci hledání se opakují */
  const needCache = new Map<number, { needMin: number; info: TransferEstimate }>();
  const PL = idx.data.platforms.length + 1;
  const need = (fromPl: number, toPl: number, link: WalkLink | null) => {
    const k = ((fromPl + 1) * PL + toPl + 1) * (N + 1) + (link ? link.to + 1 : 0);
    let v = needCache.get(k);
    if (!v) needCache.set(k, (v = transferNeed(idx, options, fromPl, toPl, link)));
    return v;
  };
  /** trasa -> nejmenší pozice, odkud ji v tomhle kole projít (-1 = nic) */
  const qPos = new Int32Array(routes.routes.length).fill(-1);
  /**
   * Hranice pro kolo r: spoj s r přestupy, který dorazí až po ní, by stejně vyřadil selectConnections
   * (pozdější nebo stejný odjezd s lepším příjezdem + penalizací za přestupy).
   */
  const penMs = (options.transferPenaltyMin ?? 3) * 60_000;
  const boundFor = (r: number) => {
    let b = Infinity;
    for (let q = 0; q < maxRides; q++) b = Math.min(b, bestTarget[q] + (q - r) * penMs);
    return b;
  };
  const ends = (l: Label) => l.alightPos === idx.data.patterns[l.p].stops.length - 1;
  /**
   * Přestup na stejnou linku má smysl, jen když nový spoj nepokračuje stejně jako ten, ze kterého
   * vystupuješ: spoj tu končí (zkrácený → další spoj dál), jede opačným směrem (popojet na
   * otočku / k zastávce, kde jede zpět), nebo jinou větví. Vystoupit a počkat na další spoj
   * stejným směrem je zbytečné.
   */
  const sameLineOk = (l: Label, m: number, pos: number) => {
    if (ends(l)) return true;
    const next = idx.data.patterns[l.p].stops[l.alightPos + 1];
    return next !== idx.data.patterns[m].stops[pos + 1];
  };
  const improve = (r: number, s: number, t: number) => {
    for (let q = r; q < maxRides && t < tau[q][s]; q++) tau[q][s] = t;
  };

  for (const ot of originTrips) {
    // ani v nejlepším případě nedorazí dřív než pozdější odjezd → přeskočit
    if (ot.leave + boardLb(routes.routeOf[ot.p], ot.pos) >= boundFor(0)) continue;
    const rounds: Map<number, Label>[] = [];
    /** nejlepší příjezd do cíle v tomhle běhu (s ≤ r jízdami) */
    let runBest = Infinity;
    const scanTarget = (labels: Map<number, Label>, round: number) => {
      let best: { s: number; arr: number; walk: number } | null = null;
      for (const [s, w] of targetList) {
        const l = labels.get(s);
        if (!l) continue;
        const arr = l.t + Math.round(w) * 60_000;
        if (!best || arr < best.arr) best = { s, arr, walk: w };
      }
      if (!best || best.arr >= runBest || best.arr >= bestTarget[round]) return;
      runBest = best.arr;
      for (let q = round; q < maxRides; q++) bestTarget[q] = Math.min(bestTarget[q], best.arr);
      // poskládat úseky zpětně
      const legs: Leg[] = [];
      let s = best.s;
      for (let r = round; r >= 0; r--) {
        const l = rounds[r].get(s)!;
        const leg = makeLeg(idx, l.p, l.boardPos, l.alightPos, {
          start: l.start,
        });
        if (l.info) annotateTransfer(leg, l.info);
        legs.unshift(leg);
        s = l.prev;
      }
      push(legs, best.walk, ot);
    };

    // 1. jízda: daný spoj z výchozí zastávky
    const bound0 = boundFor(0);
    const first = new Map<number, Label>();
    const fp = idx.data.patterns[ot.p];
    for (let m = ot.pos + 1; m < fp.stops.length; m++) {
      const s = fp.stops[m];
      const t = ot.start + fp.offsets[m] * 60_000;
      if (t >= tau[0][s] || t + lb[s] >= bound0) continue;
      improve(0, s, t);
      first.set(s, {
        t,
        pl: fp.platforms?.[m] ?? -1,
        p: ot.p,
        boardPos: ot.pos,
        alightPos: m,
        start: ot.start,
        prev: ot.o,
        info: null,
      });
    }
    rounds.push(first);
    scanTarget(first, 0);

    for (let r = 1; r < maxRides; r++) {
      const prevLabels = rounds[r - 1];
      if (prevLabels.size === 0) break;
      const bound = boundFor(r);
      // pěšky na sousední zastávku: pro každou stanici nejrychlejší příchod z některého příjezdu
      const walkIn = new Map<number, { src: number; link: WalkLink; t: number }>();
      const touched: number[] = [];
      const mark = (station: number) => {
        for (const v of routes.visits[station]) {
          const q = qPos[v.r];
          if (q < 0) touched.push(v.r);
          if (q < 0 || v.pos < q) qPos[v.r] = v.pos;
        }
      };
      for (const [st, lab] of prevLabels) {
        if (lab.t + lb[st] >= bound) continue;
        mark(st);
        for (const l of idx.neighbors[st]) {
          const t = lab.t + l.walkMin * 60_000;
          if (t + lb[l.to] >= bound) continue;
          const w = walkIn.get(l.to);
          if (!w || w.t > t) walkIn.set(l.to, { src: st, link: l, t });
        }
      }
      for (const st of walkIn.keys()) if (!prevLabels.has(st)) mark(st);

      const labels = new Map<number, Label>();
      for (const ri of touched) {
        const from = qPos[ri];
        qPos[ri] = -1;
        const route = routes.routes[ri];
        const members = options.patternFilter ? route.members.filter((m) => patternOk(idx.data.patterns[m])) : route.members;
        if (!members.length) continue;
        let cur: {
          p: number;
          start: number;
          boardPos: number;
          from: number;
          info: TransferEstimate;
        } | null = null;
        for (let pos = from; pos < route.stops.length; pos++) {
          const s = route.stops[pos];
          if (cur) {
            const cp = idx.data.patterns[cur.p];
            const t = cur.start + cp.offsets[pos] * 60_000;
            if (t < tau[r][s] && t + lb[s] < bound) {
              improve(r, s, t);
              labels.set(s, {
                t,
                pl: cp.platforms?.[pos] ?? -1,
                p: cur.p,
                boardPos: cur.boardPos,
                alightPos: pos,
                start: cur.start,
                prev: cur.from,
                info: cur.info,
              });
            }
          }
          if (pos === route.stops.length - 1) break;
          const lbHere = boardLb(ri, pos);
          const w = walkIn.get(s);
          const own = prevLabels.get(s);
          const viaWalk = w ? prevLabels.get(w.src) : undefined;
          if (!own && !viaWalk) continue;
          if ((own ? own.t : Infinity) + lbHere >= bound && (viaWalk ? w!.t : Infinity) + lbHere >= bound) continue;
          let curDep = cur ? cur.start + idx.data.patterns[cur.p].offsets[pos] * 60_000 : Infinity;
          // připravenost k nástupu (nástupiště bere z první varianty – varianty trasy stojí u stejných)
          const toPl = idx.data.patterns[members[0]].platforms?.[pos] ?? -1;
          const nOwn = own ? need(own.pl, toPl, null) : null;
          const rOwn = own ? own.t + Math.ceil(nOwn!.needMin * 60) * 1000 : Infinity;
          const nWalk = viaWalk ? need(viaWalk.pl, toPl, w!.link) : null;
          const rWalk = viaWalk ? viaWalk.t + Math.ceil(nWalk!.needMin * 60) * 1000 : Infinity;
          for (const m of members) {
            const pat = idx.data.patterns[m];
            const ld = routes.lineId[m];
            let ready = Infinity;
            let bFrom = -1;
            let bInfo: TransferEstimate | null = null;
            // na stejnou linku jen tam, kde to dává smysl (viz sameLineOk)
            // stejná trasa znovu jen po konci spoje (okružní linky: konečná → další spoj od začátku)
            if (own && (own.p !== m ? routes.lineId[own.p] !== ld || sameLineOk(own, m, pos) : ends(own))) {
              ready = rOwn;
              bFrom = s;
              bInfo = nOwn!.info;
            }
            // pěšky na jinou zastávku vždy – i na stejnou trasu (zkratka přes okruh: dojdeš dřív, než spoj objede smyčku)
            if (viaWalk && rWalk < ready) {
              // pěšky na jinou zastávku i na stejnou linku (např. dojít k zastávce jiné větve, kde jede dřív)
              ready = rWalk;
              bFrom = w!.src;
              bInfo = nWalk!.info;
            }
            if (ready === Infinity || ready + lbHere >= bound || ready >= curDep) continue;
            const start = earliestTrip(pat, pos, ready, days, laterUntil, (d) => (timesCache[m * 3 + d] ??= timesFor(pat, days[d])));
            if (start < 0) continue;
            const dep = start + pat.offsets[pos] * 60_000;
            if (dep < curDep) {
              curDep = dep;
              cur = { p: m, start, boardPos: pos, from: bFrom, info: bInfo! };
            }
          }
        }
      }
      rounds.push(labels);
      scanTarget(labels, r);
    }
  }
  return selectConnections([...results.values()], options.limit, options.maxSpreadMin ?? 75, options.transferPenaltyMin ?? 3);
}

/**
 * Odstraní dominované spoje a vrátí nejbližší odjezdy.
 * Spoje se porovnávají podle „zobecněného příjezdu“ = příjezd + přestupy × penalizace,
 * takže přestup vyhraje nad přímým spojem, jen když ušetří víc než penalizaci.
 */
/** spoje z vedlejší výchozí zastávky: o kolik ms dřív (+) / později (−) je třeba vyrazit */
const leaveShift = new WeakMap<Connection, number>();

export function selectConnections(all: Connection[], limit: number, maxSpreadMin = 75, transferPenaltyMin = 3): Connection[] {
  const g = (c: Connection) => c.arrival + c.transfers * transferPenaltyMin * 60_000;
  // „odjezd“ pro srovnání = kdy vyrazit (u vedlejších zastávek posunutý o rozdíl chůze)
  const dep = (c: Connection) => c.departure - (leaveShift.get(c) ?? 0);
  // pro každý odjezd z výchozí zastávky ponecháme nejlepší variantu
  const byDeparture = new Map<string, Connection>();
  for (const c of all) {
    const key = `${c.legs[0].fromStopId}@${c.legs[0].line}@${c.departure}`;
    const prev = byDeparture.get(key);
    if (!prev || g(c) < g(prev) || (g(c) === g(prev) && c.arrival < prev.arrival)) byDeparture.set(key, c);
  }
  const candidates = [...byDeparture.values()];
  const nonDominated = candidates.filter(
    (c) => !candidates.some((o) => o !== c && dep(o) >= dep(c) && g(o) <= g(c) && (dep(o) > dep(c) || g(o) < g(c) || o.transfers < c.transfers)),
  );
  // stejný odjezd i příjezd různými linkami (např. 1/25/37 na stejný přestup) → jen jedna varianta,
  // a to ta s nejdelším časem na přestup
  const minGap = (c: Connection) => (c.legs.length > 1 ? Math.min(...c.legs.slice(1).map((l, i) => l.departure - c.legs[i].arrival)) : Infinity);
  const unique = new Map<string, Connection>();
  for (const c of nonDominated) {
    const key = `${dep(c)}|${c.arrival}|${c.transfers}|${c.legs[c.legs.length - 1].line}`;
    const prev = unique.get(key);
    if (!prev || minGap(c) > minGap(prev)) unique.set(key, c);
  }
  const deduped = [...unique.values()];
  nonDominated.length = 0;
  nonDominated.push(...deduped);
  nonDominated.sort((a, b) => dep(a) - dep(b) || a.arrival - b.arrival);
  if (nonDominated.length === 0) return [];
  const best = Math.min(...nonDominated.map(g));
  return nonDominated.filter((c) => g(c) - best <= maxSpreadMin * 60_000).slice(0, limit);
}
