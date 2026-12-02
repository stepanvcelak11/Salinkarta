import { nightQuery, runNight } from "@/lib/network/queries";
import { cacheHeaders } from "@/lib/server/cache";
import { json, parseQuery } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = parseQuery(req.url, nightQuery);
  if (!q.ok) return q.res;
  const { index } = await getNetwork();
  return json(runNight(index, q.data, q.data.at ?? Date.now()), cacheHeaders(30, 120));
}
