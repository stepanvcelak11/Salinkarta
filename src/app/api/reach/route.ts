import { z } from "zod";
import { reachFrom } from "@/lib/network/reach";
import { cacheHeaders } from "@/lib/server/cache";
import { json, latSchema, lonSchema, parseQuery } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const query = z.object({
  lat: latSchema,
  lon: lonSchema,
  horizon: z.coerce.number().int().min(10).max(60).default(30),
  speed: z.coerce.number().min(2).max(8).default(4.8),
  detour: z.coerce.number().min(1).max(2).default(1.25),
  at: z.coerce.number().int().positive().optional(),
});

/** Dojezdová mapa: za kolik minut se odsud dostaneš na jednotlivé zastávky. */
export async function GET(req: Request) {
  const q = parseQuery(req.url, query);
  if (!q.ok) return q.res;
  const { lat, lon, horizon, speed, detour, at } = q.data;
  const { index } = await getNetwork();
  const nowMs = at ?? Date.now();
  const reached = reachFrom(index, { lat, lon }, { nowMs, horizonMin: horizon, walkSpeedKmh: speed, detour });
  const stops = reached.map(({ stop, min }) => {
    const s = index.data.stops[stop];
    return { name: s.name, lat: s.lat, lon: s.lon, min };
  });
  return json({ now: nowMs, horizon, speed, detour, stops }, cacheHeaders(60, 300));
}
