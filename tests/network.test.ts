import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { buildFallbackNetwork } from "@/lib/network/fallback";
import { buildNetworkFromGtfs } from "@/lib/network/gtfs";
import { findLastDayConnection, findNightOptions } from "@/lib/network/night";
import { DEFAULT_ROUTE_OPTIONS, findConnections, indexNetwork } from "@/lib/network/router";
import { connectionsQuery, runConnections } from "@/lib/network/queries";
import { pragueMidnight } from "@/lib/time";

const idx = indexNetwork(buildFallbackNetwork());
// středa 2. 12. 2026 08:00 Praha
const wedMorning = Date.UTC(2026, 11, 2, 7, 0);

describe("záložní síť", () => {
  it("má zastávky s typy dopravy", () => {
    const hl = idx.data.stops.find((s) => s.id === "hlavni-nadrazi")!;
    expect(hl.modes).toContain("tram");
    expect(hl.lines).toContain("N94");
    const tp = idx.data.stops.find((s) => s.id === "technologicky-park")!;
    expect(tp.modes).toEqual(expect.arrayContaining(["tram", "trolleybus", "bus"]));
  });

  it("přímý spoj Česká → Technologický park (12/32)", () => {
    const res = findConnections(idx, "ceska", { lat: 49.23156, lon: 16.5769 }, { ...DEFAULT_ROUTE_OPTIONS, nowMs: wedMorning });
    expect(res.length).toBeGreaterThan(0);
    expect(res.length).toBeLessThanOrEqual(4);
    expect(res[0].legs[0].fromStopId).toBe("ceska");
    expect(res[0].legs[0].fromPlatform).not.toBeNull();
    expect(res[0].legs[0].fromPlatform!.approximate).toBe(true);
    expect(res.some((c) => c.transfers === 0)).toBe(true);
    for (const c of res) expect(c.departure).toBeGreaterThanOrEqual(wedMorning);
  });

  it("spoj s přestupem Mendlovo náměstí → Královo Pole, nádraží", () => {
    const res = findConnections(idx, "mendlovo-namesti", { lat: 49.22986, lon: 16.59559 }, { ...DEFAULT_ROUTE_OPTIONS, nowMs: wedMorning });
    expect(res.length).toBeGreaterThan(0);
    const c = res[0];
    expect(c.legs[c.legs.length - 1].arrival).toBeGreaterThan(c.legs[0].departure);
    if (c.transfers === 1) expect(c.legs[1].departure).toBeGreaterThanOrEqual(c.legs[0].arrival + 2 * 60_000);
  });

  it("noční rozjezd domů", () => {
    const night = Date.UTC(2026, 11, 2, 22, 40); // 23:40 Praha
    const opts = findNightOptions(idx, { position: { lat: 49.19072, lon: 16.61255 }, originStopId: "hlavni-nadrazi", home: { lat: 49.22986, lon: 16.59559 }, nowMs: night, walkSpeedKmh: 4.8, detour: 1.25 });
    expect(opts.length).toBeGreaterThan(0);
    expect(opts[0].nightLeg.line).toMatch(/^N/);
    expect(opts[0].leaveBy).toBeGreaterThanOrEqual(night - 30_000);
  });

  it("noční spoj z daleka přes uzel", () => {
    const night = Date.UTC(2026, 11, 2, 21, 30); // 22:30
    const opts = findNightOptions(idx, { position: { lat: 49.21068, lon: 16.68356 }, originStopId: "lisen-mifkova", home: { lat: 49.23156, lon: 16.5769 }, nowMs: night, walkSpeedKmh: 4.8, detour: 1.25 });
    expect(opts.length).toBeGreaterThan(0);
    expect(opts[0].access.kind).toBe("transit");
    expect(opts[0].boardStop.id).toBe("hlavni-nadrazi");
    // dojezd na uzel má být co nejpozději (ne hodiny předem)
    expect(opts[0].nightLeg.departure - opts[0].leaveBy).toBeLessThan(60 * 60_000);
  });

  it("odpoledne z Mendlova náměstí domů do KP nejede přes Řečkovice zpět", () => {
    const t = Date.UTC(2026, 11, 2, 13, 45);
    const opts = findNightOptions(idx, { position: { lat: 49.1918, lon: 16.5941 }, originStopId: "mendlovo-namesti", home: { lat: 49.22986, lon: 16.59559 }, nowMs: t, walkSpeedKmh: 4.8, detour: 1.25 });
    expect(opts.length).toBeGreaterThan(0);
    for (const o of opts) expect(o.boardStop.id).not.toBe("reckovice");
  });

  it("poslední denní spoj", () => {
    const evening = Date.UTC(2026, 11, 2, 19, 0);
    const c = findLastDayConnection(idx, "ceska", { lat: 49.23156, lon: 16.5769 }, evening, 4.8, 1.25);
    expect(c).not.toBeNull();
    expect(c!.legs.every((l) => !l.night)).toBe(true);
    expect(c!.departure).toBeGreaterThan(pragueMidnight(evening) + 22 * 3600_000);
  });
});

