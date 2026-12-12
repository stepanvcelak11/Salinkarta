/**
 * Živý stav probíhající cesty: kde je můj vůz, kolik zastávek do výstupu, stihnu přestup?
 * Čisté funkce (testovatelné) – vstupem jsou polohy vozů ze streamu a čísla zastávek KORDIS.
 */
import { shownMinutes, shownWalkMinutes, atStopWalk } from "./catch";
import { normHeadsign, type StreamVehicle } from "./liveVehicles";
import type { ActiveTrip } from "./trip";
import type { LatLon, Leg } from "./types";

export interface LegLive {
  vehicle: StreamVehicle | null;
  /** zpoždění (živě z vozu, jinak medián linky a směru), min */
  delayMin: number | null;
  /** index v leg.path poslední projeté zastávky (−1 = vůz ještě nedojel na nástup), null = nevíme */
  passed: number | null;
  /** zastávek do výstupu (0 = právě na výstupní), null = nevíme */
  toAlight: number | null;
  /** odkud zpoždění je: přímo z mého vozu / odhad z ostatních vozů linky / z jízdního řádu (API) */
  delaySrc: "vehicle" | "line" | "timetable";
}

export type Phase =
  | { kind: "go"; leg: 0; leaveInMin: number; depInMin: number; atStop?: boolean; /** už čekáš na nástupní zastávce */ here?: boolean }
  | { kind: "wait"; leg: number; depInMin: number; atStop?: boolean }
  | { kind: "ride"; leg: number; toAlight: number | null; arrInMin: number }
  | { kind: "walk"; arrInMin: number }
  | { kind: "done" };

export interface TransferCheck {
  /** úsek, na který se přestupuje */
  leg: number;
  /** rezerva v minutách (záporná = nestihneš) */
  marginMin: number;
  /** odhad příjezdu na přestupní zastávku (ms) */
  arriveAt: number;
}

export interface TripState {
  legs: LegLive[];
  phase: Phase;
  transfer: TransferCheck | null;
  /** odhad příjezdu do cíle (ms) */
  arrival: number;
  /** nově poznané vozy pro úseky (k uložení) */
  learned: (number | null)[];
}

const same = (a: string, b: string) => normHeadsign(a) === normHeadsign(b);

function pathIndexOf(leg: Leg, stopName: string | undefined): number {
  if (!stopName || !leg.path) return -1;
  // od konce: u okružních linek se název může opakovat, rozhoduje pozdější výskyt před výstupem
  for (let k = leg.path.length - 1; k >= 0; k--) if (same(leg.path[k].name, stopName)) return k;
  return -1;
}

/** Kolik zastávek úseku má vůz podle jízdního řádu (a zpoždění) už projetých. */
function expectedPassed(leg: Leg, delayMin: number, now: number): number {
  const p = leg.path ?? [];
  let k = -1;
  for (let i = 0; i < p.length; i++) if (p[i].time + delayMin * 60_000 <= now) k = i;
  return k;
}

