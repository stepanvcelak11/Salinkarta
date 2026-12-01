import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { buildFallbackNetwork } from "@/lib/network/fallback";
import { buildNetworkFromGtfs } from "@/lib/network/gtfs";
import { findLastDayConnection, findNightOptions } from "@/lib/network/night";
import { DEFAULT_ROUTE_OPTIONS, findConnections, indexNetwork } from "@/lib/network/router";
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
    const res = findConnections(idx, "ceska", { lat: 49.23016, lon: 16.57622 }, { ...DEFAULT_ROUTE_OPTIONS, nowMs: wedMorning });
    expect(res.length).toBeGreaterThan(0);
    expect(res.length).toBeLessThanOrEqual(4);
    expect(res[0].legs[0].fromStopId).toBe("ceska");
    expect(res.some((c) => c.transfers === 0)).toBe(true);
    for (const c of res) expect(c.departure).toBeGreaterThanOrEqual(wedMorning);
  });

  it("spoj s přestupem Mendlovo náměstí → Královo Pole, nádraží", () => {
    const res = findConnections(idx, "mendlovo-namesti", { lat: 49.23395, lon: 16.59312 }, { ...DEFAULT_ROUTE_OPTIONS, nowMs: wedMorning });
    expect(res.length).toBeGreaterThan(0);
    const c = res[0];
    expect(c.legs[c.legs.length - 1].arrival).toBeGreaterThan(c.legs[0].departure);
    if (c.transfers === 1) expect(c.legs[1].departure).toBeGreaterThanOrEqual(c.legs[0].arrival + 2 * 60_000);
  });

  it("noční rozjezd domů", () => {
    const night = Date.UTC(2026, 11, 2, 22, 40); // 23:40 Praha
    const opts = findNightOptions(idx, { position: { lat: 49.19072, lon: 16.61255 }, originStopId: "hlavni-nadrazi", home: { lat: 49.23395, lon: 16.59312 }, nowMs: night, walkSpeedKmh: 4.8, detour: 1.25 });
    expect(opts.length).toBeGreaterThan(0);
    expect(opts[0].nightLeg.line).toMatch(/^N/);
    expect(opts[0].leaveBy).toBeGreaterThanOrEqual(night - 30_000);
  });

  it("noční spoj z daleka přes uzel", () => {
    const night = Date.UTC(2026, 11, 2, 21, 30); // 22:30
    const opts = findNightOptions(idx, { position: { lat: 49.21068, lon: 16.68356 }, originStopId: "lisen-mifkova", home: { lat: 49.23016, lon: 16.57622 }, nowMs: night, walkSpeedKmh: 4.8, detour: 1.25 });
    expect(opts.length).toBeGreaterThan(0);
    expect(opts[0].access.kind).toBe("transit");
  });

  it("poslední denní spoj", () => {
    const evening = Date.UTC(2026, 11, 2, 19, 0);
    const c = findLastDayConnection(idx, "ceska", { lat: 49.23016, lon: 16.57622 }, evening, 4.8, 1.25);
    expect(c).not.toBeNull();
    expect(c!.legs.every((l) => !l.night)).toBe(true);
    expect(c!.departure).toBeGreaterThan(pragueMidnight(evening) + 22 * 3600_000);
  });
});

describe("GTFS parser", () => {
  it("zpracuje minimální feed", () => {
    const files = {
      "stops.txt": strToU8(
        'stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\nA1,"Brno, Česká",49.1987,16.6051,0,\nA2,"Brno, Česká",49.1985,16.6053,0,\nB1,Hlavní nádraží,49.1907,16.6125,0,\nC1,Mendlovo náměstí,49.1915,16.5935,0,\nX1,Praha,50.08,14.43,0,\n',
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
    const p1 = net.patterns.find((p) => p.line === "1")!;
    expect(p1.times.wd).toEqual([480, 490]);
    expect(p1.times.sat).toEqual([]);
    expect(net.patterns.find((p) => p.line === "25")!.mode).toBe("trolleybus");
    expect(net.patterns.some((p) => p.line === "101")).toBe(false);
    const n89 = net.patterns.find((p) => p.line === "N89")!;
    expect(n89.night).toBe(true);
    expect(n89.times.wd).toEqual([1470]);
    const mendlak = net.stops.find((s) => s.id === "mendlovo-namesti")!;
    expect(mendlak.modes).toEqual(["trolleybus"]); // noční linky prioritu neovlivňují
  });
});
