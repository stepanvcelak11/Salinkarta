import "server-only";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildFallbackNetwork } from "../network/fallback";
import { buildNetworkFromGtfs } from "../network/gtfs";
import type { NetworkData } from "../network/model";
import { indexNetwork, type NetworkIndex } from "../network/router";
import { slugify } from "../slug";
import { fetchFeatures, pickString } from "./arcgis";
import { env, fetchWithTimeout } from "./cache";

const PREBUILT = path.join(process.cwd(), "data", "network.gtfs.json");
const RUNTIME_CACHE = path.join(os.tmpdir(), "brnogo-network.json");
const MAX_AGE_MS = 36 * 3600_000;

let current: NetworkIndex | null = null;
let loading: Promise<NetworkIndex> | null = null;
let rebuilding: Promise<void> | null = null;
let enriched = false;
/** poslední pokus o obnovu z GTFS – po neúspěchu nezkoušet při každém dotazu (10 MB stahování) */
let lastAttempt = 0;
const RETRY_MS = 6 * 3600_000;

function valid(data: unknown): data is NetworkData {
  const d = data as NetworkData;
  if (!d || !Array.isArray(d.stops) || !Array.isArray(d.patterns) || !Array.isArray(d.platforms)) return false;
  // jízdní řád z GTFS musí mít rozumnou velikost (vadný feed = pár zastávek nebo nic)
  return d.source === "gtfs" ? d.stops.length >= 300 && d.patterns.length >= 1000 : d.stops.length > 0 && d.patterns.length > 0;
}

async function readJson(file: string): Promise<{ data: NetworkData; mtime: number } | null> {
  try {
    const [raw, stat] = await Promise.all([fs.readFile(file, "utf8"), fs.stat(file)]);
    const data = JSON.parse(raw) as unknown;
    return valid(data) ? { data, mtime: stat.mtimeMs } : null;
  } catch {
    return null;
  }
}

async function loadInitial(): Promise<NetworkIndex> {
  const runtime = await readJson(RUNTIME_CACHE);
  if (runtime && Date.now() - runtime.mtime < MAX_AGE_MS) return indexNetwork(runtime.data);
  const prebuilt = await readJson(PREBUILT);
  if (prebuilt) return indexNetwork(prebuilt.data);
  return indexNetwork(buildFallbackNetwork());
}

/** Stáhne a zpracuje GTFS za běhu (jen pokud je povoleno GTFS_RUNTIME=1). */
async function rebuildFromGtfs(): Promise<void> {
  const url = env("GTFS_URL", "https://kordis-jmk.cz/gtfs/gtfs.zip");
  const res = await fetchWithTimeout(url, 120_000, { headers: { Accept: "application/zip" } });
  const zip = new Uint8Array(await res.arrayBuffer());
  const data = buildNetworkFromGtfs(zip, { origin: url });
  if (!valid(data)) throw new Error(`vadný feed (${(data as NetworkData).stops.length} zastávek) – zůstávají stávající data`);
  await fs.writeFile(RUNTIME_CACHE, JSON.stringify(data)).catch(() => undefined);
  current = indexNetwork(data);
  enriched = false;
}

function needsRebuild(idx: NetworkIndex): boolean {
  // výchozí zapnuto: data starší než 36 h (nebo záložní model) se na pozadí obnoví z GTFS
  if (env("GTFS_RUNTIME") === "0") return false;
  if (idx.data.source !== "gtfs") return true;
  return Date.now() - Date.parse(idx.data.generatedAt) > MAX_AGE_MS;
}

/**
 * Vrátí aktuální síť. Pořadí zdrojů: paměť → runtime cache (/tmp) → předpočítaný GTFS
 * (data/network.gtfs.json z buildu) → záložní model. Volitelně spustí obnovu GTFS na pozadí;
 * vrácený `refresh` promise lze předat do `after()`.
 */
export async function getNetwork(): Promise<{ index: NetworkIndex; refresh: Promise<void> | null }> {
  if (!current) {
    loading ??= loadInitial();
    current = await loading;
    loading = null;
  }
  let refresh: Promise<void> | null = null;
  if (needsRebuild(current) && !rebuilding && Date.now() - lastAttempt > (current.data.source === "gtfs" ? RETRY_MS : 30 * 60_000)) {
    lastAttempt = Date.now();
    rebuilding = rebuildFromGtfs()
      .catch((err) => console.warn("[BrnoGo] GTFS za běhu selhal:", (err as Error).message))
      .finally(() => {
        rebuilding = null;
      });
    refresh = rebuilding;
  }
  if (!enriched) {
    enriched = true;
    await enrichStopsFromBrno(current).catch((err) => console.warn("[BrnoGo] data.brno zastávky:", (err as Error).message));
  }
  return { index: current, refresh };
}

/**
 * Upřesní souřadnice zastávek podle vrstvy zastávek MHD z data.brno.cz (pokud je nastavena
 * BRNO_STOPS_URL). Párování probíhá podle názvu zastávky.
 */
async function enrichStopsFromBrno(idx: NetworkIndex): Promise<void> {
  const url = env("BRNO_STOPS_URL");
  if (!url) return;
  const features = await fetchFeatures(url, 8000);
  const sums = new Map<string, { lat: number; lon: number; n: number }>();
  for (const f of features) {
    if (!f.point) continue;
    const name = pickString(f.props, ["nazev", "název", "name", "stop_name", "zastavka", "nazev_zastavky"]);
    if (!name) continue;
    const key = slugify(name.replace(/^Brno,\s*/i, ""));
    const s = sums.get(key) ?? { lat: 0, lon: 0, n: 0 };
    s.lat += f.point.lat;
    s.lon += f.point.lon;
    s.n += 1;
    sums.set(key, s);
  }
  for (const stop of idx.data.stops) {
    const s = sums.get(stop.id);
    if (!s) continue;
    const lat = s.lat / s.n;
    const lon = s.lon / s.n;
    // jen rozumné opravy (do 400 m), aby chybné párování nerozbilo síť
    if (Math.abs(lat - stop.lat) < 0.004 && Math.abs(lon - stop.lon) < 0.006) {
      stop.lat = Number(lat.toFixed(6));
      stop.lon = Number(lon.toFixed(6));
    }
  }
}
