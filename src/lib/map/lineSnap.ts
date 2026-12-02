"use client";

/**
 * Přichycení vozu na nakreslenou trasu jeho linky (public/map/linky.json), dokud nemá vlastní
 * trasu z /api/tracks (stahuje se, konečná, objízdný úsek). Hrubá GPS poloha bývá o pár metrů
 * vedle koleje a hlášený směr o několik stupňů mimo – na mapě pak vůz stál vedle trati.
 */
const M = 111_320;
const CELL = 0.002; // ~150–220 m

interface Seg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  lines: Set<string>;
}

let index: Map<string, Seg[]> | null = null;
let loading: Promise<void> | null = null;
const KX = M * Math.cos((49.2 * Math.PI) / 180);

export function loadLineSnap(): Promise<void> {
  loading ??= fetch("/map/linky.json")
    .then((r) => (r.ok ? (r.json() as Promise<GeoJSON.FeatureCollection<GeoJSON.LineString, { l: string }>>) : null))
    .then((fc) => {
      if (!fc) return;
      const idx = new Map<string, Seg[]>();
      for (const f of fc.features) {
        const lines = new Set(String(f.properties?.l ?? "").split(" · ").map((x) => x.trim().toUpperCase()));
        const c = f.geometry?.coordinates ?? [];
        for (let i = 1; i < c.length; i++) {
          const seg: Seg = { ax: c[i - 1][0], ay: c[i - 1][1], bx: c[i][0], by: c[i][1], lines };
          // úsek do všech buněk, kterými prochází (krátké úseky – stačí konce a střed)
          const cells = new Set<string>();
          for (const t of [0, 0.25, 0.5, 0.75, 1]) cells.add(cellOf(seg.ay + (seg.by - seg.ay) * t, seg.ax + (seg.bx - seg.ax) * t));
          for (const k of cells) (idx.get(k) ?? idx.set(k, []).get(k)!).push(seg);
        }
      }
      index = idx;
    })
    .catch(() => {});
  return loading;
}

const cellOf = (lat: number, lon: number) => `${Math.floor(lat / CELL)},${Math.floor(lon / CELL)}`;

/** nejbližší bod trasy linky do maxM metrů; směr podél trasy natočený podle hlášeného směru */
export function snapToLine(line: string, lat: number, lon: number, bearing: number, maxM = 30): { lat: number; lon: number; bearing: number } | null {
  if (!index) return null;
  const L = line.toUpperCase();
  const la = Math.floor(lat / CELL), lo = Math.floor(lon / CELL);
  let best: { d: number; lat: number; lon: number; br: number } | null = null;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const s of index.get(`${la + i},${lo + j}`) ?? []) {
        if (!s.lines.has(L)) continue;
        const ax = (s.ax - lon) * KX, ay = (s.ay - lat) * M, bx = (s.bx - lon) * KX, by = (s.by - lat) * M;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        if (!l2) continue;
        const u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
        const px = ax + u * dx, py = ay + u * dy, d = Math.hypot(px, py);
        if (d <= maxM && (!best || d < best.d)) best = { d, lat: lat + py / M, lon: lon + px / KX, br: (Math.atan2(dx, dy) * 180) / Math.PI };
      }
  if (!best) return null;
  // trasa je kreslená jedním směrem – otoč podle toho, kam vůz jede
  let br = best.br;
  const diff = ((br - bearing + 540) % 360) - 180;
  if (Math.abs(diff) > 90) br = (br + 180) % 360;
  return { lat: best.lat, lon: best.lon, bearing: br };
}
