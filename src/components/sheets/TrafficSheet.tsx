"use client";

import { AlertTriangle, Ban, Car, Construction, Info, MapPin, RefreshCw } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { formatDistance, haversine } from "@/lib/geo";
import { formatIn } from "@/lib/time";
import type { LatLon, TrafficAlert, TrafficResponse } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import type { MapPoint } from "../VectorMap";

const VectorMap = dynamic(() => import("../VectorMap").then((m) => m.VectorMap), { ssr: false, loading: () => <div className="h-60 animate-pulse rounded-2xl bg-card-2" /> });
const BRNO: LatLon = { lat: 49.1951, lon: 16.6068 };
const ALERT_COLOR: Record<TrafficAlert["kind"], string> = { accident: "#D8232A", closure: "#52525b", hazard: "#d97706" };
const ALERT_SHORT: Record<TrafficAlert["kind"], string> = { accident: "!", closure: "×", hazard: "!" };

const KIND: Record<TrafficAlert["kind"], { Icon: typeof Car; cls: string }> = {
  accident: { Icon: AlertTriangle, cls: "bg-accent/15 text-accent" },
  closure: { Icon: Ban, cls: "bg-zinc-500/15 text-ink" },
  hazard: { Icon: Construction, cls: "bg-warn/15 text-warn" },
};

const JAM_LEVEL = ["", "Mírně zpomaleno", "Hustý provoz", "Kolona", "Stojící kolona", "Stojí"];


/** Dopravní události v Brně (Waze for Cities přes data.brno.cz). */
export function TrafficSheet({ open, onClose, position, now }: { open: boolean; onClose: () => void; position: LatLon | null; now: number }) {
  const [tab, setTab] = useState<"alerts" | "jams">("alerts");
  const { data, error, loading, reload } = useApi<TrafficResponse>(open ? "/api/traffic" : null, 2 * 60_000);

  const dist = (p: LatLon) => (position ? haversine(position, p) : null);
  const alerts = useMemo(
    () =>
      (data?.alerts ?? [])
        .map((a) => ({ ...a, d: dist(a) }))
        .sort((x, y) => (x.kind === "accident" ? -1 : 0) - (y.kind === "accident" ? -1 : 0) || (x.d ?? 0) - (y.d ?? 0))
        .slice(0, 25),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, position],
  );
  const jams = useMemo(() => (data?.jams ?? []).slice(0, 25).map((j) => ({ ...j, d: dist(j) })), [data, position]); // eslint-disable-line react-hooks/exhaustive-deps
  const [focus, setFocus] = useState<string | null>(null);
  const mapBox = useRef<HTMLDivElement>(null);
  const points: MapPoint[] = useMemo(
    () =>
      tab === "alerts"
        ? alerts.map((a) => ({ id: a.id, lat: a.lat, lon: a.lon, short: ALERT_SHORT[a.kind], label: a.label, color: ALERT_COLOR[a.kind] }))
        : jams.map((j) => ({ id: j.id, lat: j.lat, lon: j.lon, short: `+${j.delayMin}`, label: j.street ?? "Kolona", color: j.level >= 4 ? "#D8232A" : j.level === 3 ? "#f97316" : "#f59e0b" })),
    [tab, alerts, jams],
  );
  const show = (id: string) => {
    setFocus(id);
    mapBox.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      tall
      title="Doprava v Brně"
      subtitle="Nehody, uzavírky a kolony za posledních 30 minut"
      footer={
        <button type="button" className="btn-soft w-full" onClick={reload} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Obnovit
        </button>
      }
    >
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-card-2 p-1" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "alerts"} onClick={() => (setTab("alerts"), setFocus(null))} className={`btn min-h-10 text-sm ${tab === "alerts" ? "bg-card shadow-card" : "text-muted"}`}>
          Události {data ? `(${data.alerts.length})` : ""}
        </button>
        <button type="button" role="tab" aria-selected={tab === "jams"} onClick={() => (setTab("jams"), setFocus(null))} className={`btn min-h-10 text-sm ${tab === "jams" ? "bg-card shadow-card" : "text-muted"}`}>
          Kolony {data ? `(${data.jams.length})` : ""}
        </button>
      </div>

      {data && (points.length > 0 || position) && (
        <div ref={mapBox} className="mb-3 scroll-mt-2">
          <VectorMap
            key={tab}
            className="h-60 rounded-2xl"
            center={position ?? BRNO}
            zoom={12.5}
            bounds={points.length ? points : undefined}
            maxBoundsZoom={15}
            padding={36}
            user={position}
            points={points}
            focusId={focus}
            onPointClick={setFocus}
            label="Mapa dopravních událostí"
            role="application"
          />
        </div>
      )}
      {loading && !data && <div className="h-40 animate-pulse rounded-2xl bg-card-2" />}
      {error && !data && <p className="card p-4 text-sm text-muted">{error}</p>}

      {data && tab === "alerts" && (
        <ul className="space-y-2">
          {alerts.length === 0 && <li className="card p-4 text-sm text-muted">Teď nejsou hlášené žádné události. 👍</li>}
          {alerts.map((a) => {
            const { Icon, cls } = KIND[a.kind];
            return (
              <li key={a.id}>
                <button type="button" onClick={() => show(a.id)} className={`card flex w-full items-center gap-3 p-3 text-left active:scale-[.99] ${focus === a.id ? "ring-2 ring-accent/50" : ""}`}>
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${cls}`}>
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold">{a.label}</span>
                    <span className="block truncate text-xs text-muted">
                      {a.street ?? "neznámá ulice"} · před {formatIn((now - a.reportedAt) / 60_000)}
                    </span>
                  </span>
                  {a.d !== null && <span className="shrink-0 text-xs font-semibold tabular-nums text-muted">{formatDistance(a.d)}</span>}
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {data && tab === "jams" && (
        <ul className="space-y-2">
          {jams.length === 0 && <li className="card p-4 text-sm text-muted">Žádné výrazné kolony. 🚗💨</li>}
          {jams.map((j) => (
            <li key={j.id}>
              <button type="button" onClick={() => show(j.id)} className={`card flex w-full items-center gap-3 p-3 text-left active:scale-[.99] ${focus === j.id ? "ring-2 ring-accent/50" : ""}`}>
                <span className={`flex h-9 w-12 shrink-0 flex-col items-center justify-center rounded-xl text-white ${j.level >= 4 ? "bg-accent" : j.level === 3 ? "bg-orange-500" : "bg-amber-500"}`}>
                  <span className="text-sm font-black leading-none">+{j.delayMin}</span>
                  <span className="text-[9px] font-bold leading-none">min</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{j.street ?? "Bez názvu"}</span>
                  <span className="block truncate text-xs text-muted">
                    {JAM_LEVEL[j.level] ?? "Kolona"} · {formatDistance(j.lengthM)} · {j.speedKmh} km/h{j.towards ? ` · směr ${j.towards}` : ""}
                  </span>
                </span>
                {j.d !== null && <span className="shrink-0 text-xs font-semibold tabular-nums text-muted">{formatDistance(j.d)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 flex items-start gap-1.5 px-1 text-xs text-muted">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Zdroj: hlášení řidičů Waze for Cities přes data.brno.cz. Klepnutím ukážeš místo na mapě.
      </p>
    </BottomSheet>
  );
}
