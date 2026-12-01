import "server-only";
import { fetchJson } from "./cache";

/** Normalizovaný prvek z GeoJSON i Esri JSON (ArcGIS REST). */
export interface GeoFeature {
  props: Record<string, unknown>;
  point: { lat: number; lon: number } | null;
  rings: [number, number][][];
}

type Json = Record<string, unknown>;

function isObj(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Pokud jde o ArcGIS „…/FeatureServer/0“ bez /query, doplní dotaz na GeoJSON v WGS84. */
export function arcgisQueryUrl(url: string): string {
  if (/\/(FeatureServer|MapServer)\/?$/i.test(url)) url = `${url.replace(/\/$/, "")}/0`;
  if (/\/(FeatureServer|MapServer)\/\d+\/?$/i.test(url)) {
    return `${url.replace(/\/$/, "")}/query?where=1%3D1&outFields=*&outSR=4326&f=geojson`;
  }
  return url;
}

/** Ruční přepočet Web Mercator (EPSG:3857) → WGS84 pro Esri JSON bez outSR. */
function mercatorToWgs(x: number, y: number): [number, number] {
  const lon = (x / 6378137) * (180 / Math.PI);
  const lat = (Math.atan(Math.exp(y / 6378137)) * 2 - Math.PI / 2) * (180 / Math.PI);
  return [lon, lat];
}

function normPair(pair: unknown): [number, number] | null {
  if (!Array.isArray(pair) || pair.length < 2) return null;
  const x = Number(pair[0]);
  const y = Number(pair[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (Math.abs(x) > 180 || Math.abs(y) > 90) return mercatorToWgs(x, y);
  return [x, y];
}

function normRing(ring: unknown): [number, number][] {
  if (!Array.isArray(ring)) return [];
  return ring.map(normPair).filter((p): p is [number, number] => p !== null);
}

function pickRaw(props: Record<string, unknown>, keys: string[]): unknown {
  const k = Object.keys(props).find((key) => keys.includes(key.toLowerCase()));
  return k === undefined || props[k] === null || props[k] === "" ? NaN : props[k];
}

export function normalizeFeatures(json: unknown): GeoFeature[] {
  if (!isObj(json)) return [];
  const features = Array.isArray(json.features) ? json.features : [];
  const out: GeoFeature[] = [];
  for (const f of features) {
    if (!isObj(f)) continue;
    const props = (isObj(f.properties) ? f.properties : isObj(f.attributes) ? f.attributes : {}) as Json;
    const g = f.geometry;
    let point: GeoFeature["point"] = null;
    let rings: [number, number][][] = [];
    if (isObj(g)) {
      if (g.type === "Point") {
        const p = normPair(g.coordinates);
        if (p) point = { lon: p[0], lat: p[1] };
      } else if (g.type === "MultiPoint" && Array.isArray(g.coordinates)) {
        const p = normPair(g.coordinates[0]);
        if (p) point = { lon: p[0], lat: p[1] };
      } else if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
        rings = g.coordinates.map(normRing);
      } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
        rings = (g.coordinates as unknown[]).flatMap((poly) => (Array.isArray(poly) ? poly.map(normRing) : []));
      } else if (typeof g.x === "number" && typeof g.y === "number") {
        const p = normPair([g.x, g.y]);
        if (p) point = { lon: p[0], lat: p[1] };
      } else if (Array.isArray(g.rings)) {
        rings = g.rings.map(normRing);
      }
    }
    if (!point) {
      // některé vrstvy (např. obsazenost parkovišť) nemají geometrii, jen atributy se souřadnicemi
      const lat = Number(pickRaw(props, ["latitude", "lat", "y_wgs", "wgs_lat"]));
      const lon = Number(pickRaw(props, ["longitude", "lon", "lng", "x_wgs", "wgs_lon"]));
      if (Number.isFinite(lat) && Number.isFinite(lon) && lat !== 0 && lon !== 0) point = { lat, lon };
    }
    if (!point && rings.length > 0 && rings[0].length > 0) {
      const r = rings[0];
      point = { lon: r.reduce((a, p) => a + p[0], 0) / r.length, lat: r.reduce((a, p) => a + p[1], 0) / r.length };
    }
    out.push({ props, point, rings: rings.filter((r) => r.length >= 3) });
  }
  return out;
}

export async function fetchFeatures(url: string, timeoutMs = 9000): Promise<GeoFeature[]> {
  const json = await fetchJson(arcgisQueryUrl(url), timeoutMs);
  if (isObj(json) && isObj(json.error)) throw new Error(`ArcGIS chyba: ${JSON.stringify(json.error)}`);
  return normalizeFeatures(json);
}

/** Najde hodnotu vlastnosti podle seznamu kandidátních názvů (bez ohledu na velikost písmen). */
export function pick(props: Record<string, unknown>, candidates: string[]): unknown {
  const keys = Object.keys(props);
  for (const c of candidates) {
    const k = keys.find((key) => key.toLowerCase() === c.toLowerCase());
    if (k !== undefined && props[k] !== null && props[k] !== "") return props[k];
  }
  // částečná shoda (např. „nazev_parkoviste“)
  for (const c of candidates) {
    const k = keys.find((key) => key.toLowerCase().includes(c.toLowerCase()));
    if (k !== undefined && props[k] !== null && props[k] !== "") return props[k];
  }
  return undefined;
}

export function pickString(props: Record<string, unknown>, candidates: string[]): string | null {
  const v = pick(props, candidates);
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

export function pickNumber(props: Record<string, unknown>, candidates: string[]): number | null {
  const v = pick(props, candidates);
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function pickBool(props: Record<string, unknown>, candidates: string[]): boolean | null {
  const v = pick(props, candidates);
  if (v === undefined || v === null) return null;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v).trim().toLowerCase();
  if (["ano", "yes", "true", "1", "a", "y"].includes(s)) return true;
  if (["ne", "no", "false", "0", "n"].includes(s)) return false;
  return null;
}