describe("GTFS parser", () => {
  it("zpracuje minimální feed", () => {
    const files = {
      "stops.txt": strToU8(
        'stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,platform_code\nA1,"Brno, Česká",49.1987,16.6051,0,,A\nA2,"Brno, Česká",49.1985,16.6053,0,,B\nB1,Hlavní nádraží,49.1907,16.6125,0,,\nC1,Mendlovo náměstí,49.1915,16.5935,0,,\nX1,Praha,50.08,14.43,0,,\n',
      ),
      "routes.txt": strToU8("route_id,route_short_name,route_type\nR1,1,0\nR25,25,3\nR101,101,3\nRN,N89,3\n"),
      "trips.txt": strToU8("route_id,service_id,trip_id,trip_headsign\nR1,S,T1,Hlavní nádraží\nR1,S,T2,Hlavní nádraží\nR25,S,T3,Mendlovo náměstí\nR101,S,T4,Praha\nRN,S,T5,Mendlovo náměstí\n"),
      "calendar.txt": strToU8("service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,0,0,20260101,20271231\n"),
      "stop_times.txt": strToU8(
        "trip_id,arrival_time,departure_time,stop_id,stop_sequence\nT1,08:00:00,08:00:00,A1,1\nT1,08:04:00,08:04:00,B1,2\nT2,08:10:00,08:10:00,A2,1\nT2,08:14:00,08:14:00,B1,2\nT3,09:00:00,09:00:00,B1,1\nT3,09:06:00,09:06:00,C1,2\nT4,10:00:00,10:00:00,B1,1\nT4,12:00:00,12:00:00,X1,2\nT5,24:30:00,24:30:00,B1,1\nT5,24:36:00,24:36:00,C1,2\n",
      ),
    };
    const net = buildNetworkFromGtfs(zipSync(files), { origin: "test", today: new Date(Date.UTC(2026, 11, 1, 12)) });
    expect(net.source).toBe("gtfs");
    expect(net.stops.map((s) => s.id).sort()).toEqual(["ceska", "hlavni-nadrazi", "mendlovo-namesti"]);
    const ceska = net.stops.find((s) => s.id === "ceska")!;
    expect(ceska.name).toBe("Česká");
    expect(ceska.modes).toEqual(["tram"]);
    const p1s = net.patterns.filter((p) => p.line === "1");
    expect(p1s.flatMap((p) => p.times.wd).sort()).toEqual([480, 490]);
    const codes = p1s.map((p) => net.platforms[p.platforms[0]].code).sort();
    expect(codes).toEqual(["A", "B"]);
    expect(net.patterns.find((p) => p.line === "25")!.mode).toBe("trolleybus");
    expect(net.patterns.some((p) => p.line === "101")).toBe(false);
    const n89 = net.patterns.find((p) => p.line === "N89")!;
    expect(n89.night).toBe(true);
    expect(n89.times.wd).toEqual([1470]);
    const p1 = p1s[0];
    expect(p1.times.sat).toEqual([]);
    const mendlak = net.stops.find((s) => s.id === "mendlovo-namesti")!;
    expect(mendlak.modes).toEqual(["trolleybus"]); // noční linky prioritu neovlivňují
  });
});

