/**
 * Jsem uvnitř budovy? Obrysy domů z dlaždic vlastní mapy (OpenStreetMap, z15). Venku stojíš na
 * chodníku nebo na zastávce – uvnitř domu na zastávce být nemůžeš, takže poloha „v domě“ těsně
 * u zastávky je nejspíš jen nepřesná GPS (odrazy od fasád) a ve skutečnosti čekáš na zastávce.
 */
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { gunzipSync } from "fflate";
import type { LatLon } from "./types";

const Z = 15;

interface Shape {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  rings: { x: number; y: number }[][];
}

const tiles = new Map<string, Promise<{ extent: number; shapes: Shape[] } | null>>();

function tileXY(p: LatLon) {
  const n = 2 ** Z;
  const fx = ((p.lon + 180) / 360) * n;
  const r = (p.lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { tx: Math.floor(fx), ty: Math.floor(fy), fx, fy };
}

async function loadTile(tx: number, ty: number) {
  const key = `${tx}/${ty}`;
  let t = tiles.get(key);
  if (!t) {
    t = (async () => {
      try {
        const res = await fetch(`/api/tiles/${Z}/${tx}/${ty}`);
        if (!res.ok || res.status === 204) return null;
        let buf = new Uint8Array(await res.arrayBuffer());
        if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
        const layer = new VectorTile(new Pbf(buf)).layers.buildings;
        if (!layer) return { extent: 4096, shapes: [] };
        const shapes: Shape[] = [];
        for (let i = 0; i < layer.length; i++) {
          const f = layer.feature(i);
          if (f.type !== 3) continue;
          const rings = f.loadGeometry();
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const r of rings) for (const q of r) {
            if (q.x < minX) minX = q.x;
            if (q.y < minY) minY = q.y;
            if (q.x > maxX) maxX = q.x;
            if (q.y > maxY) maxY = q.y;
          }
          shapes.push({ minX, minY, maxX, maxY, rings });
        }
        return { extent: layer.extent, shapes };
      } catch {
        tiles.delete(key);
        return null;
      }
    })();
    tiles.set(key, t);
    // paměť: stačí pár dlaždic kolem
    if (tiles.size > 12) tiles.delete(tiles.keys().next().value!);
  }
  return t;
}

/** Bod v mnohoúhelníku (sudý/lichý počet průsečíků přes všechny prstence – díry se odečtou). */
function inside(x: number, y: number, rings: { x: number; y: number }[][]): boolean {
  let c = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
  }
  return c;
}

/** true = uvnitř domu, false = venku, null = nevím (dlaždice se nenačetla). */
export async function insideBuilding(p: LatLon): Promise<boolean | null> {
  const { tx, ty, fx, fy } = tileXY(p);
  const tile = await loadTile(tx, ty);
  if (!tile) return null;
  const x = (fx - tx) * tile.extent;
  const y = (fy - ty) * tile.extent;
  return tile.shapes.some((s) => x >= s.minX && x <= s.maxX && y >= s.minY && y <= s.maxY && inside(x, y, s.rings));
}
