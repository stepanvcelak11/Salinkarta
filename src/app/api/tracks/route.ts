import { z } from "zod";
import { normHeadsign } from "@/lib/liveVehicles";
import type { Pattern } from "@/lib/network/model";
import type { NetworkIndex } from "@/lib/network/router";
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
  stops: { d: number; t: number; name: string; id: string }[];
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

const memo = new Map<string, Promise<Track | null>>();

async function buildTrack(idx: NetworkIndex, line: string, lastU: number, finalU: number): Promise<Track | null> {
  const { stops, platforms } = idx.data;
  const finalName = stops.find((s) => s.u?.includes(finalU))?.name;
  let best: { p: Pattern; j: number; score: number } | null = null;
  for (const p of patternsOf(idx, line)) {
    const n = p.stops.length;
    const lastOk = stops[p.stops[n - 1]].u?.includes(finalU) || (finalName && normHeadsign(p.headsign) === normHeadsign(finalName));
    if (!lastOk) continue;
    const j = p.stops.findIndex((si, i) => i < n - 1 && stops[si].u?.includes(lastU));
    if (j < 0) continue;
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
    out.push({ d: Math.round(total), t: p.offsets[i] - p.offsets[j], name: stops[p.stops[i]].name, id: stops[p.stops[i]].id });
  }
  return { pts: pts.map((q) => [Math.round(q.lat * 1e5) / 1e5, Math.round(q.lon * 1e5) / 1e5]), stops: out };
}

export async function GET(req: Request) {
  const q = parseQuery(req.url, query);
  if (!q.ok) return q.res;
  const { index } = await getNetwork();
  const tracks: Record<string, Track | null> = {};
  await Promise.all(
    q.data.k.map(async (key) => {
      const [line, a, b] = key.split(":");
      let pr = memo.get(key);
      if (!pr) {
        pr = buildTrack(index, line, Number(a), Number(b)).catch(() => null);
        memo.set(key, pr);
        if (memo.size > 5000) memo.delete(memo.keys().next().value!);
      }
      tracks[key] = await pr;
    }),
  );
  return Response.json({ tracks }, { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" } });
}
