import { haversine, walkMinutes } from "../geo";
import type { Connection, LatLon, NightOption } from "../types";
import { DEFAULT_ROUTE_OPTIONS, findConnections, nextTrips, platformAt, serviceDays, targetStops, type NetworkIndex } from "./router";
import { pragueMinutes } from "../time";

export interface NightQuery {
  position: LatLon;
  originStopId: string | null;
  home: LatLon;
  nowMs: number;
  walkSpeedKmh: number;
  detour: number;
}

const MAX_WALK_ACCESS_M = 1500;
const HUB_ID = "hlavni-nadrazi";


/** Minuty do konce nočního provozu (5:00) od daného okamžiku. */
function minutesUntilMorning(nowMs: number): number {
  const m = pragueMinutes(nowMs);
  const end = 5 * 60;
  return m < end ? end - m : 24 * 60 - m + end;
}

/** Noční rozjezd: najde noční linky (N89–N99) k cíli Domů a spočítá, kdy vyrazit. */
export function findNightOptions(idx: NetworkIndex, q: NightQuery): NightOption[] {
  const { data } = idx;
  const horizonMs = q.nowMs + (minutesUntilMorning(q.nowMs) + 30) * 60_000;
  const targets = targetStops(idx, q.home, 800, q.walkSpeedKmh, q.detour);
  const targetSet = new Map(targets.map((t) => [t.index, t]));
  const days = serviceDays(idx, q.nowMs);
  const options: NightOption[] = [];
  const accessCache = new Map<string, Connection[]>();

  data.patterns.forEach((pattern, p) => {
    if (!pattern.night) return;
    // nejlepší výstup u domova
    let exitPos = -1;
    let exitWalk = Infinity;
    let bestCost = Infinity;
    pattern.stops.forEach((s, pos) => {
      const t = targetSet.get(s);
      if (!t || pos === 0) return;
      const cost = pattern.offsets[pos] + t.walkMin;
      if (cost < bestCost) {
        bestCost = cost;
        exitPos = pos;
        exitWalk = t.walkMin;
      }
    });
    if (exitPos < 0) return;

    // nástup: nejbližší zastávka linky pěšky, jinak přestupní uzel (první zastávka – typicky Hlavní nádraží)
    let boardPos = 0;
    let boardDist = Infinity;
    for (let pos = 0; pos < exitPos; pos++) {
      const d = haversine(q.position, data.stops[pattern.stops[pos]]);
      if (d < boardDist) {
        boardDist = d;
        boardPos = pos;
      }
    }
    const walkAccess = boardDist <= MAX_WALK_ACCESS_M;
    if (!walkAccess) {
      // přestupní uzel: Hlavní nádraží (centrum nočního rozjezdu), jinak nejbližší zastávka linky
      const hubPos = pattern.stops.slice(0, exitPos).findIndex((s) => data.stops[s].id === HUB_ID);
      if (hubPos >= 0) {
        boardPos = hubPos;
        boardDist = haversine(q.position, data.stops[pattern.stops[hubPos]]);
      }
    }
    // nesmysl: jet nejdřív za domov a pak se noční linkou vracet
    if (!walkAccess && haversine(q.position, data.stops[pattern.stops[boardPos]]) >= haversine(q.position, q.home)) return;
    const boardStop = data.stops[pattern.stops[boardPos]];
    const exitStop = data.stops[pattern.stops[exitPos]];
    const trips = nextTrips(pattern, boardPos, q.nowMs, days, 8, horizonMs);

    for (const trip of trips) {
      const dep = trip.start + pattern.offsets[boardPos] * 60_000;
      const arr = trip.start + pattern.offsets[exitPos] * 60_000;
      const nightLeg = {
        line: pattern.line,
        mode: pattern.mode,
        night: true,
        headsign: pattern.headsign,
        fromStopId: boardStop.id,
        fromStopName: boardStop.name,
        toStopId: exitStop.id,
        toStopName: exitStop.name,
        departure: dep,
        arrival: arr,
        delayMin: null,
        stopsCount: exitPos - boardPos,
        fromPlatform: platformAt(idx, pattern, boardPos),
      };
      const base = {
        id: `${pattern.id}@${dep}`,
        boardStop,
        nightLeg,
        walkToTargetMin: Math.round(exitWalk),
        arrival: arr + Math.round(exitWalk) * 60_000,
      };

      const walkMin = walkMinutes(boardDist, q.walkSpeedKmh, q.detour);
      if (walkAccess || !q.originStopId) {
        options.push({ ...base, access: { kind: "walk", distanceM: Math.round(boardDist), minutes: Math.ceil(walkMin) }, leaveBy: dep - Math.ceil(walkMin) * 60_000 });
        continue;
      }
      // dojezd na uzel běžnou MHD
      const originIdx = idx.byId.get(q.originStopId);
      if (originIdx === undefined) continue;
      if (originIdx === pattern.stops[boardPos]) {
        const d = haversine(q.position, boardStop);
        const m = Math.ceil(walkMinutes(d, q.walkSpeedKmh, q.detour));
        options.push({ ...base, access: { kind: "walk", distanceM: Math.round(d), minutes: m }, leaveBy: dep - m * 60_000 });
        continue;
      }
      let access = accessCache.get(boardStop.id);
      if (!access) {
        access = findConnections(idx, q.originStopId, boardStop, {
          ...DEFAULT_ROUTE_OPTIONS,
          nowMs: q.nowMs,
          limit: 60,
          horizonMin: Math.round((horizonMs - q.nowMs) / 60_000),
          departuresPerPattern: 40,
          targetRadiusM: 150,
          maxSpreadMin: Infinity,
          maxTransfers: 1,
          walkSpeedKmh: q.walkSpeedKmh,
          detour: q.detour,
        });
        accessCache.set(boardStop.id, access);
      }
      const usable = access.filter((c) => c.arrival <= dep - 60_000).sort((a, b) => b.departure - a.departure)[0];
      const originStop = data.stops[originIdx];
      const walkToOriginM = haversine(q.position, originStop);
      const walkToOriginMin = Math.ceil(walkMinutes(walkToOriginM, q.walkSpeedKmh, q.detour));
      if (usable) {
        options.push({
          ...base,
          access: { kind: "transit", connection: usable, walkToOriginM: Math.round(walkToOriginM) },
          leaveBy: usable.departure - walkToOriginMin * 60_000,
        });
      } else if (boardDist <= 4000) {
        options.push({ ...base, access: { kind: "walk", distanceM: Math.round(boardDist), minutes: Math.ceil(walkMin) }, leaveBy: dep - Math.ceil(walkMin) * 60_000 });
      }
    }
  });

  const seen = new Set<string>();
  const live = options.filter((o) => o.leaveBy >= q.nowMs - 30_000);
  // spoj, který je v obojím horší (vyrazíš dřív a doma budeš později), nenabízej
  const dominated = (o: NightOption) => live.some((p) => p !== o && p.leaveBy >= o.leaveBy && p.arrival <= o.arrival && (p.leaveBy > o.leaveBy || p.arrival < o.arrival));
  return live
    .filter((o) => !dominated(o))
    .sort((a, b) => a.leaveBy - b.leaveBy || a.arrival - b.arrival)
    .filter((o) => {
      const key = `${o.nightLeg.line}@${o.nightLeg.departure}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);
}

/** Poslední denní spoj domů (bez nočních linek) do konce provozu. */
export function findLastDayConnection(idx: NetworkIndex, originStopId: string, home: LatLon, nowMs: number, walkSpeedKmh: number, detour: number): Connection | null {
  // do 4:00 – poté už začíná ranní provoz dalšího dne
  const minutesLeft = Math.max(30, minutesUntilMorning(nowMs) - 60);
  const all = findConnections(idx, originStopId, home, {
    ...DEFAULT_ROUTE_OPTIONS,
    nowMs,
    limit: 400,
    horizonMin: minutesLeft,
    departuresPerPattern: 120,
    walkSpeedKmh,
    detour,
    patternFilter: (p) => !p.night,
    maxSpreadMin: Infinity,
    maxTransfers: 1,
  });
  // jen spoje před nočním provozem (start nočního provozu ~ 23:00)
  const before = all.filter((c) => c.departure - nowMs <= minutesLeft * 60_000);
  if (before.length === 0) return null;
  return before.reduce((best, c) => (c.departure > best.departure ? c : best));
}
