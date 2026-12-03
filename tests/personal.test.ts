import { describe, expect, it } from "vitest";
import { decodeBackup, encodeBackup, extractBackup } from "../src/lib/backup";
import { learnedScores, ruleMatches } from "../src/lib/habits";
import { DEFAULT_SETTINGS } from "../src/lib/settings";
import { computeStats, newTrip, tripToLog } from "../src/lib/trip";
import { tripState } from "../src/lib/tripLive";
import type { StreamVehicle } from "../src/lib/liveVehicles";
import type { Connection, Leg } from "../src/lib/types";
import { badWeather, leastWalking } from "../src/lib/weatherAdvice";

const T0 = Date.UTC(2026, 11, 2, 7, 0); // středa 8:00 v Praze
const min = 60_000;

function leg(line: string, names: string[], dep: number, step = 2, extra: Partial<Leg> = {}): Leg {
  return {
    line,
    mode: "tram",
    night: false,
    headsign: "Konečná",
    fromStopId: names[0],
    fromStopName: names[0],
    toStopId: names[names.length - 1],
    toStopName: names[names.length - 1],
    departure: dep,
    arrival: dep + (names.length - 1) * step * min,
    delayMin: 0,
    stopsCount: names.length - 1,
    fromPlatform: null,
    path: names.map((name, i) => ({ name, lat: 49.2 + i * 0.002, lon: 16.6, time: dep + i * step * min })),
    ...extra,
  };
}

const uName = new Map<number, string>([
  [1, "A"], [2, "B"], [3, "C"], [4, "D"], [5, "E"], [9, "Konečná"], [10, "X"], [11, "Y"],
]);
const veh = (id: number, line: string, lastU: number, delayMin = 0): StreamVehicle => ({ id, line, mode: "tram", lat: 49.2, lon: 16.6, bearing: 0, delayMin, lastU, finalU: 9, lowFloor: true, inactive: false, updated: T0 });

