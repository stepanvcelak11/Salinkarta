/**
 * Dotazy nad jízdním řádem (spoje, odjezdy, noční rozjezd) – stejný kód běží na serveru
 * i v telefonu bez signálu (offline jízdní řád). Bez živých zpoždění: ta doplní jen server.
 */
import { z } from "zod";
import { haversine, walkMinutes } from "../geo";
import { TRAVEL_STYLE_PARAMS, TRAVEL_STYLES } from "../travelStyle";
import type { ConnectionsResponse, DeparturesResponse, NightResponse } from "../types";
import { findLastDayConnection, findNightOptions } from "./night";
import { reachFrom } from "./reach";
import { DEFAULT_ROUTE_OPTIONS, departuresFrom, findConnections, type NetworkIndex } from "./router";

const lat = z.coerce.number().min(48).max(50.5);
const lon = z.coerce.number().min(15).max(18.5);

export const connectionsQuery = z.object({
  from: z.string().min(1).max(120),
  toLat: lat,
  toLon: lon,
  limit: z.coerce.number().int().min(1).max(8).default(4),
  speed: z.coerce.number().min(2).max(8).default(4.8),
  detour: z.coerce.number().min(1).max(2).default(1.25),
  at: z.coerce.number().int().positive().optional(),
  style: z.enum(TRAVEL_STYLES).default("balanced"),
  /** bezbariérově: pomalejší přestupy s rezervou */
  acc: z.coerce.number().int().min(0).max(1).default(0),
  /** poloha uživatele – zkusí se i okolní zastávky (start z více zastávek) */
  fromLat: lat.optional(),
  fromLon: lon.optional(),
  /** další výchozí zastávky (uložené u místa, kde jsi – třeba obě zastávky u domu), čárkou */
  fromStops: z
    .string()
    .max(600)
    .optional()
    .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6) : [])),
  /** minuty chůze na hlavní zastávku, které už jsou započtené v `at` */
  originWalk: z.coerce.number().min(0).max(60).default(0),
  /** „být tam do“: epoch ms, kdy nejpozději chci být v cíli (hledá nejpozdější vhodné spoje) */
  arriveBy: z.coerce.number().int().positive().optional(),
  toStops: z
    .string()
    .max(600)
    .optional()
    /** čárkou oddělená ID cílových zastávek (volitelné) */
    .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6) : [])),
});
export type ConnectionsQuery = z.infer<typeof connectionsQuery>;

/**
 * „Být tam do“: spoje, které dorazí do cíle nejpozději v daný čas – z nich ty s nejpozdějším
 * odjezdem (ať nemusíš vyrážet zbytečně brzy). Hledá v oknech postupně dál do minulosti.
 */
function runArriveBy(index: NetworkIndex, q: ConnectionsQuery, arriveBy: number, nowMs: number): ConnectionsResponse | null {
  const want = Math.min(q.limit, 4);
  const found = new Map<string, NonNullable<ReturnType<typeof runConnections>>["connections"][number]>();
  let first: ConnectionsResponse | null = null;
  // okna od cílového času dozadu: nejdřív se najdou nejpozdější spoje, které ještě stihnou
  // jedno hledání samo projde odjezdy v hodině od začátku okna → okna po ~hodině se nepřekrývají
  // (dřív až 10 hledání s okny po 10–50 min = stejné spoje počítané znovu a znovu)
  for (const back of [40, 95, 150, 205, 260]) {
    // okno začíná nejdřív „teď“ (do minulosti nehledáme)
    const from = Math.max(nowMs, arriveBy - back * 60_000);
    const r = runConnections(index, { ...q, arriveBy: undefined, limit: 12 }, from, false);
    if (!r) return null;
    first ??= r;
    for (const c of r.connections) if (c.arrival <= arriveBy) found.set(c.id, c);
    if (found.size >= want || from === nowMs) break;
  }
  // nejpozdější odjezd nahoře – to je doporučení („vyraz nejpozději v…“), dřívější jsou rezerva
  const connections = [...found.values()].sort((a, b) => b.departure - a.departure || a.arrival - b.arrival).slice(0, want);
  return {
    ...first!,
    now: nowMs,
    connections,
    message: connections.length ? undefined : arriveBy - nowMs < 5 * 60_000 ? "Na tenhle čas už to nestihneš." : "Do zadaného času tam žádný spoj nedorazí – zkus pozdější čas.",
  };
}