const dist = (a: LatLon, b: LatLon) => Math.hypot((a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * 111_320);

/** Medián zpoždění vozů linky jedoucích stejným směrem. */
function lineDelay(leg: Leg, vehicles: StreamVehicle[], uName: Map<number, string>): number | null {
  const ds = vehicles.filter((v) => v.line.toUpperCase() === leg.line.toUpperCase() && (v.finalU === null || same(uName.get(v.finalU) ?? "", leg.headsign))).map((v) => v.delayMin);
  if (!ds.length) return null;
  ds.sort((a, b) => a - b);
  return ds[ds.length >> 1];
}

/**
 * Najde vůz úseku: známé číslo vozu, jinak vůz linky, který je na úseku tam, kde by podle
 * jízdního řádu měl být (± 1 zastávka), případně nejblíž uživateli, když už jede.
 */
function matchLeg(leg: Leg, knownId: number | null, vehicles: StreamVehicle[], byId: Map<number, StreamVehicle>, uName: Map<number, string>, now: number, user: LatLon | null): StreamVehicle | null {
  if (knownId !== null) {
    const v = byId.get(knownId);
    if (v) return v;
  }
  // úsek ještě daleko v budoucnu – vůz neurčujeme
  if (leg.departure - now > 15 * 60_000) return null;
  let best: { v: StreamVehicle; score: number } | null = null;
  for (const v of vehicles) {
    if (v.line.toUpperCase() !== leg.line.toUpperCase()) continue;
    if (v.finalU !== null && uName.has(v.finalU) && !same(uName.get(v.finalU)!, leg.headsign) && !same(uName.get(v.finalU)!, leg.toStopName)) continue;
    const idx = pathIndexOf(leg, v.lastU !== null ? uName.get(v.lastU) : undefined);
    if (idx < 0) continue; // ještě není na mém úseku – podle něj nic nepoznáme
    const exp = expectedPassed(leg, v.delayMin, now);
    let score = Math.abs(idx - exp);
    if (user) score += Math.min(3, dist(user, v) / 150);
    if (score > 2.5) continue;
    if (!best || score < best.score) best = { v, score };
  }
  return best?.v ?? null;
}

export function tripState(trip: ActiveTrip, vehicles: StreamVehicle[], uName: Map<number, string>, now: number, user: LatLon | null): TripState {
  const c = trip.connection;
  const byId = new Map(vehicles.map((v) => [v.id, v]));
  const learned = [...trip.vehicleIds];
  const legs: LegLive[] = c.legs.map((leg, i) => {
    const v = matchLeg(leg, trip.vehicleIds[i] ?? null, vehicles, byId, uName, now, user);
    if (v && learned[i] === null) learned[i] = v.id;
    // zpoždění ostatních vozů linky platí jen pro spoj, který jede brzy (za hodinu může být úplně jinak)
    const lineD = !v && leg.departure - now < 20 * 60_000 ? lineDelay(leg, vehicles, uName) : null;
    const delayMin = v ? v.delayMin : (lineD ?? leg.delayMin);
    const delaySrc: LegLive["delaySrc"] = v ? "vehicle" : lineD !== null ? "line" : "timetable";
    let passed: number | null = null;
    if (v) {
      const idx = pathIndexOf(leg, v.lastU !== null ? uName.get(v.lastU) : undefined);
      // vůz ještě před nástupem (lastU mimo úsek) = −1, pokud je teprve na cestě k nám
      passed = idx >= 0 ? idx : leg.departure + (delayMin ?? 0) * 60_000 > now ? -1 : null;
    }
    const last = (leg.path?.length ?? 0) - 1;
    const toAlight = passed !== null && passed >= 0 && last > 0 ? Math.max(0, last - passed) : null;
    return { vehicle: v, delayMin, passed, toAlight, delaySrc };
  });

  const d = (i: number) => Math.max(0, legs[i].delayMin ?? 0) * 60_000;
  const depAt = (i: number) => c.legs[i].departure + d(i);
  const arrAt = (i: number) => c.legs[i].arrival + d(i);
  const lastLeg = c.legs.length - 1;
  const arrival = arrAt(lastLeg) + c.walkToTargetMin * 60_000;

  // ve kterém úseku jsme: první, který ještě neskončil
  let k = 0;
  while (k <= lastLeg) {
    const L = legs[k];
    const ended = L.toAlight === 0 || (L.toAlight === null && arrAt(k) <= now);
    if (!ended) break;
    k++;
  }
  const min = (ms: number) => (ms - now) / 60_000;
  let phase: Phase;
  if (k > lastLeg) phase = arrival > now ? { kind: "walk", arrInMin: min(arrival) } : { kind: "done" };
  else {
    const L = legs[k];
    // vůz stojí na nástupní zastávce (poslední projetá = nástupní): jedeš, až když odjede,
    // nebo když tě GPS ukazuje přímo u něj
    const atStop = L.passed === 0 && !!L.vehicle;
    const withMe = atStop && !!user && dist(user, L.vehicle!) < 60;
    const rolling = trip.boarded.includes(k) || (L.passed !== null && L.passed >= 1) || withMe || (L.passed === null && depAt(k) <= now);
    if (rolling) phase = { kind: "ride", leg: k, toAlight: L.toAlight, arrInMin: min(arrAt(k)) };
    // stejné zaokrouhlení jako „Stíhám to?“ na kartě spoje (ať si čísla neodporují)
    // kdy vyrazit: na zpoždění spoléhat opatrně – vůz ho může dohnat. Počítá se jen zpoždění
    // přímo mého vozu a o minutu menší; odhad z ostatních vozů linky se nepočítá vůbec.
    else if (k === 0) {
      const safe = legs[0].delaySrc === "vehicle" ? Math.max(0, (legs[0].delayMin ?? 0) - 1) * 60_000 : 0;
      phase = { kind: "go", leg: 0, depInMin: min(depAt(0)), leaveInMin: shownMinutes(min(c.legs[0].departure + safe)) - shownWalkMinutes(trip.walkMin), atStop, here: atStopWalk(trip.walkMin) };
    }
    else phase = { kind: "wait", leg: k, depInMin: min(depAt(k)), atStop };
  }

  // přestup: stihnu navazující spoj s ohledem na zpoždění obou vozů?
  let transfer: TransferCheck | null = null;
  const cur = phase.kind === "ride" ? phase.leg : phase.kind === "go" ? 0 : null;
  if (cur !== null && cur < lastLeg) {
    const next = c.legs[cur + 1];
    const walk = next.transferWalkMin ?? (next.fromStopName === c.legs[cur].toStopName ? 0.5 : 2);
    // u navazujícího spoje počítej jen se zpožděním konkrétního vozu (medián linky by mohl lhát)
    const nextDep = next.departure + (legs[cur + 1].vehicle ? d(cur + 1) : 0);
    transfer = { leg: cur + 1, marginMin: Math.round(((nextDep - arrAt(cur)) / 60_000 - walk) * 10) / 10, arriveAt: arrAt(cur) };
  }
  return { legs, phase, transfer, arrival, learned };
}
