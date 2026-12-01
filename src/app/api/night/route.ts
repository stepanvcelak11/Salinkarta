import { z } from "zod";
import { findLastDayConnection, findNightOptions } from "@/lib/network/night";
import { cacheHeaders } from "@/lib/server/cache";
import { json, latSchema, lonSchema, parseQuery } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";
import type { NightResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const query = z.object({
  lat: latSchema,
  lon: lonSchema,
  homeLat: latSchema,
  homeLon: lonSchema,
  from: z.string().max(120).optional(),
  speed: z.coerce.number().min(2).max(8).default(4.8),
  detour: z.coerce.number().min(1).max(2).default(1.25),
  at: z.coerce.number().int().positive().optional(),
});

export async function GET(req: Request) {
  const q = parseQuery(req.url, query);
  if (!q.ok) return q.res;
  const { lat, lon, homeLat, homeLon, from, speed, detour, at } = q.data;
  const nowMs = at ?? Date.now();
  const { index } = await getNetwork();
  const originStopId = from && index.byId.has(from) ? from : null;
  const home = { lat: homeLat, lon: homeLon };

  const options = findNightOptions(index, { position: { lat, lon }, originStopId, home, nowMs, walkSpeedKmh: speed, detour });
  const lastDayConnection = originStopId ? findLastDayConnection(index, originStopId, home, nowMs, speed, detour) : null;

  const body: NightResponse = {
    source: index.data.source,
    now: nowMs,
    options,
    lastDayConnection,
    message: options.length === 0 ? "K cíli Domů nevede žádná noční linka – zkus upravit polohu Domova v nastavení." : undefined,
  };
  return json(body, cacheHeaders(30, 120));
}