describe("styl cestování", () => {
  const target = { lat: 49.22986, lon: 16.59559 }; // Královo Pole, nádraží
  const run = (transferMin: number, transferPenaltyMin: number) =>
    findConnections(idx, "mendlovo-namesti", target, { ...DEFAULT_ROUTE_OPTIONS, nowMs: wedMorning, limit: 8, transferMin, transferPenaltyMin });

  it("„Spěchám“ připustí přestup na 1 minutu, „V pohodě“ nikdy pod 4 minuty", () => {
    for (const c of run(4, 8)) if (c.transfers) expect(c.legs[1].departure - c.legs[0].arrival).toBeGreaterThanOrEqual(4 * 60_000);
    for (const c of run(1, 0)) if (c.transfers) expect(c.legs[1].departure - c.legs[0].arrival).toBeGreaterThanOrEqual(60_000);
  });

  it("„Spěchám“ najde stejně rychlý nebo rychlejší nejlepší příjezd než „V pohodě“", () => {
    const best = (cs: { arrival: number }[]) => Math.min(...cs.map((c) => c.arrival));
    expect(best(run(1, 0))).toBeLessThanOrEqual(best(run(4, 8)));
  });

  it("penalizace přestupu upřednostní přímý spoj, když přestup ušetří málo", async () => {
    const { selectConnections } = await import("@/lib/network/router");
    const leg = (line: string, dep: number, arr: number) => ({ line, mode: "tram" as const, night: false, headsign: "x", fromStopId: "a", fromStopName: "a", toStopId: "b", toStopName: "b", departure: dep, arrival: arr, delayMin: null, stopsCount: 1, fromPlatform: null });
    const t0 = wedMorning;
    const direct = { id: "d", legs: [leg("1", t0, t0 + 20 * 60_000)], walkToTargetMin: 0, departure: t0, arrival: t0 + 20 * 60_000, transfers: 0 };
    const transfer = { id: "t", legs: [leg("2", t0, t0 + 8 * 60_000), leg("3", t0 + 9 * 60_000, t0 + 18 * 60_000)], walkToTargetMin: 0, departure: t0, arrival: t0 + 18 * 60_000, transfers: 1 };
    expect(selectConnections([direct, transfer], 4, 75, 8).map((c) => c.id)).toEqual(["d"]);
    expect(selectConnections([direct, transfer], 4, 75, 0).map((c) => c.id)).toEqual(["t"]);
  });
});

describe("docházka při přestupu", () => {
  it("oficiální čas IDS JMK má přednost, jinak odhad ze vzdálenosti nástupišť", async () => {
    const { indexNetwork, transferWalk } = await import("@/lib/network/router");
    const base = buildFallbackNetwork();
    const data = {
      ...base,
      platforms: [
        { code: "1", approximate: false, lat: 49.2, lon: 16.6 },
        { code: "2", approximate: false, lat: 49.2, lon: 16.6001 }, // ~7 m
        { code: "3", approximate: false, lat: 49.2008, lon: 16.6 }, // ~89 m – přes ulici
      ],
      transfers: [0, 2, 4],
    };
    const ix = indexNetwork(data);
    expect(transferWalk(ix, 0, 2)).toMatchObject({ walkMin: 4, official: true });
    expect(transferWalk(ix, 0, 1).walkMin).toBeLessThanOrEqual(0.5);
    const far = transferWalk(ix, 1, 2);
    expect(far.official).toBe(false);
    expect(far.walkMin).toBeGreaterThan(2); // chůze + semafor
  });
});

