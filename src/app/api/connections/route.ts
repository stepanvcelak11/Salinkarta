import { z } from "zod";
import { haversine, walkMinutes } from "@/lib/geo";
import { DEFAULT_ROUTE_OPTIONS, findConnections } from "@/lib/network/router";
import { cacheHeaders } from "@/lib/server/cache";
import { json, latSchema, lonSchema, parseQuery, withTimeout } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";
import { delayFor, getLineDelays, type LineDelays } from "@/lib/server/vehicles";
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
  /** čárkou oddělená ID cílových zastávek (volitelné) */
  toStops: z
    .string()
    .max(600)
    .optional()
    .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6) : [])),
});

export async function GET(req: Request) {
  const q = parseQuery(req.url, query);
  if (!q.ok) return q.res;
  const { from, toLat, toLon, limit, speed, detour, at, style, toStops } = q.data;
  const styleParams = TRAVEL_STYLE_PARAMS[style];
  const nowMs = at ?? Date.now();
  const { index } = await getNetwork();
  const stopIdx = index.byId.get(from);
  const fromStop = stopIdx === undefined ? null : index.data.stops[stopIdx];
  const target = { lat: toLat, lon: toLon };

  if (!fromStop) {
    const body: ConnectionsResponse = { source: index.data.source, now: nowMs, fromStop: null, walkOnlyMin: null, connections: [], message: "Zastávka nebyla nalezena." };
    return json(body, undefined, 404);
  }

  const distance = haversine(fromStop, target);
  const walkOnlyMin = distance <= 700 && !toStops.includes(from) ? Math.ceil(walkMinutes(distance, speed, detour)) : null;
  const connections = findConnections(index, from, target, {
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
  });

  const delays = await withTimeout<LineDelays | null>(getLineDelays(), 1500, null);
  for (const c of connections) {
    for (const leg of c.legs) leg.delayMin = delayFor(delays, leg.line, leg.headsign, leg.departure, nowMs);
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
