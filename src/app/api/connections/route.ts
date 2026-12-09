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
  const realNow = Date.now();
  // „teď“ poslané jako čas (±1,5 min) = hledání teď, i se spoji, co odjely před chvílí a vůz ještě stojí
  if (q.data.at !== undefined && Math.abs(q.data.at - realNow) <= 90_000 && !q.data.arriveBy) q.data.at = undefined;
  const { at } = q.data;
  const nowMs = at ?? realNow;
  /** odjezd v nejbližší hodině (třeba až dojdeš na zastávku) – živá data se ještě hodí */
  const liveOk = at === undefined || (at >= realNow - 5 * 60_000 && at <= realNow + 60 * 60_000);
  const { index, refresh } = await getNetwork();
  if (refresh) after(() => refresh);
  const base = runConnections(index, q.data, nowMs);
  if (!base) {
    const body: ConnectionsResponse = { source: index.data.source, now: nowMs, fromStop: null, walkOnlyMin: null, connections: [], message: "Zastávka nebyla nalezena." };
    return json(body, undefined, 404);
  }
  const { connections } = base;

  // živé polohy vozů: konkrétní vůz pro úsek (zpoždění + kde teď je), jinak medián linky
  const live = liveOk ? await withTimeout(getVehicles(), 1500, null) : null;
  // sběr poloh běží na pozadí – ať ho platforma po odeslání odpovědi neuspí
  if (liveOk) after(() => getVehicles(13_000));
  const delays = live ? lineDelays(index, live.vehicles) : null;
  for (const c of connections) {
    for (const leg of c.legs) {
      const soon = leg.departure - realNow < 40 * 60_000;
      const v = live && soon ? matchVehicle(index, leg, live.vehicles, realNow) : null;
      leg.vehicle = v;
      leg.delayMin = v ? v.delayMin : delayFor(delays, leg.line, leg.headsign, leg.departure, realNow);
    }
    const lastDelay = c.legs[c.legs.length - 1].delayMin ?? 0;
    c.arrival += lastDelay * 60_000;
  }

  // spoje „před chvílí“: nechat jen ty, co ještě neodjely – vůz je teprve na cestě / stojí na
  // zastávce, nebo podle zpoždění ještě nemá odjet; pak oříznout na požadovaný počet
  if (!at) {
    const kept = connections.filter((c) => {
      const l = c.legs[0];
      if (l.departure >= nowMs) return true;
      if (l.vehicle) return l.vehicle.etaMs >= nowMs - 30_000;
      return l.departure + Math.max(0, l.delayMin ?? 0) * 60_000 >= nowMs - 60_000;
    });
    connections.splice(0, connections.length, ...kept.slice(0, q.data.limit));
    if (!connections.length && !base.message) base.message = "V nejbližších 2,5 hodinách nejede žádný vhodný spoj.";
  }

  const body: ConnectionsResponse = base;
  return json(body, cacheHeaders(20, 60));
}
