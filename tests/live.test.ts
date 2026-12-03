import { describe, expect, it } from "vitest";
import { byDirection, directionDelays, withDelays, type Dep } from "../src/lib/liveDepartures";
import type { StreamVehicle } from "../src/lib/liveVehicles";

const T0 = Date.UTC(2026, 11, 2, 7, 0);
const min = 60_000;
const veh = (id: number, line: string, finalU: number | null, delayMin: number, extra: Partial<StreamVehicle> = {}): StreamVehicle => ({
  id, line, mode: "tram", lat: 49.2, lon: 16.6, bearing: 0, delayMin, lastU: null, finalU, lowFloor: true, inactive: false, updated: T0, ...extra,
});
const dep = (id: string, line: string, headsign: string, inMin: number): Dep => ({ id, line, mode: "tram", night: false, headsign, departure: T0 + inMin * min, platform: null });
const uName = new Map([[1, "Bystrc, Ečerova"], [2, "Stará osada"]]);

describe("Živé odjezdy", () => {
  it("zpoždění podle linky a směru, vozy podle jízdního řádu se nepočítají", () => {
    const d = directionDelays([veh(1, "1", 1, 3), veh(2, "1", 1, 5), veh(3, "1", 1, 4), veh(4, "1", 2, 0), veh(5, "1", 1, 20, { scheduled: true })], uName);
    const live = withDelays([dep("a", "1", "Bystrc, Ečerova", 4), dep("b", "1", "Stará osada", 5)], d, T0);
    expect(live.find((x) => x.id === "a")!.delayMin).toBe(4);
    expect(live.find((x) => x.id === "b")!.delayMin).toBe(0);
  });

  it("vzdálený odjezd zpoždění nedostane, ujetý zmizí, zpožděný zůstane", () => {
    const d = directionDelays([veh(1, "4", null, 3)], uName);
    const live = withDelays([dep("far", "4", "X", 60), dep("gone", "9", "Y", -2), dep("late", "4", "X", -1)], d, T0);
    expect(live.map((x) => x.id)).toEqual(["late", "far"]);
    expect(live[0].delayMin).toBe(3);
    expect(live[1].delayMin).toBeNull();
  });

  it("seskupení podle směru s nejbližším odjezdem nahoře", () => {
    const live = withDelays([dep("1", "1", "A", 5), dep("2", "4", "B", 2), dep("3", "1", "A", 12), dep("4", "1", "A", 20)], null, T0);
    const g = byDirection(live);
    expect(g.map((x) => x.line)).toEqual(["4", "1"]);
    expect(g[1].next.map((x) => x.id)).toEqual(["1", "3"]);
  });
});
