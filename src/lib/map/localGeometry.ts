/**
 * Trasa po chodnících (a kolejích/silnicích) spočítaná přímo v telefonu – když server
 * neodpoví (bez signálu). Stejný výpočet jako na serveru, jen dlaždice z15 bere z mezipaměti
 * service workeru (/api/tiles). Načítá se líně, až je potřeba.
 */
import { gunzipSync } from "fflate";
import type { LatLon } from "../types";
import { configureNetRouter, routeChain, type Profile } from "./netRouter";

let ready = false;
function setup() {
  if (ready) return;
  ready = true;
  configureNetRouter({
    tileBytes: async (x, y) => {
      const res = await fetch(`/api/tiles/15/${x}/${y}`);
      if (res.status === 204) return null;
      // chybějící dlaždice (offline, není v mezipaměti) – výjimka, ať se neuloží jako prázdná
      if (!res.ok) throw new Error(`tile ${res.status}`);
      let buf = new Uint8Array(await res.arrayBuffer());
      if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
      return buf;
    },
  });
}

export async function localRoute(profile: Profile, pts: LatLon[]): Promise<LatLon[] | null> {
  setup();
  try {
    const { path, matched } = await routeChain(profile, pts);
    return matched > 0 ? path : null;
  } catch {
    return null;
  }
}

const M = 111_320;
const warmed = new Set<string>();
/**
 * Dokud je signál: uložit dlaždice z15 kolem pěší trasy (s rezervou ~250 m), ať jde trasa
 * přepočítat i offline, když se cestou posuneš nebo signál vypadne.
 */
export async function warmTiles(pts: LatLon[]) {
  if (!pts.length || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
  const lat0 = pts[0].lat;
  const kx = M * Math.cos((lat0 * Math.PI) / 180);
  const pad = 250;
  const n = Math.max(...pts.map((p) => p.lat)) + pad / M, s = Math.min(...pts.map((p) => p.lat)) - pad / M;
  const w = Math.min(...pts.map((p) => p.lon)) - pad / kx, e = Math.max(...pts.map((p) => p.lon)) + pad / kx;
  const z = 2 ** 15;
  const tx = (lon: number) => Math.floor(((lon + 180) / 360) * z);
  const ty = (lat: number) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * z);
  };
  const [x0, x1, y0, y1] = [tx(w), tx(e), ty(n), ty(s)];
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 36) return;
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) {
      const k = `${x}/${y}`;
      if (warmed.has(k)) continue;
      warmed.add(k);
      await fetch(`/api/tiles/15/${k}`).catch(() => warmed.delete(k));
    }
}
