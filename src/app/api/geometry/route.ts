import { z } from "zod";
import { routeChain, type Profile } from "@/lib/server/geomRouter";
import { parseQuery } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Tvar trasy po skutečné síti: /api/geometry?p=walk|tram|road&pts=lat,lon;lat,lon;…
 * Odpověď: { path: [[lat, lon], …], matched, total } – CDN ji drží (stejný dotaz = stejný výsledek).
 */
const query = z.object({
  p: z.enum(["walk", "tram", "road"]),
  pts: z
    .string()
    .max(3000)
    .transform((s) =>
      s
        .split(";")
        .map((x) => x.split(",").map(Number))
        .filter((a) => a.length === 2 && a.every(Number.isFinite))
        .map(([lat, lon]) => ({ lat, lon })),
    )
    .refine((a) => a.length >= 2 && a.length <= 80 && a.every((p) => Math.abs(p.lat - 49.2) < 1.5 && Math.abs(p.lon - 16.6) < 2), "neplatné body"),
});

export async function GET(req: Request) {
  const q = parseQuery(req.url, query);
  if (!q.ok) return q.res;
  const { p, pts } = q.data;
  try {
    const { path, matched } = await routeChain(p as Profile, pts);
    const body = { path: path.map((x) => [Math.round(x.lat * 1e6) / 1e6, Math.round(x.lon * 1e6) / 1e6]), matched, total: pts.length - 1 };
    const full = matched === pts.length - 1;
    return Response.json(body, { headers: { "Cache-Control": full ? "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=2592000" : "public, max-age=600, s-maxage=3600" } });
  } catch {
    return Response.json({ error: "geometrie selhala" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