describe("probíhající cesta", () => {
  const l1 = leg("12", ["A", "B", "C", "D"], T0 + 10 * min);
  const l2 = leg("4", ["D", "X", "Y"], T0 + 19 * min, 2, { transferWalkMin: 1 });
  const conn: Connection = { id: "c1", legs: [l1, l2], walkToTargetMin: 3, departure: l1.departure, arrival: l2.arrival + 3 * min, transfers: 1 };

  it("před odjezdem: vyraz včas", () => {
    const t = newTrip(conn, null, 5);
    const st = tripState(t, [], uName, T0, null);
    expect(st.phase.kind).toBe("go");
    if (st.phase.kind === "go") expect(Math.round(st.phase.leaveInMin)).toBe(5);
  });

  it("spoj za hodinu: dnešní zpoždění ostatních vozů linky neodkládá odchod", () => {
    const far = leg("12", ["A", "B", "C", "D"], T0 + 76 * min);
    const t = newTrip({ ...conn, legs: [far], departure: far.departure }, null, 10);
    // vůz linky 12 jinde na trati se zpožděním 6 min (lastU mimo můj úsek)
    const st = tripState(t, [veh(1902, "12", 10, 6)], uName, T0, null);
    expect(st.legs[0].delayMin).toBe(0);
    if (st.phase.kind === "go") expect(Math.round(st.phase.leaveInMin)).toBe(66);
  });

  it("zpoždění blízkého spoje z ostatních vozů: ukáže se, ale odchod se podle něj neodkládá", () => {
    const near = leg("12", ["A", "B", "C", "D"], T0 + 15 * min);
    const t = newTrip({ ...conn, legs: [near], departure: near.departure }, null, 10);
    const st = tripState(t, [veh(1902, "12", 10, 6)], uName, T0, null);
    expect(st.legs[0]).toMatchObject({ delayMin: 6, delaySrc: "line" });
    if (st.phase.kind === "go") expect(Math.round(st.phase.leaveInMin)).toBe(5);
  });

  it("ve voze: počítá zastávky do výstupu a pozná vůz podle jízdního řádu", () => {
    const t = newTrip(conn, null, 5);
    // vůz linky 12 projel B, podle řádu má v T0+13 min za sebou A a B
    const st = tripState(t, [veh(1901, "12", 2)], uName, T0 + 13 * min, null);
    expect(st.phase).toMatchObject({ kind: "ride", leg: 0, toAlight: 2 });
    expect(st.learned[0]).toBe(1901);
  });

  it("vůz stojí na nástupní zastávce → ještě nejedeš", () => {
    const t = newTrip(conn, null, 5);
    const st = tripState(t, [veh(1901, "12", 1)], uName, T0 + 10 * min, null);
    expect(st.phase).toMatchObject({ kind: "go", atStop: true });
    // GPS u vozu → už jedu
    const st2 = tripState(t, [veh(1901, "12", 1)], uName, T0 + 10 * min, { lat: 49.2, lon: 16.6 });
    expect(st2.phase.kind).toBe("ride");
  });

  it("zpožděný první vůz → přestup nestihneš", () => {
    const t = { ...newTrip(conn, null, 5), vehicleIds: [1901, null] };
    const st = tripState(t, [veh(1901, "12", 2, 5)], uName, T0 + 16 * min, null);
    expect(st.transfer?.leg).toBe(1);
    // příjezd 16+5 = 21 min, chůze 1 min, druhý spoj v 19 → chybí ~3 min
    expect(st.transfer!.marginMin).toBeLessThan(0);
  });

  it("na konci úseku přejde na čekání na přestup", () => {
    const t = { ...newTrip(conn, null, 5), vehicleIds: [1901, null] };
    const st = tripState(t, [veh(1901, "12", 4)], uName, T0 + 16.5 * min, null);
    expect(st.phase).toMatchObject({ kind: "wait", leg: 1 });
  });

  it("statistiky z historie", () => {
    const t = newTrip(conn, { lat: 49.2, lon: 16.6, name: "Domů" }, 5);
    const log = tripToLog(t, 2);
    expect(log.km).toBeGreaterThan(0);
    expect(log.lines).toEqual(["12", "4"]);
    const s = computeStats([log, { ...log, dep: log.dep + 86_400_000 }]);
    expect(s.trips).toBe(2);
    expect(s.topLines[0].n).toBe(2);
    expect(s.co2SavedKg).toBeGreaterThanOrEqual(0);
  });
});

describe("návyky a pravidla cílů", () => {
  it("pravidlo ve všední dny 7–9", () => {
    const r = { days: [1, 2, 3, 4, 5], from: 420, to: 540 };
    expect(ruleMatches(r, 3, 480)).toBe(true);
    expect(ruleMatches(r, 6, 480)).toBe(false);
    expect(ruleMatches(r, 3, 600)).toBe(false);
  });
  it("pravidlo přes půlnoc patří k předchozímu dni", () => {
    const r = { days: [5], from: 22 * 60, to: 2 * 60 };
    expect(ruleMatches(r, 6, 60)).toBe(true); // sobota 1:00 = páteční noc
    expect(ruleMatches(r, 5, 23 * 60)).toBe(true);
    expect(ruleMatches(r, 5, 60)).toBe(false);
  });
  it("naučené skóre podle podobné denní doby", () => {
    const day = 86_400_000;
    const picks: [string, number][] = [1, 2, 7, 8, 9].map((d) => ["work", T0 - d * day] as [string, number]);
    picks.push(["home", T0 - day + 9 * 3_600_000]);
    const s = learnedScores(picks, T0);
    expect(s.get("work")! > 2).toBe(true);
    expect(s.get("home") ?? 0).toBe(0);
  });
});

describe("přenos nastavení", () => {
  it("zakóduje a načte zpět", () => {
    const st = { ...DEFAULT_SETTINGS, walkSpeedKmh: 5.5, appearance: { ...DEFAULT_SETTINGS.appearance, theme: "dark" as const } };
    const code = encodeBackup(st, []);
    expect(code.length).toBeLessThan(1500);
    const back = decodeBackup(extractBackup(`https://brnogo.example/?nastaveni=${code}`)!);
    expect(back?.settings.walkSpeedKmh).toBe(5.5);
    expect(back?.settings.appearance.theme).toBe("dark");
    expect(back?.settings.destinations.length).toBe(DEFAULT_SETTINGS.destinations.length);
  });
  it("poškozený kód odmítne", () => expect(decodeBackup("nesmysl")).toBeNull());
});

