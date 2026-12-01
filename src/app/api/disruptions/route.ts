import { cacheHeaders } from "@/lib/server/cache";
import { getDisruptions } from "@/lib/server/disruptions";
import { json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const data = await getDisruptions();
  return json(data, cacheHeaders(300, 900));
}
