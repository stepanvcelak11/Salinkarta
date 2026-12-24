/**
 * Trasy po síti z dlaždic (netRouter) – stejný kód běží na serveru i v telefonu offline.
 * Dlaždice se tu skládá ručně (Mapbox Vector Tile, vrstva „roads“).
 */
import { describe, expect, it } from "vitest";
import Pbf from "pbf";
import { configureNetRouter, routeChain, routePair } from "@/lib/map/netRouter";

const Z = 15, TX = 17895, TY = 11225, EXT = 4096;
const lon = (px: number) => ((TX + px / EXT) / 2 ** Z) * 360 - 180;
const lat = (py: number) => {
  const n = Math.PI - (2 * Math.PI * (TY + py / EXT)) / 2 ** Z;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};
const pt = (x: number, y: number) => ({ lat: lat(y), lon: lon(x) });

type Line = { kind: string; detail: string; pts: [number, number][] };
const zz = (n: number) => (n << 1) ^ (n >> 31);

/** minimální kodér MVT: jedna vrstva čar s vlastnostmi kind / kind_detail */
function encodeTile(lines: Line[]): Uint8Array {
  const keys = ["kind", "kind_detail"];
  const values: string[] = [];
  const vi = (v: string) => (values.includes(v) ? values.indexOf(v) : values.push(v) - 1);
  const feats = lines.map((l) => ({ tags: [0, vi(l.kind), 1, vi(l.detail)], pts: l.pts }));
  const pbf = new Pbf();
  pbf.writeMessage(3, (_: unknown, p: Pbf) => {
    p.writeVarintField(15, 2);
    p.writeStringField(1, "roads");
    for (const f of feats)
      p.writeMessage(2, (_f: unknown, q: Pbf) => {
        q.writePackedVarint(2, f.tags);
        q.writeVarintField(3, 2); // LINESTRING
        const geom: number[] = [9];
        let cx = 0, cy = 0;
        f.pts.forEach(([x, y], i) => {
          if (i === 1) geom.push(2 | ((f.pts.length - 1) << 3));
          geom.push(zz(x - cx), zz(y - cy));
          cx = x;
          cy = y;
        });
        q.writePackedVarint(4, geom);
      }, null);
    for (const k of keys) p.writeStringField(3, k);
    for (const v of values) p.writeMessage(4, (_v: unknown, q: Pbf) => q.writeStringField(1, v), null);
    p.writeVarintField(5, EXT);
  }, null);
  return pbf.finish();
}

// „U“ z chodníků kolem bloku; spodní strana je dálnice (pěšky zakázaná)
const tile = encodeTile([
  { kind: "path", detail: "footway", pts: [[500, 3000], [500, 1000]] },
  { kind: "minor_road", detail: "residential", pts: [[500, 1000], [3500, 1000]] },
  { kind: "path", detail: "sidewalk", pts: [[3500, 1000], [3500, 3000]] },
  { kind: "highway", detail: "motorway", pts: [[500, 3000], [3500, 3000]] },
]);

describe("trasy po chodnících z dlaždic (offline v telefonu)", () => {
  // sousední dlaždice chybí (offline, nejsou v mezipaměti) – výpočet nesmí spadnout
  configureNetRouter({ tileBytes: async (x, y) => { if (x === TX && y === TY) return tile; throw new Error("offline"); } });

  it("obejde blok po chodnících, po dálnici nejde", async () => {
    const a = pt(500, 3000), b = pt(3500, 3000);
    const path = await routePair("walk", a, b);
    expect(path).not.toBeNull();
    // cesta vede přes horní ulici (y = 1000), ne rovně po dálnici
    const north = Math.max(...path!.map((p) => p.lat));
    expect(north).toBeGreaterThan(lat(1100));
    expect(path![0]).toEqual(a);
    expect(path![path!.length - 1]).toEqual(b);
  });

  it("řetěz bodů: úsek bez sítě zůstane rovně, ostatní po síti", async () => {
    const far = { lat: lat(3000) - 0.05, lon: lon(3500) }; // ~5 km jižně, mimo dlaždici
    const { path, matched } = await routeChain("walk", [pt(500, 3000), pt(3500, 3000), far]);
    expect(matched).toBe(1);
    expect(path[path.length - 1]).toEqual(far);
  });
});
