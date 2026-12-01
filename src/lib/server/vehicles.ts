import "server-only";
import { fetchFeatures, pickNumber, pickString } from "./arcgis";
import { cached, env } from "./cache";

export interface LineDelays {
  /** linka -> medián zpoždění v minutách */
  byLine: Map<string, number>;
  /** linka + cílová zastávka (normalizovaný název) -> medián */
  byLineHeadsign: Map<string, number>;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function normHeadsign(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^brno,\s*/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Odhad zpoždění linek z aktuálních poloh vozidel DPMB (data.brno / gis.brno.cz). */
export async function getLineDelays(): Promise<LineDelays> {
  // Veřejný živý feed poloh vozidel DPMB není v katalogu data.brno.cz k dispozici –
  // pokud ho máš (ArcGIS vrstva s poli linename/delay), nastav BRNO_VEHICLES_URL.
  const url = env("BRNO_VEHICLES_URL");
  if (!url) return { byLine: new Map(), byLineHeadsign: new Map() };
  return cached("vehicles", 30_000, async () => {
    const features = await fetchFeatures(url, 5000);
    const lines = new Map<string, number[]>();
    const heads = new Map<string, number[]>();
    for (const f of features) {
      const inactive = pickString(f.props, ["isinactive"]);
      if (inactive === "true" || inactive === "1") continue;
      const line = pickString(f.props, ["linename", "line", "linka"]);
      const delay = pickNumber(f.props, ["delay", "zpozdeni"]);
      if (!line || delay === null || delay < -5 || delay > 120) continue;
      const key = line.toUpperCase();
      (lines.get(key) ?? lines.set(key, []).get(key)!).push(delay);
      const fin = pickString(f.props, ["finalstopname", "finalstop", "headsign", "cil"]);
      if (fin) {
        const hk = `${key}|${normHeadsign(fin)}`;
        (heads.get(hk) ?? heads.set(hk, []).get(hk)!).push(delay);
      }
    }
    const byLine = new Map<string, number>();
    for (const [k, v] of lines) byLine.set(k, Math.max(0, Math.round(median(v))));
    const byLineHeadsign = new Map<string, number>();
    for (const [k, v] of heads) byLineHeadsign.set(k, Math.max(0, Math.round(median(v))));
    return { byLine, byLineHeadsign };
  }, 5 * 60_000);
}

/** Zpoždění pro konkrétní odjezd – jen pro spoje v nejbližších 40 minutách (vozy už jedou). */
export function delayFor(delays: LineDelays | null, line: string, headsign: string, departureMs: number, nowMs: number): number | null {
  if (!delays) return null;
  if (departureMs - nowMs > 40 * 60_000) return null;
  const key = line.toUpperCase();
  const specific = delays.byLineHeadsign.get(`${key}|${normHeadsign(headsign)}`);
  if (specific !== undefined) return specific;
  const general = delays.byLine.get(key);
  return general === undefined ? null : general;
}
