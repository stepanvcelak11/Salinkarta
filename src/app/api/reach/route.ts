import { reachQuery, runReach } from "@/lib/network/queries";
import { cacheHeaders } from "@/lib/server/cache";
import { json, parseQuery } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Dojezdová mapa: za kolik minut se odsud dostaneš na jednotlivé zastávky. */
export async function GET(req: Request) {
  const q = parseQuery(req.url, reachQuery);
  if (!q.ok) return q.res;
  const { index } = await getNetwork();
  return json(runReach(index, q.data, q.data.at ?? Date.now()), cacheHeaders(60, 300));
}
