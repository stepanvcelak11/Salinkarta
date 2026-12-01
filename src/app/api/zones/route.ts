import { cacheHeaders } from "@/lib/server/cache";
import { json } from "@/lib/server/http";
import { getZones } from "@/lib/server/places";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json(await getZones(), cacheHeaders(86400, 7 * 86400));
}