describe("vylepšené hledání", () => {
  it("přesný kalendář podle data (výjimka v calendar_dates)", async () => {
    const { serviceDays, timesFor } = await import("@/lib/network/router");
    const files = {
      "stops.txt": strToU8("stop_id,stop_name,stop_lat,stop_lon\nA,Česká,49.1987,16.6051\nB,Hlavní nádraží,49.1907,16.6125\n"),
      "routes.txt": strToU8("route_id,route_short_name,route_type\nR1,1,0\n"),
      "trips.txt": strToU8("route_id,service_id,trip_id,trip_headsign\nR1,S,T1,Hlavní nádraží\n"),
      "calendar.txt": strToU8("service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS,1,1,1,1,1,0,0,20260101,20271231\n"),
      "calendar_dates.txt": strToU8("service_id,date,exception_type\nS,20261203,2\n"),
      "stop_times.txt": strToU8("trip_id,arrival_time,departure_time,stop_id,stop_sequence\nT1,08:00:00,08:00:00,A,1\nT1,08:04:00,08:04:00,B,2\n"),
    };
    const net = buildNetworkFromGtfs(zipSync(files), { origin: "test", today: new Date(Date.UTC(2026, 11, 1, 12)) });
    expect(net.datedStart).toBe("2026-12-01");
    const ix = indexNetwork(net);
    const p = net.patterns[0];
    const day = (d: number) => serviceDays(ix, Date.UTC(2026, 11, d, 10))[1];
    expect(timesFor(p, day(2))).toEqual([480]); // středa jede
    expect(timesFor(p, day(3))).toEqual([]); // čtvrtek 3. 12. výjimkou nejede
    expect(timesFor(p, day(5))).toEqual([]); // sobota
  });

  it("sousední zastávky jsou propojené pěším přestupem", () => {
    const uzka = idx.byId.get("uzka")!;
    const zvonarka = idx.byId.get("zvonarka")!;
    expect(idx.neighbors[uzka].some((l) => l.to === zvonarka)).toBe(true);
  });

  it("dva přestupy: Obřany → Letiště", () => {
    const res = findConnections(idx, "obrany", { lat: 49.15202, lon: 16.68802 }, { ...DEFAULT_ROUTE_OPTIONS, nowMs: wedMorning, horizonMin: 180 });
    expect(res.length).toBeGreaterThan(0);
    expect(Math.max(...res.map((c) => c.transfers))).toBe(2);
    const one = findConnections(idx, "obrany", { lat: 49.15202, lon: 16.68802 }, { ...DEFAULT_ROUTE_OPTIONS, nowMs: wedMorning, horizonMin: 180, maxTransfers: 1 });
    expect(one.every((c) => c.transfers <= 1)).toBe(true);
    for (const c of res) for (let i = 1; i < c.legs.length; i++) expect(c.legs[i].departure).toBeGreaterThan(c.legs[i - 1].arrival);
  });

  it("úseky obsahují mezilehlé zastávky pro detail a mapu", () => {
    const res = findConnections(idx, "ceska", { lat: 49.23156, lon: 16.5769 }, { ...DEFAULT_ROUTE_OPTIONS, nowMs: wedMorning });
    const leg = res[0].legs[0];
    expect(leg.path!.length).toBe(leg.stopsCount + 1);
    expect(leg.path![0].name).toBe(leg.fromStopName);
    expect(leg.path![leg.path!.length - 1].time).toBe(leg.arrival);
  });
});

describe("přesné hledání (RAPTOR)", () => {
  // malá síť: zastávky ~2 km od sebe, ať se nepropojí pěšky
  const st = (id: string, i: number) => ({ id, name: id, lat: 49.1 + i * 0.02, lon: 16.5, modes: ["tram" as const], lines: [] });
  const stops = ["A", "B", "C", "D", "T", "X"].map(st);
  const pat = (id: string, line: string, seq: number[], offsets: number[], times: number[]) => ({
    id,
    line,
    mode: "tram" as const,
    night: false,
    headsign: stops[seq[seq.length - 1]].name,
    stops: seq,
    offsets,
    platforms: seq.map(() => -1),
    times: { wd: times, sat: times, sun: times },
  });
  const data = {
    source: "fallback" as const,
    generatedAt: "2026-12-01T00:00:00Z",
    origin: "test",
    stops,
    platforms: [],
    patterns: [
      pat("1", "1", [0, 1], [0, 5], [480]),
      pat("2", "2", [1, 2], [0, 5], [487]),
      pat("3", "3", [2, 3], [0, 5], [494]),
      pat("4", "4", [3, 4], [0, 5], [501]),
      // pomalý přímý spoj
      pat("9", "9", [0, 5, 4], [0, 40, 80], [481]),
    ],
  };
  const net = indexNetwork(data as never);
  // středa 2. 12. 2026, časy jízdního řádu jsou v minutách od pražské půlnoci
  const base = pragueMidnight(wedMorning);

  it("najde cestu se třemi přestupy, když je výrazně rychlejší", () => {
    const res = findConnections(net, "A", stops[4], { ...DEFAULT_ROUTE_OPTIONS, nowMs: base + 470 * 60_000, targetRadiusM: 100, transferMin: 1, transferPenaltyMin: 3 });
    const fastest = res.reduce((a, b) => (a.arrival <= b.arrival ? a : b));
    expect(fastest.legs.map((l) => l.line)).toEqual(["1", "2", "3", "4"]);
    expect(fastest.arrival).toBe(base + 506 * 60_000);
    expect(res.every((c) => c.departure >= base + 470 * 60_000)).toBe(true);
  });

  it("bez přestupů najde jen přímý spoj", () => {
    const res = findConnections(net, "A", stops[4], { ...DEFAULT_ROUTE_OPTIONS, nowMs: base + 470 * 60_000, targetRadiusM: 100, maxTransfers: 1, maxSpreadMin: 500 });
    expect(res.every((c) => c.transfers <= 1)).toBe(true);
    expect(res.some((c) => c.legs[0].line === "9")).toBe(true);
  });
});

