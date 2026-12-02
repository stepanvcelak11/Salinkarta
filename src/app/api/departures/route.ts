import { runDepartures, departuresQuery } from "@/lib/network/queries";
import { cacheHeaders } from "@/lib/server/cache";
import { json, parseQuery } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Odjezdová tabule zastávky. */
export async function GET(req: Request) {
  const q = parseQuery(req.url, departuresQuery);
  if (!q.ok) return q.res;
  const { index } = await getNetwork();
  const body = runDepartures(index, q.data, q.data.at ?? Date.now());
  if (!body) return json({ error: "Zastávka nebyla nalezena." }, undefined, 404);
  return json(body, cacheHeaders(20, 60));
}