/** Bezbariérově (kočárek, vozík, hůl): docházka mezi nástupišti o polovinu delší, +2 min rezerva, aspoň 4 min. */
export function accessibleParams<T extends { transferMin: number; transferPenaltyMin: number; transferWalkFactor: number; transferBufferMin: number }>(p: T, on: boolean): T {
  if (!on) return p;
  return { ...p, transferMin: Math.max(4, p.transferMin), transferPenaltyMin: Math.max(5, p.transferPenaltyMin), transferWalkFactor: Math.max(1, p.transferWalkFactor) * 1.5, transferBufferMin: p.transferBufferMin + 2 };
}

/** Spoje ze zastávky do cíle podle jízdního řádu (null = zastávka neexistuje). */
/** jak dávno odjeté spoje (podle jízdního řádu) se ještě hledají */
export const RECENT_MS = 2 * 60_000;

export function runConnections(index: NetworkIndex, q: ConnectionsQuery, nowMs: number, morning = true): ConnectionsResponse | null {
  if (q.arriveBy) return runArriveBy(index, q, q.arriveBy, q.at ?? nowMs);
  const { from, toLat, toLon, limit, speed, detour, style, toStops, fromLat, fromLon, originWalk, fromStops } = q;
  const styleParams = accessibleParams(TRAVEL_STYLE_PARAMS[style], q.acc === 1);
  const stopIdx = index.byId.get(from);
  const fromStop = stopIdx === undefined ? null : index.data.stops[stopIdx];
  if (!fromStop) return null;
  const target = { lat: toLat, lon: toLon };
  const distance = haversine(fromStop, target);
  const walkOnlyMin = distance <= 700 && !toStops.includes(from) ? Math.ceil(walkMinutes(distance, speed, detour)) : null;
  const routeOptions = {
    ...DEFAULT_ROUTE_OPTIONS,
    nowMs,
    // i spoje, které podle jízdního řádu odjely před chvílí – šalina často jede o minutu později
    // a stojíš-li na zastávce, chceš ji vidět (co už opravdu odjelo, vyřadí API podle živých poloh)
    fromMs: q.at ? nowMs : nowMs - RECENT_MS,
    limit: q.at ? limit : limit + 2,
    walkSpeedKmh: speed,
    detour,
    transferMin: styleParams.transferMin,
    transferPenaltyMin: styleParams.transferPenaltyMin,
    transferWalkFactor: styleParams.transferWalkFactor,
    transferBufferMin: styleParams.transferBufferMin,
    targetStopIds: toStops,
    departuresPerPattern: style === "rush" ? 6 : DEFAULT_ROUTE_OPTIONS.departuresPerPattern,
  };
  // start z okolních zastávek do ~600 m: hledá se ze všech najednou a vyhraje opravdu nejlepší spoj
  // (dřív se brala jen jedna „hlavní“ zastávka a ostatní, jen když byly o 3 min rychlejší)
  let extraOrigins: { id: string; fromMs: number; walkMin: number; shiftMin: number }[] = [];
  if (fromLat !== undefined && fromLon !== undefined) {
    const pos = { lat: fromLat, lon: fromLon };
    const walkTo = (d: number) => Math.ceil(walkMinutes(d, speed, detour));
    const mainWalk = walkTo(haversine(pos, fromStop));
    const near = index.data.stops
      .map((s) => ({ s, d: haversine(pos, s) }))
      .filter((x) => x.s.id !== from && x.d <= 600 && !toStops.includes(x.s.id))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    // uložené zastávky místa (Domov…) vždy, i když jsou dál (do 2 km)
    for (const id of fromStops) {
      const i = index.byId.get(id);
      if (i === undefined || id === from || toStops.includes(id) || near.some((x) => x.s.id === id)) continue;
      const s = index.data.stops[i];
      const d = haversine(pos, s);
      if (d <= 2000) near.push({ s, d });
    }
    extraOrigins = near.map(({ s, d }) => {
        const walk = walkTo(d);
        // na vedlejší zastávku dojdeš za `walk` min – spoj musí odjet až po příchodu
        return { id: s.id, fromMs: nowMs + (walk - originWalk) * 60_000, walkMin: walk, shiftMin: walk - mainWalk };
      });
  }
  const connections = findConnections(index, from, target, { ...routeOptions, extraOrigins });
  // v noci nic nejede → najít první ranní spoje (hledá dál po 2,5 h, nejvýš ~10 h dopředu)
  if (!connections.length && walkOnlyMin === null && morning) {
    for (let k = 1; k <= 4; k++) {
      const later = nowMs + k * 150 * 60_000;
      const r = runConnections(index, { ...q, at: later }, later, false);
      if (r?.connections.length) {
        return { ...r, now: nowMs, message: `Teď nic nejede – první spoj odjíždí v ${new Date(r.connections[0].departure).toLocaleTimeString("cs-CZ", { hour: "numeric", minute: "2-digit", timeZone: "Europe/Prague" })}.` };
      }
    }
  }

  return {
    source: index.data.source,
    now: nowMs,
    fromStop,
    walkOnlyMin,
    connections,
    message: connections.length === 0 ? (walkOnlyMin !== null ? "Cíl je kousek – dojdi pěšky." : "V nejbližších 2,5 hodinách nejede žádný vhodný spoj.") : undefined,
  };
}

