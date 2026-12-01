import { cached, cacheHeaders, fetchWithTimeout } from "@/lib/server/cache";
import { json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Přístřešky (budky) na zastávkách v Brně z OpenStreetMap (Overpass API):
 *   • nástupiště public_transport=platform s tagem shelter=yes/no,
 *   • samostatné přístřešky amenity=shelter + shelter_type=public_transport.
 * Kompaktní odpověď: [lat, lon, stav] kde stav 1 = budka je, 0 = budka není.
 */
export interface SheltersResponse {
  ok: boolean;
  /** [lat, lon, 1|0] */
  points: [number, number, 0 | 1][];
}

const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const BBOX = "49.08,16.42,49.32,16.80";
const QUERY = `[out:json][timeout:50];(nwr["public_transport"="platform"]["shelter"](${BBOX});nwr["highway"="bus_stop"]["shelter"](${BBOX});nwr["amenity"="shelter"]["shelter_type"="public_transport"](${BBOX}););out center tags;`;

interface El {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

async function load(): Promise<SheltersResponse> {
  let lastErr: unknown = null;
  for (const url of OVERPASS) {
    try {
      const res = await fetchWithTimeout(url, 55_000, { method: "POST", body: new URLSearchParams({ data: QUERY }), headers: { "User-Agent": "BrnoGo/1.0 (MHD PWA)" } });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const body = (await res.json()) as { elements?: El[] };
      const points: SheltersResponse["points"] = [];
      for (const e of body.elements ?? []) {
        const lat = e.lat ?? e.center?.lat;
        const lon = e.lon ?? e.center?.lon;
        if (lat === undefined || lon === undefined) continue;
        const t = e.tags ?? {};
        const has = t.amenity === "shelter" || t.shelter === "yes" ? 1 : t.shelter === "no" ? 0 : null;
        if (has === null) continue;
        points.push([Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6, has]);
      }
      return { ok: true, points };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export async function GET() {
  try {
    const body = await cached("shelters", 7 * 24 * 3600_000, load, 30 * 24 * 3600_000);
    return json(body, cacheHeaders(86400, 7 * 86400));
  } catch {
    const body: SheltersResponse = { ok: false, points: [] };
    return json(body, cacheHeaders(600, 3600));
  }
}
