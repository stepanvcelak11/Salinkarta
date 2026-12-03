/** Odjezdy zastávky doplněné o živá zpoždění (z poloh vozů stejné linky a směru). */
import { normHeadsign, type StreamVehicle } from "./liveVehicles";
import type { DeparturesResponse } from "./types";

export type Dep = DeparturesResponse["departures"][number];

/** zpoždění vozů ostatních linek platí jen pro spoje, které jedou brzy */
export const LIVE_HORIZON_MS = 25 * 60_000;

const key = (line: string, headsign: string) => `${line.toUpperCase()}|${normHeadsign(headsign)}`;

/**
 * Medián zpoždění živých vozů podle linky a cíle (směru). Vozy podle jízdního řádu a odstavené
 * se nepočítají. Vůz bez známého cíle se počítá do „linka|*“ jako záloha.
 */
export function directionDelays(vehicles: Iterable<StreamVehicle>, uName: Map<number, string>): Map<string, number> {
  const acc = new Map<string, number[]>();
  const push = (k: string, d: number) => (acc.get(k) ?? acc.set(k, []).get(k)!).push(d);
  for (const v of vehicles) {
    if (v.scheduled || v.inactive) continue;
    const fin = v.finalU !== null ? uName.get(v.finalU) : undefined;
    if (fin) push(key(v.line, fin), v.delayMin);
    push(`${v.line.toUpperCase()}|*`, v.delayMin);
  }
  const out = new Map<string, number>();
  for (const [k, ds] of acc) {
    ds.sort((a, b) => a - b);
    out.set(k, ds[ds.length >> 1]);
  }
  return out;
}

/** Odhad zpoždění odjezdu (min) nebo null, když o lince/směru nic živého nevíme. */
export function delayFor(delays: Map<string, number> | null, d: Pick<Dep, "line" | "headsign" | "departure">, now: number): number | null {
  if (!delays || d.departure - now > LIVE_HORIZON_MS) return null;
  const v = delays.get(key(d.line, d.headsign)) ?? delays.get(`${d.line.toUpperCase()}|*`);
  return v === undefined ? null : Math.max(0, Math.round(v));
}

export interface LiveDep extends Dep {
  delayMin: number | null;
  /** odhad skutečného odjezdu */
  expected: number;
}

export function withDelays(deps: Dep[], delays: Map<string, number> | null, now: number): LiveDep[] {
  return deps
    .map((d) => {
      const delayMin = delayFor(delays, d, now);
      return { ...d, delayMin, expected: d.departure + (delayMin ?? 0) * 60_000 };
    })
    .filter((d) => d.expected >= now - 30_000)
    .sort((a, b) => a.expected - b.expected);
}

export interface DirectionGroup {
  key: string;
  line: string;
  mode: Dep["mode"];
  night: boolean;
  headsign: string;
  platform: string | null;
  next: LiveDep[];
}

/** Seskupí odjezdy podle linky a směru; pořadí podle nejbližšího odjezdu. */
export function byDirection(deps: LiveDep[], perGroup = 2): DirectionGroup[] {
  const groups = new Map<string, DirectionGroup>();
  for (const d of deps) {
    const k = key(d.line, d.headsign);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { key: k, line: d.line, mode: d.mode, night: d.night, headsign: d.headsign, platform: d.platform?.code ?? null, next: [] }));
    if (g.next.length < perGroup) g.next.push(d);
  }
  return [...groups.values()].sort((a, b) => a.next[0].expected - b.next[0].expected);
}
