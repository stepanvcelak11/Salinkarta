import { cacheHeaders } from "@/lib/server/cache";
import { json } from "@/lib/server/http";
import { getAmenities } from "@/lib/server/places";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json(await getAmenities(), cacheHeaders(86400, 7 * 86400));
}