describe("počasí", () => {
  const w = { temperatureC: 8, precipitationMm: 1.2, precipitationProbability: 90, windMs: 3, weatherCode: 63, isDay: true, fetchedAt: "" };
  it("pozná déšť", () => expect(badWeather(w)?.kind).toBe("rain"));
  it("hezky = nic", () => expect(badWeather({ ...w, precipitationMm: 0, weatherCode: 1 })).toBeNull());
  it("vybere spoj s nejmenší chůzí", () => {
    const a = { id: "a", legs: [leg("1", ["A", "B"], T0)], walkToTargetMin: 9, departure: T0, arrival: T0 + 20 * min, transfers: 0 };
    const b = { id: "b", legs: [leg("2", ["A", "B"], T0)], walkToTargetMin: 2, departure: T0, arrival: T0 + 24 * min, transfers: 0 };
    expect(leastWalking([a, b], 3)).toEqual({ id: "b", savedMin: 7, laterMin: 4 });
  });
});

describe("offline jízdní řád", async () => {
  const { readFileSync } = await import("node:fs");
  const { indexNetwork } = await import("../src/lib/network/router");
  const { runConnections, runDepartures, connectionsQuery } = await import("../src/lib/network/queries");
  const { scheduledVehicles } = await import("../src/lib/offline/scheduleVehicles");
  const idx = indexNetwork(JSON.parse(readFileSync("data/network.gtfs.json", "utf8")));
  const noon = Date.UTC(2026, 11, 2, 11, 0);
  it("spoje se spočítají bez serveru", () => {
    const q = connectionsQuery.parse({ from: "ceska", toLat: "49.22986", toLon: "16.59559" });
    const r = runConnections(idx, q, noon);
    expect(r?.connections.length).toBeGreaterThan(0);
    expect(runDepartures(idx, { stop: "ceska", limit: 10, horizon: 60 }, noon)?.departures.length).toBeGreaterThan(0);
  });
  it("vozy podle jízdního řádu", () => {
    const v = scheduledVehicles(idx, null, noon);
    expect(v.length).toBeGreaterThan(150);
    expect(v.every((x) => x.scheduled && Number.isFinite(x.lat) && Math.abs(x.lat - 49.2) < 0.6)).toBe(true);
  });
});

describe("být tam do", async () => {
  const { readFileSync } = await import("node:fs");
  const { indexNetwork } = await import("../src/lib/network/router");
  const { runConnections, connectionsQuery } = await import("../src/lib/network/queries");
  const idx = indexNetwork(JSON.parse(readFileSync("data/network.gtfs.json", "utf8")));
  const now = Date.UTC(2026, 11, 2, 6, 0); // středa 7:00
  const by = Date.UTC(2026, 11, 2, 7, 0); // chci být v 8:00
  it("najde nejpozdější spoje, které dorazí včas", () => {
    const q = connectionsQuery.parse({ from: "ceska", toLat: "49.22986", toLon: "16.59559", arriveBy: String(by), at: String(now) });
    const r = runConnections(idx, q, now)!;
    expect(r.connections.length).toBeGreaterThan(0);
    expect(r.connections.every((c) => c.arrival <= by)).toBe(true);
    // nejpozdější odjezd je blízko cílového času (cesta ~20 min)
    const latest = Math.max(...r.connections.map((c) => c.departure));
    expect(by - Math.max(...r.connections.map((c) => c.arrival))).toBeLessThan(12 * 60_000);
    expect(by - latest).toBeLessThan(40 * 60_000);
  });
});

// ---- nové: zpoždění z historie, sdílení cesty, odznaky, typy vozů ----------------------------
import { observeLeg, typicalDelay } from "@/lib/delays";
import { decodeTrip, encodeTrip } from "@/lib/tripShare";
import { computeBadges } from "@/lib/achievements";
import { fleetInfo } from "@/lib/fleet";
import { accessibleParams } from "@/lib/network/queries";
import type { Leg as LegT } from "@/lib/types";

