import "server-only";
import { parseDisruptions } from "../disruptionParser";
import type { DisruptionsResponse } from "../types";
import { cached, env, fetchText } from "./cache";

/** Aktuální mimořádnosti a výluky DPMB (RSS nebo HTML), cache 5 minut. */
export async function getDisruptions(): Promise<DisruptionsResponse> {
  const urls = env("DPMB_DISRUPTIONS_URLS", "https://www.dpmb.cz/rss/mimoradnosti,https://www.dpmb.cz/mimoradnosti")
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean);
  try {
    return await cached("disruptions", 5 * 60_000, async () => {
      let lastErr: unknown = null;
      for (const url of urls) {
        try {
          const body = await fetchText(url, 7000);
          const items = parseDisruptions(body, url);
          return { source: "dpmb" as const, fetchedAt: new Date().toISOString(), items };
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr ?? new Error("Žádný zdroj mimořádností");
    });
  } catch {
    return { source: "unavailable", fetchedAt: new Date().toISOString(), items: [] };
  }
}
