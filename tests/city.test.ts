import { describe, expect, it } from "vitest";
import { buildStreets, laneOffset, mhdShift, type LineIn, type PolyIn } from "../src/lib/map/streets";
import { carActivity, dayType, easter, isHoliday, marketsOn, peopleActivity } from "../src/lib/map/cityTime";

const line = (kind: string, detail: string, pts: [number, number][], extra: Partial<LineIn> = {}): LineIn => ({ kind, detail, oneway: false, bridge: false, tunnel: false, access: "", pts, ...extra });

describe("ulice pro 3D město", () => {
  it("rozdělí silnice na úseky mezi křižovatkami a napojí T-křižovatku bez společného bodu", () => {
    const st = buildStreets({
      lines: [line("major_road", "secondary", [[-100, 0], [0, 0], [100, 0]]), line("minor_road", "residential", [[0, 2], [0, 80]])],
      buildings: [],
      landuse: [],
      points: [],
      cx: 0,
      cy: 0,
    });
    expect(st.roads.length).toBe(3);
    const n = st.nodes.find((n) => Math.hypot(n.x, n.y) < 0.5)!;
    expect(n.deg).toBe(3);
  });

  it("auta jezdí vpravo; tramvajový pás v ose odsune pruhy", () => {
    const plain = buildStreets({ lines: [line("major_road", "tertiary", [[0, 0], [200, 0]])], buildings: [], landuse: [], points: [], cx: 0, cy: 0 });
    const r = plain.roads[0];
    // směr kreslení (na východ): pravý pruh je na jih (záporné y) → kladný posun doprava
    expect(laneOffset(r, 1, 0)).toBeGreaterThan(0);
    expect(laneOffset(r, -1, 0)).toBeLessThan(0);
    const tram = buildStreets({
      lines: [line("major_road", "tertiary", [[0, 0], [200, 0]]), line("rail", "tram", [[0, 1.5], [200, 1.5]]), line("rail", "tram", [[0, -1.5], [200, -1.5]])],
      buildings: [],
      landuse: [],
      points: [],
      cx: 0,
      cy: 0,
    });
    expect(tram.roads[0].inner).toBeGreaterThan(3);
    expect(laneOffset(tram.roads[0], 1, 0)).toBeGreaterThan(4);
  });

  it("v úzké ulici mezi domy se neparkuje", () => {
    const house = (y0: number, y1: number): PolyIn => ({ kind: "building", rings: [[[-50, y0], [250, y0], [250, y1], [-50, y1], [-50, y0]]] });
    const wide = buildStreets({ lines: [line("minor_road", "residential", [[0, 0], [200, 0]])], buildings: [house(9, 30), house(-30, -9)], landuse: [], points: [], cx: 0, cy: 0 });
    const narrow = buildStreets({ lines: [line("minor_road", "residential", [[0, 0], [200, 0]])], buildings: [house(4.5, 30), house(-30, -4.5)], landuse: [], points: [], cx: 0, cy: 0 });
    expect(wide.roads[0].parkR && wide.roads[0].parkL).toBe(true);
    expect(narrow.roads[0].parkR || narrow.roads[0].parkL).toBe(false);
    expect(narrow.roads[0].edgeR).toBeLessThan(4.5);
  });

  it("šalina na levé koleji se posune na pravou, autobus z osy do pravého pruhu", () => {
    const st = buildStreets({
      lines: [line("major_road", "tertiary", [[0, 0], [200, 0]]), line("rail", "tram", [[0, 1.5], [200, 1.5]]), line("rail", "tram", [[0, -1.5], [200, -1.5]])],
      buildings: [],
      landuse: [],
      points: [],
      cx: 0,
      cy: 0,
    });
    // jede na východ po severní (levé) koleji → posun doprava ~3 m
    expect(mhdShift(st, true, 100, 1.5, 1, 0)).toBeCloseTo(3, 0);
    // už je na jižní (pravé) koleji → beze změny
    expect(Math.abs(mhdShift(st, true, 100, -1.5, 1, 0))).toBeLessThan(0.2);
    const road = buildStreets({ lines: [line("major_road", "secondary", [[0, 0], [200, 0]])], buildings: [], landuse: [], points: [], cx: 0, cy: 0 });
    expect(mhdShift(road, false, 100, 0, 1, 0)).toBeGreaterThan(1);
    expect(mhdShift(road, false, 100, 0, -1, 0)).toBeGreaterThan(1);
  });
});

describe("kalendář města", () => {
  it("svátky a typ dne", () => {
    expect(easter(2026).getDate()).toBe(5); // 5. dubna 2026
    expect(isHoliday(new Date(2026, 3, 6))).toBe(true); // Velikonoční pondělí
    expect(isHoliday(new Date(2026, 9, 28))).toBe(true);
    expect(dayType(new Date(2026, 11, 5))).toBe("sat");
    expect(dayType(new Date(2026, 11, 25))).toBe("sun");
  });
  it("ve špičce víc aut než v noci, v adventu trhy", () => {
    expect(carActivity(new Date(2026, 11, 2, 7, 45))).toBeGreaterThan(carActivity(new Date(2026, 11, 2, 3, 0)) * 5);
    expect(peopleActivity(new Date(2026, 11, 5, 18, 0))).toBeGreaterThan(peopleActivity(new Date(2026, 11, 6, 7, 0)));
    expect(marketsOn(new Date(2026, 11, 3))).toBe(true);
    expect(marketsOn(new Date(2026, 6, 3))).toBe(false);
  });
});
