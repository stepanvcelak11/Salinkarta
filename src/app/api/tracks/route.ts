import { z } from "zod";
import { normHeadsign } from "@/lib/liveVehicles";
import type { Pattern } from "@/lib/network/model";
import { serviceDays, timesFor, type NetworkIndex } from "@/lib/network/router";
import { despike, prebuiltPath, snapEnds } from "@/lib/server/geomRouter";
import { parseQuery } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";
import type { LatLon } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Trasa vozu dopředu pro plynulou animaci v mapě: podle linky, poslední projeté a cílové
 * zastávky (čísla KORDIS) najde vzor trasy a vrátí tvar po kolejích/silnici přes příští
 * zastávky s jízdními dobami podle jízdního řádu. Závisí jen na klíči → CDN ji drží dlouho.
 *   /api/tracks?k=12:1262:1659,4:1100:1300
 */
const query = z.object({
  k: z
    .string()
    .max(4000)
    .transform((s) => s.split(",").filter((x) => /^[A-Za-z0-9]{1,6}:\d{1,6}:\d{1,6}$/.test(x)).slice(0, 80)),
});

export interface Track {
  /** body tvaru [lat, lon] */
  pts: [number, number][];
  /** zastávky na trase: vzdálenost od začátku (m) a plánovaný čas od první zastávky (min) */
  stops: { d: number; t: number; name: string; id: string; u?: number }[];
  /** plánované odjezdy z první zastávky trasy (epoch ms) pro spoje kolem teď – podle jízdního řádu */
  at0?: number[];
}

interface Built {
  track: Track;
  /** vzory trasy se stejným pokračováním a pozice první zastávky v nich */
  variants: { p: Pattern; j: number }[];
}

const AHEAD = 5;
const M = 111_320;
const dist = (a: LatLon, b: LatLon) => Math.hypot((a.lon - b.lon) * M * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * M);

const byLine = new WeakMap<NetworkIndex, Map<string, Pattern[]>>();
function patternsOf(idx: NetworkIndex, line: string): Pattern[] {
  let m = byLine.get(idx);
  if (!m) {
    m = new Map();
    for (const p of idx.data.patterns) {
      const k = p.line.toUpperCase();
      (m.get(k) ?? m.set(k, []).get(k)!).push(p);
    }
    byLine.set(idx, m);
  }
  return m.get(line.toUpperCase()) ?? [];
}

const memo = new Map<string, Promise<Built | null>>();

async function buildTrack(idx: NetworkIndex, line: string, lastU: number, finalU: number): Promise<Built | null> {
  const { stops, platforms } = idx.data;
  const finalName = stops.find((s) => s.u?.includes(finalU))?.name;
  let best: { p: Pattern; j: number; score: number } | null = null;
  const matching: { p: Pattern; j: number }[] = [];
  for (const p of patternsOf(idx, line)) {
    const n = p.stops.length;
    const lastOk = stops[p.stops[n - 1]].u?.includes(finalU) || (finalName && normHeadsign(p.headsign) === normHeadsign(finalName));
    if (!lastOk) continue;
    const j = p.stops.findIndex((si, i) => i < n - 1 && stops[si].u?.includes(lastU));
    if (j < 0) continue;
    matching.push({ p, j });
    const trips = p.times.wd.length + p.times.sat.length + p.times.sun.length;
    if (!best || trips > best.score) best = { p, j, score: trips };
  }
  if (!best) return null;
  const { p, j } = best;
  const end = Math.min(p.stops.length - 1, j + AHEAD);
  const at = (i: number): LatLon => {
    const pl = p.platforms[i] >= 0 ? platforms[p.platforms[i]] : null;
    const s = pl && !pl.approximate ? pl : stops[p.stops[i]];
    return { lat: s.lat, lon: s.lon };
  };
  const profile = p.mode === "tram" ? "tram" : "road";
  const pts: LatLon[] = [];
  const out: Track["stops"] = [];
  let total = 0;
  const add = (q: LatLon) => {
    if (pts.length) total += dist(pts[pts.length - 1], q);
    pts.push(q);
  };
  for (let i = j; i <= end; i++) {
    if (i === j) {
      add(at(i));
    } else {
      const raw = await prebuiltPath(profile, at(i - 1), at(i));
      const seg = raw ? despike(snapEnds(raw)) : [at(i - 1), at(i)];
      for (const q of seg.slice(1)) add(q);
      // zastávka = nejbližší bod tvaru k nástupišti (konce úseků jsou zkrácené na síť)
    }
    out.push({ d: Math.round(total), t: p.offsets[i] - p.offsets[j], name: stops[p.stops[i]].name, id: stops[p.stops[i]].id, u: stops[p.stops[i]].u?.[0] });
  }
  // varianty se stejnými příštími zastávkami (jiný začátek trasy, jiný kalendář)
  const next = p.stops.slice(j, end + 1).join(",");
  const variants = matching.filter((m) => m.p.stops.slice(m.j, m.j + (end - j) + 1).join(",") === next);
  return { track: { pts: pts.map((q) => [Math.round(q.lat * 1e5) / 1e5, Math.round(q.lon * 1e5) / 1e5]), stops: out }, variants };
}

/** plánované časy průjezdu první zastávkou trasy ±3 h kolem teď */
function scheduleAt0(idx: NetworkIndex, b: Built, nowMs: number): number[] {
  const days = serviceDays(idx, nowMs);
  const lo = nowMs - 3 * 3600_000, hi = nowMs + 3 * 3600_000;
  const out = new Set<number>();
  for (const { p, j } of b.variants)
    for (const day of days)
      for (const start of timesFor(p, day)) {
        const t = day.base + (start + p.offsets[j]) * 60_000;
        if (t >= lo && t <= hi) out.add(t);
      }
  return [...out].sort((x, y) => x - y);
}

export async function GET(req: Request) {
  const q = parseQuery(req.url, query);
  if (!q.ok) return q.res;
  const { index } = await getNetwork();
  const tracks: Record<string, Track | null> = {};
  const nowMs = Date.now();
  await Promise.all(
    q.data.k.map(async (key) => {
      const [line, a, b] = key.split(":");
      let pr = memo.get(key);
      if (!pr) {
        pr = buildTrack(index, line, Number(a), Number(b)).catch(() => null);
        memo.set(key, pr);
        if (memo.size > 5000) memo.delete(memo.keys().next().value!);
      }
      const built = await pr;
      tracks[key] = built ? { ...built.track, at0: scheduleAt0(index, built, nowMs) } : null;
    }),
  );
  // tvar se nemění, ale časy spojů ano – CDN je drží 10 min
  return Response.json({ tracks }, { headers: { "Cache-Control": "public, max-age=600, s-maxage=600, stale-while-revalidate=3600" } });
}
