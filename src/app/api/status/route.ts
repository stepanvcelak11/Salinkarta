import { getNetwork } from "@/lib/server/network";
import { json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { index } = await getNetwork();
  return json(
    {
      network: {
        source: index.data.source,
        origin: index.data.origin,
        generatedAt: index.data.generatedAt,
        stops: index.data.stops.length,
        patterns: index.data.patterns.length,
      },
    },
    { "Cache-Control": "no-store" },
  );
}
