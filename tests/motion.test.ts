import { describe, expect, it } from "vitest";
import { movingFrom } from "@/lib/motion";
import { catchVerdict } from "@/lib/catch";

const t0 = 1_800_000_000_000;
const walk = (n: number, stepM: number, dtS: number) => Array.from({ length: n }, (_, i) => ({ lat: 49.2 + (i * stepM) / 111_320, lon: 16.6, t: t0 + i * dtS * 1000 }));

describe("jsem na cestě?", () => {
  it("chůze ~5 km/h se pozná", () => {
    const f = walk(7, 14, 10); // 14 m za 10 s
    expect(movingFrom(f, f[f.length - 1].t)).toBe(true);
  });
  it("kolísání GPS na místě není pohyb", () => {
    const f = [0, 12, -8, 10, -12, 6].map((d, i) => ({ lat: 49.2 + d / 111_320, lon: 16.6, t: t0 + i * 15_000 }));
    expect(movingFrom(f, f[f.length - 1].t)).toBe(false);
  });
  it("stará poloha = nevím → ne", () => {
    const f = walk(7, 14, 10);
    expect(movingFrom(f, f[f.length - 1].t + 60_000)).toBe(false);
  });
});

describe("štítek Stíhám to? při chůzi", () => {
  const now = t0;
  it("jdeš → „Stíháš · rezerva“ místo „Vyraz do“", () => {
    expect(catchVerdict(now + 10 * 60_000, null, 4, now).label).toBe("Vyraz do 6 min");
    expect(catchVerdict(now + 10 * 60_000, null, 4, now, true).label).toBe("Stíháš · rezerva 6 min");
    expect(catchVerdict(now + 5 * 60_000, null, 4, now, true).label).toBe("Přidej do kroku");
  });
  it("na zastávce „Je tu za“, i když se hýbeš", () => {
    expect(catchVerdict(now + 5 * 60_000, null, 0, now, true).label).toBe("Je tu za 5 min");
  });
});
