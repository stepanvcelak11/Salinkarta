"use client";

import { Accessibility, Clock, Coins, Droplets, Info, Toilet } from "lucide-react";
import { useMemo, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { formatDistance, haversine, walkMinutes } from "@/lib/geo";
import type { AmenitiesResponse, Amenity, LatLon } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { NavButtons } from "../NavButtons";

/** Záchrana: 5 nejbližších veřejných WC a pítek s pěší navigací. */
export function RescueSheet({ open, onClose, position, walkSpeedKmh, detour }: { open: boolean; onClose: () => void; position: LatLon | null; walkSpeedKmh: number; detour: number }) {
  const [tab, setTab] = useState<Amenity["kind"]>("toilet");
  const { data, error, loading } = useApi<AmenitiesResponse>(open ? "/api/amenities" : null);

  const items = useMemo(() => {
    const list = (data?.items ?? []).filter((i) => i.kind === tab);
    return list
      .map((i) => ({ ...i, distance: position ? haversine(position, i) : null }))
      .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))
      .slice(0, 5);
  }, [data, tab, position]);

  return (
    <BottomSheet open={open} onClose={onClose} tall title="Záchrana" subtitle={position ? "Seřazeno podle vzdálenosti od tebe" : "Bez polohy – seznam není seřazený"}>
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-card-2 p-1" role="tablist">
        {(["toilet", "fountain"] as const).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            type="button"
            onClick={() => setTab(k)}
            className={`btn min-h-11 ${tab === k ? "bg-card text-ink shadow-card" : "text-muted"}`}
          >
            {k === "toilet" ? <Toilet className="h-5 w-5" /> : <Droplets className="h-5 w-5" />}
            {k === "toilet" ? "Veřejné WC" : "Pítka"}
          </button>
        ))}
      </div>
      <div className="space-y-3">
        {loading && !data && <div className="h-24 animate-pulse rounded-2xl bg-card-2" />}
        {error && !data && <p className="card p-4 text-sm text-muted">{error}</p>}
        {items.map((i) => (
          <article key={i.id} className="card p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="font-bold leading-tight">{i.name}</p>
              {i.distance !== null && (
                <p className="shrink-0 text-right text-sm font-semibold tabular-nums">
                  {formatDistance(i.distance)}
                  <span className="block text-xs font-normal text-muted">{Math.max(1, Math.ceil(walkMinutes(i.distance, walkSpeedKmh, detour)))} min pěšky</span>
                </p>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {i.accessible !== null && (
                <span className={`chip ${i.accessible ? "bg-bus/10 text-bus" : "bg-card-2 text-muted"}`}>
                  <Accessibility className="h-3.5 w-3.5" /> {i.accessible ? "bezbariérové" : "není bezbariérové"}
                </span>
              )}
              {i.fee && (
                <span className="chip bg-card-2 text-ink">
                  <Coins className="h-3.5 w-3.5" /> {i.fee}
                </span>
              )}
              {i.openingHours && (
                <span className="chip bg-card-2 text-ink">
                  <Clock className="h-3.5 w-3.5" /> {i.openingHours}
                </span>
              )}
            </div>
            <div className="mt-3">
              <NavButtons to={i} from={position} mode="walk" />
            </div>
          </article>
        ))}
        {data && items.length === 0 && <p className="card p-4 text-sm text-muted">Nic jsem nenašel.</p>}
        {data && data.source !== "data.brno" && (
          <p className="flex items-start gap-1.5 px-1 text-xs text-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Část údajů pochází ze záložního seznamu – otevírací doba a poplatky se mohou lišit.
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
