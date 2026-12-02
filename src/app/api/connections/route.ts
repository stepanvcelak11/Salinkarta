import { connectionsQuery, runConnections } from "@/lib/network/queries";
import { cacheHeaders } from "@/lib/server/cache";
import { json, parseQuery, withTimeout } from "@/lib/server/http";
import { after } from "next/server";
import { getNetwork } from "@/lib/server/network";
import { delayFor, getVehicles, lineDelays, matchVehicle } from "@/lib/server/vehicles";
import type { ConnectionsResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = parseQuery(req.url, connectionsQuery);
  if (!q.ok) return q.res;
  const { at } = q.data;
  const nowMs = at ?? Date.now();
  const { index, refresh } = await getNetwork();
  if (refresh) after(() => refresh);
  const base = runConnections(index, q.data, nowMs);
  if (!base) {
    const body: ConnectionsResponse = { source: index.data.source, now: nowMs, fromStop: null, walkOnlyMin: null, connections: [], message: "Zastávka nebyla nalezena." };
    return json(body, undefined, 404);
  }
  const { connections } = base;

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

  const body: ConnectionsResponse = base;
  return json(body, cacheHeaders(20, 60));
}
