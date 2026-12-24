/**
 * Stáhne GTFS feed IDS JMK (Kordis), vyfiltruje brněnskou MHD a uloží kompaktní síť
 * do data/network.gtfs.json. Spouští se automaticky před `next build`.
 *
 *   npm run data:gtfs                 – striktní režim (chyba = exit 1)
 *   npm run data:gtfs:soft            – při chybě jen varování (build pokračuje se záložním modelem)
 *   tsx scripts/build-gtfs.ts --file ./gtfs.zip   – zpracování lokálního souboru
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { buildNetworkFromGtfs } from "../src/lib/network/gtfs";

const strict = process.argv.includes("--strict");
const fileArg = process.argv.indexOf("--file");
const outArg = process.argv.indexOf("--out");
const url = process.env.GTFS_URL || "https://kordis-jmk.cz/gtfs/gtfs.zip";
const out = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.join(process.cwd(), "data", "network.gtfs.json");

/** Brněnská MHD má ~590 zastávek a ~3700 vzorů tras – méně znamená vadný feed. */
const MIN_STOPS = 300;
const MIN_PATTERNS = 1000;

async function load(): Promise<{ zip: Uint8Array; origin: string }> {
  if (fileArg > 0) {
    const file = path.resolve(process.argv[fileArg + 1]);
    // zdroj dat je pořád feed KORDIS (lokální soubor je jen jeho stažená kopie)
    return { zip: new Uint8Array(await fs.readFile(file)), origin: url };
  }
  if (process.env.GTFS_SKIP === "1") throw new Error("GTFS_SKIP=1 – stahování přeskočeno");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "BrnoGo/1.0 build" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { zip: new Uint8Array(await res.arrayBuffer()), origin: url };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const started = Date.now();
  try {
    const { zip, origin } = await load();
    console.log(`[gtfs] staženo ${(zip.length / 1e6).toFixed(1)} MB, zpracovávám…`);
    const network = buildNetworkFromGtfs(zip, { origin });
    // rozbitý feed (např. KORDIS v prosinci 2026 vydal GTFS bez trips.txt → 0 zastávek)
    // nesmí přepsat funkční data – jinak by aplikace spadla na záložní model se 57 zastávkami
    if (network.stops.length < MIN_STOPS || network.patterns.length < MIN_PATTERNS) {
      throw new Error(`feed vypadá rozbitě (${network.stops.length} zastávek, ${network.patterns.length} vzorů tras) – ponechávám stávající data`);
    }
    await fs.mkdir(path.dirname(out), { recursive: true });
    await fs.writeFile(out, JSON.stringify(network));
    const size = (await fs.stat(out)).size;
    console.log(
      `[gtfs] hotovo za ${((Date.now() - started) / 1000).toFixed(1)} s: ${network.stops.length} zastávek, ${network.patterns.length} vzorů tras, ${(size / 1e6).toFixed(1)} MB → ${path.relative(process.cwd(), out)}`,
    );
  } catch (err) {
    const msg = (err as Error).message;
    if (strict) {
      console.error(`[gtfs] CHYBA: ${msg}`);
      process.exit(1);
    }
    console.warn(`[gtfs] GTFS se nepodařilo zpracovat (${msg}). Aplikace použije existující data/network.gtfs.json nebo záložní model sítě.`);
  }
}

void main();
