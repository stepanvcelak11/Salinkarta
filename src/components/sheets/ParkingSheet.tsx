"use client";

import { Car, CircleParking, Info, Map as MapIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { formatDistance, haversine } from "@/lib/geo";
import type { LatLon, ParkingResponse, ZonesResponse } from "@/lib/types";
import { findZone, zoneStatus } from "@/lib/zones";
import { BottomSheet } from "../BottomSheet";
import type { MapPoint } from "../VectorMap";

const VectorMap = dynamic(() => import("../VectorMap").then((m) => m.VectorMap), { ssr: false, loading: () => <div className="h-64 animate-pulse rounded-2xl bg-card-2" /> });
const BRNO: LatLon = { lat: 49.1951, lon: 16.6068 };

/** „Parkovací dům DOMINI PARK – Brno, Husova 712/14a“ → název + adresa. */
function splitName(name: string): { title: string; address: string | null } {
  const m = /^(.*?)\s*[–-]\s*(Brno,.*)$/.exec(name) ?? /^(.*?),\s*(.+\d.*)$/.exec(name);
  if (!m) return { title: name, address: null };
  const title = m[1].replace(/^Parkovací dům\s+/i, "").replace(/^P\s*\+\s*R parkovací dům\s+/i, "P+R ").trim();
  return { title: title || name, address: m[2].replace(/^Brno,\s*/, "") };
}

/** Parkování & zóny: rezidentní zóna podle GPS + nejbližší parkovací domy a P+R. */
export function ParkingSheet({ open, onClose, position, now }: { open: boolean; onClose: () => void; position: LatLon | null; now: number }) {
  const zones = useApi<ZonesResponse>(open ? "/api/zones" : null);
  const parking = useApi<ParkingResponse>(open ? "/api/parking" : null, 60_000);

  const zone = useMemo(() => (position && zones.data ? findZone(position, zones.data.zones) : null), [position, zones.data]);
  const status = zone ? zoneStatus(zone, now) : null;

  const allLots = useMemo(() => {
    const list = parking.data?.lots ?? [];
    return list.map((l) => ({ ...l, distance: position ? haversine(position, l) : null })).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  }, [parking.data, position]);
  const lots = allLots.slice(0, 8);
  const [focus, setFocus] = useState<string | null>(null);
  const mapBox = useRef<HTMLDivElement>(null);
  // na mapě: v kolečku počet volných míst (nebo P / P+R), barva podle zaplnění
  const points: MapPoint[] = useMemo(
    () =>
      allLots.map((l) => {
        const ratio = l.free !== null && l.capacity ? l.free / l.capacity : null;
        return {
          id: l.id,
          lat: l.lat,
          lon: l.lon,
          short: l.free !== null ? String(l.free) : l.kind === "pr" ? "P+R" : "P",
          label: splitName(l.name).title,
          color: l.free === 0 ? "#D8232A" : ratio !== null && ratio < 0.15 ? "#d97706" : l.kind === "pr" ? "#00913F" : "#0A6CB7",
        };
      }),
    [allLots],
  );

  return (
    <BottomSheet open={open} onClose={onClose} tall title={<span className="flex items-center gap-2"><CircleParking className="h-5 w-5 text-bus" /> Parkování &amp; zóny</span>}>
      <div className="space-y-3">
        <section className={`rounded-2xl p-4 ${status ? (status.paid ? "bg-accent text-white" : "bg-ok text-white") : "card"}`} aria-live="polite">
          {!position && <p className="text-sm">Zóna se určí podle tvé polohy.</p>}
          {position && zones.loading && !zones.data && <p className="text-sm">Zjišťuji zónu…</p>}
          {position && zones.data && !zone && (
            <>
              <p className="text-xl font-extrabold">Mimo rezidentní zónu</p>
              <p className="mt-1 text-sm text-muted">Tady se rezidentní parkování neplatí – řiď se dopravním značením.</p>
            </>
          )}
          {zone && status && (
            <>
              <p className="text-sm font-semibold uppercase tracking-wide opacity-80">{zone.name}</p>
              <p className="mt-1 text-2xl font-black">{status.paid ? "Teď se platí" : "Teď zdarma"}</p>
              {status.activeRule && (
                <p className="mt-1 text-lg font-bold">
                  {status.activeRule.pricePerHour} Kč/h{status.activeRule.maxHours ? ` · max. ${status.activeRule.maxHours} h` : ""}
                </p>
              )}
              {!status.paid && status.nextPaid && <p className="mt-1 font-semibold">Placeno {status.nextPaid}</p>}
              <p className="mt-2 text-sm opacity-90">Režim: {status.schedule}</p>
              <p className="mt-1 text-xs opacity-80">{zone.note}</p>
            </>
          )}
        </section>
        {zones.data?.source === "data.brno" && zone && (
          <p className="flex items-start gap-1.5 px-1 text-xs text-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Hranice zón: data.brno.cz. Sazby a časy jsou orientační – platí značení na místě a ParkSimply.
          </p>
        )}
        {zones.data?.source === "fallback" && (
          <p className="flex items-start gap-1.5 px-1 text-xs text-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Hranice a sazby zón jsou orientační (záložní data). Platí vždy značení na místě a ParkSimply.
          </p>
        )}

        <h3 className="px-1 pt-2 text-sm font-semibold uppercase tracking-wide text-muted">Parkovací domy a P+R</h3>
        {points.length > 0 && (
          <div ref={mapBox} className="scroll-mt-2">
            <VectorMap
              className="h-64 rounded-2xl"
              center={position ?? BRNO}
              zoom={13}
              bounds={position ? [position, ...allLots.slice(0, 3)] : points}
              maxBoundsZoom={16}
              padding={40}
              user={position}
              points={points}
              focusId={focus}
              onPointClick={setFocus}
              label="Mapa parkovacích domů a P+R"
              role="application"
            />
          </div>
        )}
        {parking.loading && !parking.data && <div className="h-24 animate-pulse rounded-2xl bg-card-2" />}
        {parking.error && !parking.data && <p className="card p-4 text-sm text-muted">{parking.error}</p>}
        {lots.map((l) => {
          const ratio = l.free !== null && l.capacity ? l.free / l.capacity : null;
          return (
            <article key={l.id} className="card p-3.5">
              <div className="flex items-start gap-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-black text-white ${l.kind === "pr" ? "bg-trolley" : "bg-bus"}`}>
                  {l.kind === "pr" ? "P+R" : <Car className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-bold leading-tight">{splitName(l.name).title}</p>
                  {splitName(l.name).address && <p className="truncate text-xs text-muted">{splitName(l.name).address}</p>}
                  <p className="mt-0.5 text-xs font-semibold text-muted">
                    {l.distance !== null ? formatDistance(l.distance) : ""}
                    {l.capacity ? ` · ${l.capacity} míst` : ""}
                  </p>
                </div>
                <div className="text-right">
                  {l.free !== null ? (
                    <>
                      <p className={`text-xl font-black tabular-nums ${l.free === 0 ? "text-accent" : ratio !== null && ratio < 0.15 ? "text-warn" : "text-ok"}`}>{l.free}</p>
                      <p className="text-xs text-muted">volných</p>
                    </>
                  ) : (
                    <p className="text-xs text-muted">obsazenost
                      <br />nedostupná</p>
                  )}
                </div>
              </div>
              {ratio !== null && (
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-card-2" aria-hidden>
                  <div className={`h-full ${ratio < 0.15 ? "bg-warn" : "bg-ok"}`} style={{ width: `${Math.round((1 - ratio) * 100)}%` }} />
                </div>
              )}
              <button
                type="button"
                onClick={() => (setFocus(l.id), mapBox.current?.scrollIntoView({ behavior: "smooth", block: "start" }))}
                className={`btn mt-3 min-h-9 w-full text-[13px] ${focus === l.id ? "bg-ink text-bg" : "bg-card-2 text-ink"}`}
              >
                <MapIcon className="h-4 w-4" /> {focus === l.id ? "Ukázáno na mapě" : "Ukázat na mapě"}
              </button>
            </article>
          );
        })}
        {parking.data?.source === "fallback" && (
          <p className="flex items-start gap-1.5 px-1 text-xs text-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Online obsazenost z data.brno.cz teď není k dispozici – zobrazuji seznam parkovišť bez volných míst.
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
