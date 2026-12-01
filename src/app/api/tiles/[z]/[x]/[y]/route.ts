import { pmtiles } from "@/lib/server/tiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LONG = "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=2592000";

export async function GET(_req: Request, ctx: { params: Promise<{ z: string; x: string; y: string }> }) {
  const { z, x, y } = await ctx.params;
  const zi = Number(z), xi = Number(x), yi = Number(String(y).replace(/\.(mvt|pbf)$/, ""));
  if (![zi, xi, yi].every(Number.isInteger) || zi < 0 || zi > 15 || xi < 0 || yi < 0 || xi >= 2 ** zi || yi >= 2 ** zi) {
    return new Response("bad tile", { status: 400 });
  }
  try {
    const tile = await pmtiles().getZxy(zi, xi, yi);
    if (!tile?.data?.byteLength) return new Response(null, { status: 204, headers: { "Cache-Control": LONG } });
    return new Response(tile.data, { headers: { "Content-Type": "application/vnd.mapbox-vector-tile", "Cache-Control": LONG } });
  } catch {
    return new Response("tile error", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
