import { describe, expect, it } from "vitest";
import { GpsAverager, stopChances } from "@/lib/gpsAverage";

// deterministický „šum“ GPS (Box–Muller s pevným semínkem)
function rng(seed: number) {
  let s = seed;
  const u = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}
const TRUE = { lat: 49.1975, lon: 16.6079 };
const kx = Math.cos((TRUE.lat * Math.PI) / 180) * 111320;

describe("průměrování GPS", () => {
  it("zpřesní polohu a sníží střední chybu", () => {
    const g = rng(7);
    const avg = new GpsAverager();
    let r = avg.add({ lat: TRUE.lat + (8 * g()) / 111320, lon: TRUE.lon + (8 * g()) / kx, accuracy: 20, t: 0 });
    const first = r.sigmaM;
    for (let i = 1; i <= 60; i++) r = avg.add({ lat: TRUE.lat + (8 * g()) / 111320, lon: TRUE.lon + (8 * g()) / kx, accuracy: 20, t: i * 2000 });
    const errM = Math.hypot((r.lat - TRUE.lat) * 111320, (r.lon - TRUE.lon) * kx);
    expect(r.averaging).toBe(true);
    expect(r.sigmaM).toBeLessThan(first / 2.5);
    expect(errM).toBeLessThan(4);
  });

  it("vyřadí odlehlé měření", () => {
    const avg = new GpsAverager();
    for (let i = 0; i < 8; i++) avg.add({ ...TRUE, accuracy: 10, t: i * 3000 });
    const r = avg.add({ lat: TRUE.lat + 40 / 111320, lon: TRUE.lon, accuracy: 60, t: 30000 });
    expect(Math.abs(r.lat - TRUE.lat) * 111320).toBeLessThan(1);
  });

  it("po přesunu začne znovu", () => {
    const avg = new GpsAverager();
    for (let i = 0; i < 10; i++) avg.add({ ...TRUE, accuracy: 8, t: i * 2000 });
    const r = avg.add({ lat: TRUE.lat + 200 / 111320, lon: TRUE.lon, accuracy: 8, t: 22000 });
    expect(r.n).toBe(1);
    expect(r.averaging).toBe(false);
  });
});

describe("u které zastávky stojím", () => {
  const a = { lat: TRUE.lat, lon: TRUE.lon };
  const b = { lat: TRUE.lat + 60 / 111320, lon: TRUE.lon };
  it("přesná poloha jasně vybere bližší zastávku", () => {
    const r = stopChances([{ item: "A", points: [a] }, { item: "B", points: [b] }], { lat: TRUE.lat + 5 / 111320, lon: TRUE.lon }, 3);
    expect(r[0].item).toBe("A");
    expect(r[0].p).toBeGreaterThan(0.8);
  });
  it("nepřesná poloha mezi zastávkami nic netvrdí", () => {
    const r = stopChances([{ item: "A", points: [a] }, { item: "B", points: [b] }], { lat: TRUE.lat + 30 / 111320, lon: TRUE.lon }, 25);
    expect(r[0].p).toBeLessThan(0.6);
  });
});
