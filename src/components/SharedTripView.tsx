"use client";

import { Flag, Navigation2, Share2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { haversine } from "@/lib/geo";
import type { StreamVehicle } from "@/lib/liveVehicles";
import { subscribeVehicles } from "@/lib/liveStore";
import { setStopNames, stopNameByU } from "@/lib/stopNames";
import { formatClock, formatIn } from "@/lib/time";
import { decodeTrip, type SharedLeg } from "@/lib/tripShare";
import type { StopsResponse } from "@/lib/types";
import { LineBadge } from "./LineBadge";
import type { ReadyCtx } from "./VectorMap";

const VectorMap = dynamic(() => import("./VectorMap").then((m) => m.VectorMap), { ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-card-2" /> });

/** Vůz úseku: podle čísla, jinak nejbližší vůz linky k místu, kde by podle jízdního řádu měl být. */
function findVehicle(leg: SharedLeg, all: Map<number, StreamVehicle>, now: number): StreamVehicle | null {
  if (leg.vehicleId && all.has(leg.vehicleId)) return all.get(leg.vehicleId)!;
  if (now < leg.dep - 3 * 60_000 || now > leg.arr + 5 * 60_000) return null;
  const f = Math.max(0, Math.min(1, (now - leg.dep) / Math.max(60_000, leg.arr - leg.dep)));
  const exp = { lat: leg.from.lat + (leg.to.lat - leg.from.lat) * f, lon: leg.from.lon + (leg.to.lon - leg.from.lon) * f };
  let best: StreamVehicle | null = null, bestD = 1500;
  for (const v of all.values()) {
    if (v.line.toUpperCase() !== leg.line.toUpperCase()) continue;
    const d = haversine(v, exp);
    if (d < bestD) (best = v), (bestD = d);
  }
  return best;
}

export function SharedTripView() {
  const code = useSearchParams().get("c");
  const trip = useMemo(() => (code ? decodeTrip(code) : null), [code]);
  const [now, setNow] = useState(() => Date.now());
  const [vehicles, setVehicles] = useState<Map<number, StreamVehicle>>(new Map());
  const ctx = useRef<ReadyCtx | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    if (!trip) return;
    void fetch("/api/stops")
      .then((r) => (r.ok ? (r.json() as Promise<StopsResponse>) : null))
      .then((b) => b && setStopNames(b.stops))
      .catch(() => {});
    return subscribeVehicles((all) => setVehicles(new Map(all)));
  }, [trip]);

  const legIdx = trip ? Math.max(0, trip.legs.findIndex((l) => now < l.arr + 2 * 60_000)) : 0;
  const leg = trip?.legs[legIdx === -1 ? trip.legs.length - 1 : legIdx] ?? null;
  const vehicle = trip && leg ? findVehicle(leg, vehicles, now) : null;
  const delay = vehicle && !vehicle.scheduled ? vehicle.delayMin : 0;
  const arrival = trip ? trip.arrival + Math.max(0, delay) * 60_000 : 0;
  const expired = !!trip && now > arrival + 45 * 60_000;
  const lastLeg = trip ? trip.legs[trip.legs.length - 1] : null;
  const arrived = !!trip && !!lastLeg && now > lastLeg.arr + Math.max(0, delay) * 60_000;

  // mapa jede za vozem
  useEffect(() => {
    if (vehicle && ctx.current) ctx.current.map.easeTo({ center: [vehicle.lon, vehicle.lat], duration: 900 });
  }, [vehicle?.lat, vehicle?.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!trip || !leg) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center p-6 text-center">
        <p className="text-4xl">🚋</p>
        <h1 className="mt-3 text-xl font-extrabold">Odkaz na cestu je neplatný</h1>
        <p className="mt-1 text-sm text-muted">Zkus si nechat poslat nový.</p>
        <a href="/" className="btn-primary mt-5 px-6">Otevřít BrnoGo</a>
      </main>
    );
  }

  const status = expired
    ? "Cesta už skončila."
    : arrived
      ? "Už by měl(a) být v cíli."
      : now < trip.legs[0].dep - 60_000
        ? `Čeká na ${trip.legs[0].mode === "tram" ? "šalinu" : trip.legs[0].mode === "trolleybus" ? "trolejbus" : "bus"} ${trip.legs[0].line} na zastávce ${trip.legs[0].from.name} (odjezd ${formatClock(trip.legs[0].dep)}).`
        : vehicle
          ? `Jede linkou ${leg.line}${stopNameByU(vehicle.lastU) ? `, právě za zastávkou ${stopNameByU(vehicle.lastU)}` : ""}. Vystupuje: ${leg.to.name}.`
          : `Jede linkou ${leg.line} směr ${leg.to.name}.`;
  const total = Math.max(1, lastLeg!.arr - trip.legs[0].dep);
  const progress = Math.max(0, Math.min(1, (now - trip.legs[0].dep) / total));

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <div className="relative h-[52dvh] min-h-72 w-full">
        <VectorMap
          className="h-full"
          center={vehicle ?? leg.from}
          zoom={14.5}
          bounds={vehicle ? undefined : [leg.from, leg.to]}
          padding={60}
          label="Mapa se sdíleným vozem"
          toggle3d={false}
          points={[
            { id: "from", short: "↑", label: leg.from.name, color: "#0A6CB7", lat: leg.from.lat, lon: leg.from.lon },
            ...(lastLeg!.to.lat ? [{ id: "to", short: "🏁", label: trip.name ?? lastLeg!.to.name, color: "#16964A", lat: lastLeg!.to.lat, lon: lastLeg!.to.lon }] : []),
          ]}
          liveVehicles={expired ? false : { lines: trip.legs.map((l) => l.line), highlightId: vehicle?.id ?? null, minzoom: 10 }}
          onReady={(c) => {
            ctx.current = c;
          }}
        />
      </div>
      <section className="relative z-10 -mt-5 flex-1 rounded-t-3xl bg-bg px-4 pb-safe pt-4 shadow-sheet">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">Sdílená cesta · živě</p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold">
          <Flag className="h-6 w-6 shrink-0 text-ok" /> <span className="truncate">{trip.name ?? lastLeg!.to.name}</span>
        </h1>
        {!expired && (
          <div className="card mt-3 p-4">
            <p className="text-sm text-muted">{arrived ? "Dorazil(a)" : "Dorazí do cíle"}</p>
            <p className="text-4xl font-extrabold tabular-nums">
              {formatClock(arrival)}
              {!arrived && arrival > now && <span className="ml-2 text-lg font-bold text-muted">za {formatIn((arrival - now) / 60_000)}</span>}
            </p>
            {delay > 0 && <p className="mt-0.5 text-sm font-bold text-warn">vůz má zpoždění +{delay} min</p>}
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-card-2" aria-hidden>
              <div className="h-full rounded-full bg-ok transition-all" style={{ width: `${progress * 100}%` }} />
            </div>
          </div>
        )}
        <p className="mt-3 flex items-start gap-2 text-[15px]" aria-live="polite">
          <Navigation2 className="mt-0.5 h-5 w-5 shrink-0 text-accent" /> {status}
        </p>
        <ol className="mt-3 space-y-2">
          {trip.legs.map((l, i) => (
            <li key={i} className={`flex items-center gap-2.5 rounded-xl p-2 ${i === legIdx && !arrived ? "bg-card shadow-card" : "opacity-70"}`}>
              <LineBadge line={l.line} mode={l.mode} night={l.night} size="sm" />
              <span className="min-w-0 flex-1 text-sm">
                <b>{formatClock(l.dep)}</b> {l.from.name} → <b>{formatClock(l.arr)}</b> {l.to.name}
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex gap-2">
          <a href="/" className="btn-soft flex-1 text-sm">
            Otevřít BrnoGo
          </a>
          {typeof navigator !== "undefined" && "share" in navigator && (
            <button type="button" className="btn-soft px-4" aria-label="Sdílet dál" onClick={() => navigator.share({ url: location.href }).catch(() => {})}>
              <Share2 className="h-4 w-4" />
            </button>
          )}
        </div>
        <p className="mt-3 text-[11px] text-muted">Polohy vozů z veřejného streamu města Brna. Odkaz neobsahuje polohu telefonu – jen spoj, kterým se jede.</p>
      </section>
    </main>
  );
}
