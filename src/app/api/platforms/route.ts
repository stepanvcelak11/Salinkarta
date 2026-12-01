import { after } from "next/server";
import { platformInfos, type PlatformInfo } from "@/lib/network/platforms";
import { cacheHeaders } from "@/lib/server/cache";
import { json } from "@/lib/server/http";
import { getNetwork } from "@/lib/server/network";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface PlatformsResponse {
  generatedAt: string;
  platforms: PlatformInfo[];
}

export async function GET() {
  const { index, refresh } = await getNetwork();
  if (refresh) after(() => refresh);
  const body: PlatformsResponse = { generatedAt: index.data.generatedAt, platforms: platformInfos(index.data) };
  return json(body, cacheHeaders(3600, 86400));
}
