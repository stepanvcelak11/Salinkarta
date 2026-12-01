import { after } from "next/server";
import { cacheHeaders } from "@/lib/server/cache";
import { json } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";
import type { StopsResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { index, refresh } = await getNetwork();
  if (refresh) after(() => refresh);
  const lineModes: StopsResponse["lineModes"] = {};
  for (const p of index.data.patterns) lineModes[p.line] ??= p.mode;
  const body: StopsResponse = { source: index.data.source, generatedAt: index.data.generatedAt, stops: index.data.stops, lineModes };
  return json(body, cacheHeaders(3600, 86400));
}
