import { Navigation } from "lucide-react";
import { googleMapsUrl, mapyCzCarUrl, mapyCzWalkUrl } from "@/lib/links";
import type { LatLon } from "@/lib/types";

/** Tlačítka pro navigaci v externí mapě (Mapy.cz / Google Maps). */
export function NavButtons({ to, from, mode }: { to: LatLon; from?: LatLon | null; mode: "walk" | "car" }) {
  const mapy = mode === "walk" ? mapyCzWalkUrl(to, from ?? undefined) : mapyCzCarUrl(to);
  const google = googleMapsUrl(to, mode === "walk" ? "walking" : "driving");
  return (
    <div className="flex gap-2">
      <a href={mapy} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-9 flex-1 text-[13px]">
        <Navigation className="h-4 w-4" /> Navigovat
      </a>
      <a href={google} target="_blank" rel="noopener noreferrer" className="btn-soft min-h-9 px-3 text-[13px]" aria-label="Otevřít v Google Maps">
        Google
      </a>
    </div>
  );
}
