import { z } from "zod";
import { cacheHeaders } from "@/lib/server/cache";
import { json, latSchema, lonSchema, parseQuery } from "@/lib/server/http";
import { getWeather } from "@/lib/server/weather";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = parseQuery(req.url, z.object({ lat: latSchema, lon: lonSchema }));
  if (!q.ok) return q.res;
  try {
    const weather = await getWeather(q.data.lat, q.data.lon);
    return json(weather, cacheHeaders(600, 1800));
  } catch {
    return json({ error: "Počasí je teď nedostupné." }, { "Cache-Control": "no-store" }, 503);
  }
}
