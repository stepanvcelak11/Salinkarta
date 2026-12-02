import { after } from "next/server";
import { isCityVehicle } from "@/lib/liveVehicles";
import { getVehicles } from "@/lib/server/vehicles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Okamžitý snímek poloh vozů pro první vykreslení mapy – stream města hlásí každý vůz jen
 * jednou za ~10 s, takže bez snímku by mapa chvíli zůstala prázdná. Kompaktní pole:
 * [id, linka, druh, lat, lon, směr, zpoždění, posl. zastávka, cíl, nízkopodlažní, čas]
 */
export async function GET() {
  const snap = await getVehicles(2500);
  after(() => getVehicles(13_000));
  const list = (snap?.vehicles ?? []).filter((v) => isCityVehicle(v) && !v.inactive);
  const v = list.map((x) => [x.id, x.line, x.mode, x.lat, x.lon, x.bearing, x.delayMin, x.lastU, x.finalU, x.lowFloor ? 1 : 0, x.updated]);
  return Response.json({ at: snap?.at ?? 0, v }, { headers: { "Cache-Control": "public, max-age=0, s-maxage=5, stale-while-revalidate=10" } });
}
