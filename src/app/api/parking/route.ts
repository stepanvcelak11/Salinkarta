import { cacheHeaders } from "@/lib/server/cache";
import { json } from "@/lib/server/http";
import { getParking } from "@/lib/server/places";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json(await getParking(), cacheHeaders(60, 300));
}
