import { cacheHeaders } from "@/lib/server/cache";
import { json } from "@/lib/server/http";
import { getTraffic } from "@/lib/server/traffic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return json(await getTraffic(), cacheHeaders(120, 300));
  } catch {
    return json({ error: "Dopravní informace jsou teď nedostupné." }, { "Cache-Control": "no-store" }, 503);
  }
}
