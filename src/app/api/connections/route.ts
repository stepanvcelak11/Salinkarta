import { z } from "zod";
import { haversine, walkMinutes } from "@/lib/geo";
import { DEFAULT_ROUTE_OPTIONS, findConnections } from "@/lib/network/router";
import { cacheHeaders } from "@/lib/server/cache";
import { json, latSchema, lonSchema, parseQuery, withTimeout } from "@/lib/server/http";
import { after } from "next/server";
import { getNetwork } from "@/lib/server/network";
import { delayFor, getVehicles, lineDelays, matchVehicle } from "@/lib/server/vehicles";
import { TRAVEL_STYLE_PARAMS, TRAVEL_STYLES } from "@/lib/travelStyle";
import type { ConnectionsResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const query = z.object({
  from: z.string().min(1).max(120),
  toLat: latSchema,
  toLon: lonSchema,
  limit: z.coerce.number().int().min(1).max(8).default(4),
  speed: z.coerce.number().min(2).max(8).default(4.8),
  detour: z.coerce.number().min(1).max(2).default(1.25),
  at: z.coerce.number().int().positive().optional(),
  style: z.enum(TRAVEL_STYLES).default("balanced"),
  /** poloha uživatele – zkusí se i okolní zastávky (start z více zastávek) */
  fromLat: latSchema.optional(),
  fromLon: lonSchema.optional(),
  /** minuty chůze na hlavní zastávku, které už jsou započtené v `at` */
  originWalk: z.coerce.number().min(0).max(60).default(0),
  toStops: z
    .string()
    .max(600)
    .optional()
    /** čárkou oddělená ID cílových zastávek (volitelné) */
    .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6) : [])),
});

export async function GET(req: Request) {
  const q = parseQuery(req.url, query);
  if (!q.ok) return q.res;
  const { from, toLat, toLon, limit, speed, detour, at, style, toStops, fromLat, fromLon, originWalk } = q.data;
  const styleParams = TRAVEL_STYLE_PARAMS[style];
  const nowMs = at ?? Date.now();
  const { index, refresh } = await getNetwork();
  if (refresh) after(() => refresh);
  const stopIdx = index.byId.get(from);
  const fromStop = stopIdx === undefined ? null : index.data.stops[stopIdx];
  const target = { lat: toLat, lon: toLon };

  if (!fromStop) {
    const body: ConnectionsResponse = { source: index.data.source, now: nowMs, fromStop: null, walkOnlyMin: null, connections: [], message: "Zastávka nebyla nalezena." };
    return json(body, undefined, 404);
  }

  const distance = haversine(fromStop, target);
  const walkOnlyMin = distance <= 700 && !toStops.includes(from) ? Math.ceil(walkMinutes(distance, speed, detour)) : null;
  const routeOptions = {
    ...DEFAULT_ROUTE_OPTIONS,
    nowMs,
    limit,
    walkSpeedKmh: speed,
    detour,
    transferMin: styleParams.transferMin,
    transferPenaltyMin: styleParams.transferPenaltyMin,
    transferWalkFactor: styleParams.transferWalkFactor,
    transferBufferMin: styleParams.transferBufferMin,
    targetStopIds: toStops,
    departuresPerPattern: style === "rush" ? 6 : DEFAULT_ROUTE_OPTIONS.departuresPerPattern,
  };
  const connections = findConnections(index, from, target, routeOptions);

  // start z okolních zastávek: když je z jiné zastávky do ~550 m výrazně rychlejší spoj, nabídni ho
  if (fromLat !== undefined && fromLon !== undefined) {
    const pos = { lat: fromLat, lon: fromLon };
    const bestMain = connections.length ? Math.min(...connections.map((c) => c.arrival)) : Infinity;
    const alts = index.data.stops
      .map((s) => ({ s, d: haversine(pos, s) }))
      .filter((x) => x.s.id !== from && x.d <= 550 && !toStops.includes(x.s.id))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    let bestAlt: (typeof connections)[number] | null = null;
    for (const { s, d } of alts) {
      const walk = Math.ceil(walkMinutes(d, speed, detour));
      // na vedlejší zastávku jdeš déle než na vybranou – spoj musí odjet až po příchodu
      const found = findConnections(index, s.id, target, { ...routeOptions, limit: 2, fromMs: nowMs + (walk - originWalk) * 60_000 });
      for (const c of found) {
        if (c.arrival <= bestMain - 3 * 60_000 && (!bestAlt || c.arrival < bestAlt.arrival)) bestAlt = { ...c, originWalkMin: walk };
      }
    }
    if (bestAlt) {
      connections.push(bestAlt);
      connections.sort((a, b) => a.departure - b.departure);
    }
  }

  // živé polohy vozů: konkrétní vůz pro úsek (zpoždění + kde teď je), jinak medián linky
  const live = at ? null : await withTimeout(getVehicles(), 1500, null);
  // sběr poloh běží na pozadí – ať ho platforma po odeslání odpovědi neuspí
  if (!at) after(() => getVehicles(13_000));
  const delays = live ? lineDelays(index, live.vehicles) : null;
  for (const c of connections) {
    for (const leg of c.legs) {
      const soon = leg.departure - nowMs < 40 * 60_000;
      const v = live && soon ? matchVehicle(index, leg, live.vehicles, nowMs) : null;
      leg.vehicle = v;
      leg.delayMin = v ? v.delayMin : delayFor(delays, leg.line, leg.headsign, leg.departure, nowMs);
    }
    const lastDelay = c.legs[c.legs.length - 1].delayMin ?? 0;
    c.arrival += lastDelay * 60_000;
  }

  const body: ConnectionsResponse = {
    source: index.data.source,
    now: nowMs,
    fromStop,
    walkOnlyMin,
    connections,
    message: connections.length === 0 ? (walkOnlyMin !== null ? "Cíl je kousek – dojdi pěšky." : "V nejbližších 2,5 hodinách nejede žádný vhodný spoj.") : undefined,
  };
  return json(body, cacheHeaders(20, 60));
}