export const departuresQuery = z.object({
  stop: z.string().min(1).max(120),
  at: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(60).default(30),
  horizon: z.coerce.number().int().min(10).max(240).default(90),
});

export function runDepartures(index: NetworkIndex, q: z.infer<typeof departuresQuery>, nowMs: number): DeparturesResponse | null {
  const i = index.byId.get(q.stop);
  if (i === undefined) return null;
  let departures = departuresFrom(index, q.stop, nowMs - 60_000, q.horizon, q.limit);
  // v noci / o víkendu na okraji města nic nejede → ukázat aspoň nejbližší ranní odjezdy, ne prázdnou tabuli
  if (!departures.length) departures = departuresFrom(index, q.stop, nowMs - 60_000, 18 * 60, Math.min(q.limit, 6));
  return { source: index.data.source, now: nowMs, stop: index.data.stops[i], departures };
}

export const nightQuery = z.object({
  lat,
  lon,
  homeLat: lat,
  homeLon: lon,
  from: z.string().max(120).optional(),
  speed: z.coerce.number().min(2).max(8).default(4.8),
  detour: z.coerce.number().min(1).max(2).default(1.25),
  at: z.coerce.number().int().positive().optional(),
});

export function runNight(index: NetworkIndex, q: z.infer<typeof nightQuery>, nowMs: number): NightResponse {
  const originStopId = q.from && index.byId.has(q.from) ? q.from : null;
  const home = { lat: q.homeLat, lon: q.homeLon };
  const options = findNightOptions(index, { position: { lat: q.lat, lon: q.lon }, originStopId, home, nowMs, walkSpeedKmh: q.speed, detour: q.detour });
  const lastDayConnection = originStopId ? findLastDayConnection(index, originStopId, home, nowMs, q.speed, q.detour) : null;
  return {
    source: index.data.source,
    now: nowMs,
    options,
    lastDayConnection,
    message: options.length === 0 ? "K cíli Domů nevede žádná noční linka – zkus upravit polohu Domova v nastavení." : undefined,
  };
}

export const reachQuery = z.object({
  lat,
  lon,
  horizon: z.coerce.number().int().min(10).max(60).default(30),
  speed: z.coerce.number().min(2).max(8).default(4.8),
  detour: z.coerce.number().min(1).max(2).default(1.25),
  at: z.coerce.number().int().positive().optional(),
});

/** Dojezdová mapa: za kolik minut se odsud dostaneš na jednotlivé zastávky. */
export function runReach(index: NetworkIndex, q: z.infer<typeof reachQuery>, nowMs: number) {
  const { lat: la, lon: lo, horizon, speed, detour } = q;
  const reached = reachFrom(index, { lat: la, lon: lo }, { nowMs, horizonMin: horizon, walkSpeedKmh: speed, detour });
  const stops = reached.map(({ stop, min }) => {
    const s = index.data.stops[stop];
    return { name: s.name, lat: s.lat, lon: s.lon, min };
  });
  return { now: nowMs, horizon, speed, detour, stops };
}
