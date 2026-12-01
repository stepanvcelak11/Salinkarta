import { z } from "zod";
import { departuresFrom } from "@/lib/network/router";
import { cacheHeaders } from "@/lib/server/cache";
import { json, parseQuery } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";
import type { DeparturesResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const query = z.object({
  stop: z.string().min(1).max(120),
  at: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(60).default(30),
  horizon: z.coerce.number().int().min(10).max(240).default(90),
});

/** Odjezdová tabule zastávky. */
export async function GET(req: Request) {
  const q = parseQuery(req.url, query);
  if (!q.ok) return q.res;
  const { stop, at, limit, horizon } = q.data;
  const { index } = await getNetwork();
  const i = index.byId.get(stop);
  if (i === undefined) return json({ error: "Zastávka nebyla nalezena." }, undefined, 404);
  const nowMs = at ?? Date.now();
  const body: DeparturesResponse = {
    source: index.data.source,
    now: nowMs,
    stop: index.data.stops[i],
    departures: departuresFrom(index, stop, nowMs - 60_000, horizon, limit),
  };
  return json(body, cacheHeaders(20, 60));
}