describe("start z více zastávek", () => {
  const st = (id: string, i: number) => ({ id, name: id, lat: 49.1 + i * 0.02, lon: 16.5, modes: ["tram" as const], lines: [] });
  const stops = ["A", "B", "T"].map(st);
  const pat = (id: string, seq: number[], offsets: number[], times: number[]) => ({
    id, line: id, mode: "tram" as const, night: false, headsign: "T", stops: seq, offsets, platforms: seq.map(() => -1), times: { wd: times, sat: times, sun: times },
  });
  // z A pomalá linka, z vedlejší B rychlá
  const net = indexNetwork({ source: "fallback", generatedAt: "", origin: "t", stops, platforms: [], patterns: [pat("1", [0, 2], [0, 40], [480]), pat("2", [1, 2], [0, 10], [485])] } as never);
  const base = pragueMidnight(wedMorning);
  const opts = { ...DEFAULT_ROUTE_OPTIONS, nowMs: base + 470 * 60_000, targetRadiusM: 100 };

  it("vybere rychlejší spoj z vedlejší zastávky a označí chůzi na ni", () => {
    const res = findConnections(net, "A", stops[2], { ...opts, extraOrigins: [{ id: "B", fromMs: opts.nowMs + 4 * 60_000, walkMin: 4, shiftMin: 4 }] });
    expect(res[0].legs[0].fromStopId).toBe("B");
    expect(res[0].originWalkMin).toBe(4);
    // pomalý spoj z A (vyrazit v 8:00, v cíli 8:40) je horší než B (vyrazit v 8:01, v cíli 8:15)
    expect(res.some((c) => c.legs[0].fromStopId === "A")).toBe(false);
  });

  it("na vedlejší zastávku nestihneš dojít → jen hlavní", () => {
    const res = findConnections(net, "A", stops[2], { ...opts, extraOrigins: [{ id: "B", fromMs: base + 486 * 60_000, walkMin: 16, shiftMin: 16 }] });
    expect(res.every((c) => c.legs[0].fromStopId === "A")).toBe(true);
  });
});

describe("uložené zastávky místa (Domov se dvěma zastávkami)", () => {
  // A u domu, B 1,1 km daleko (mimo běžné okolí 600 m), z B jede rychlá linka
  const stops = [
    { id: "A", name: "A", lat: 49.1, lon: 16.5, modes: ["tram" as const], lines: [] },
    { id: "B", name: "B", lat: 49.11, lon: 16.5, modes: ["bus" as const], lines: [] },
    { id: "T", name: "T", lat: 49.2, lon: 16.5, modes: ["tram" as const], lines: [] },
  ];
  const pat = (id: string, seq: number[], offsets: number[], times: number[]) => ({
    id, line: id, mode: "tram" as const, night: false, headsign: "T", stops: seq, offsets, platforms: seq.map(() => -1), times: { wd: times, sat: times, sun: times },
  });
  const net = indexNetwork({ source: "fallback", generatedAt: "", origin: "t", stops, platforms: [], patterns: [pat("1", [0, 2], [0, 60], [490]), pat("2", [1, 2], [0, 10], [505])] } as never);
  const at = pragueMidnight(wedMorning) + 480 * 60_000;
  const q = (extra: Record<string, string>) => connectionsQuery.parse({ from: "A", toLat: "49.2", toLon: "16.5", at: String(at), fromLat: "49.1", fromLon: "16.5", ...extra });

  it("bez uložených zastávek hledá jen z okolí", () => {
    const r = runConnections(net, q({}), at)!;
    expect(r.connections.every((c) => c.legs[0].fromStopId === "A")).toBe(true);
  });
  it("s uloženými zastávkami hledá z obou najednou a vybere lepší", () => {
    const r = runConnections(net, q({ fromStops: "A,B" }), at)!;
    expect(r.connections[0].legs[0].fromStopId).toBe("B");
    expect(r.connections[0].originWalkMin).toBeGreaterThan(10);
  });
});