describe("obvyklé zpoždění", () => {
  it("medián z více dnů, jen ve stejném typu dne a okně ±15 min", () => {
    // pondělí 3.–21. 11. 2025 (pracovní dny), odjezd 7:42 Praha
    const base = Date.parse("2025-11-03T06:42:00Z");
    const leg = (dayOffset: number, delay: number) =>
      ({ line: "4", fromStopId: "ceska", departure: base + dayOffset * 86_400_000, delayMin: delay, vehicle: { id: 1 } }) as unknown as LegT;
    expect(typicalDelay("4", "ceska", base)).toBeNull();
    [0, 1, 2, 3, 4].forEach((d, i) => observeLeg(leg(d, [2, 3, 3, 5, 1][i]), base + d * 86_400_000 - 60_000));
    const t = typicalDelay("4", "ceska", base + 7 * 86_400_000);
    expect(t?.median).toBe(3);
    expect(t?.days).toBe(5);
    // víkend se nepočítá
    expect(typicalDelay("4", "ceska", base + 5 * 86_400_000)).toBeNull();
    // daleko před odjezdem se neměří
    observeLeg(leg(8, 9), base + 8 * 86_400_000 - 20 * 60_000);
    expect(typicalDelay("4", "ceska", base)?.days).toBe(5);
  });
});

describe("sdílení cesty", () => {
  it("zakóduje a rozbalí cestu", () => {
    const c = {
      id: "x",
      legs: [
        { line: "4", mode: "tram", fromStopName: "Česká", toStopName: "Hlavní nádraží", departure: 1_700_000_000_000, arrival: 1_700_000_420_000, path: [{ name: "Česká", lat: 49.1979, lon: 16.6059, time: 0 }, { name: "Hlavní nádraží", lat: 49.1918, lon: 16.6129, time: 0 }] },
      ],
      arrival: 1_700_000_600_000,
      transfers: 0,
    };
    const trip = { id: "t", startedAt: 0, connection: c, target: { lat: 49.19, lon: 16.61, name: "Nádraží" }, walkMin: 0, vehicleIds: [1923], told: [], boarded: [] } as never;
    const d = decodeTrip(encodeTrip(trip, 1_700_000_600_000, []));
    expect(d?.name).toBe("Nádraží");
    expect(d?.legs[0].vehicleId).toBe(1923);
    expect(d?.legs[0].from.name).toBe("Česká");
    expect(decodeTrip("nesmysl")).toBeNull();
  });
});

describe("odznaky a vozy", () => {
  it("počítá postup odznaků", () => {
    const log = { at: 0, dep: Date.parse("2025-11-03T03:50:00Z"), arr: 0, lines: ["N89", "4"], modes: ["bus", "tram"], km: 12, rideMin: 20, waitMin: 2, from: "A", to: "B", transfers: 1, lateMin: 0 } as never;
    const b = computeBadges([log], { "1": "tram", "4": "tram" });
    expect(b.find((x) => x.id === "first")?.done).toBe(true);
    expect(b.find((x) => x.id === "night")?.done).toBe(true);
    expect(b.find((x) => x.id === "early")?.done).toBe(true);
    expect(b.find((x) => x.id === "alltrams")?.progressText).toBe("1 / 2");
  });
  it("typ vozu a nízká podlaha ze streamu", () => {
    expect(fleetInfo({ mode: "tram", id: 1923, lowFloor: true }).name).toMatch(/13T/);
    expect(fleetInfo({ mode: "tram", id: 1601, lowFloor: false }).floor).toBe("none");
    expect(fleetInfo({ mode: "bus", id: 2101, lowFloor: true }).type).toBe("BUS18");
  });
  it("bezbariérově = delší přestupy", () => {
    const p = { transferMin: 2, transferPenaltyMin: 3, transferWalkFactor: 1, transferBufferMin: 0 };
    expect(accessibleParams(p, false)).toBe(p);
    expect(accessibleParams(p, true)).toEqual({ transferMin: 4, transferPenaltyMin: 5, transferWalkFactor: 1.5, transferBufferMin: 2 });
  });
});
