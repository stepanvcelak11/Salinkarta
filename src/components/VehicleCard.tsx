"use client";

import { Accessibility, Snowflake, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FLOOR_TEXT, fleetInfo } from "@/lib/fleet";
import type { StreamVehicle } from "@/lib/liveVehicles";
import { getVehicle, subscribeVehicles } from "@/lib/liveStore";
import { stopNameByU } from "@/lib/stopNames";
import type { Mode } from "@/lib/types";
import { LineBadge } from "./LineBadge";
import { useMapPrefs } from "./MapPrefs";

/** Karta vozu po klepnutí na mapě: typ, rok, nízká podlaha, klimatizace, kde je a zpoždění. */
export function VehicleCard({
  id,
  onClose,
  onFollow,
  className = "",
}: {
  id: number;
  onClose: () => void;
  onFollow?: () => void;
  className?: string;
}) {
  const { accessible } = useMapPrefs();
  const [v, setV] = useState<StreamVehicle | null>(() => getVehicle(id));
  useEffect(() => subscribeVehicles((all) => setV(all.get(id) ?? null)), [id]);
  // 3D model typu vozu (three.js se načte, až když je karta otevřená)
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const kind = v
    ? `${v.mode}|${v.fleet ?? v.id}|${v.lowFloor}|${v.line}`
    : null;
  useEffect(() => {
    if (!kind || !canvasRef.current) return;
    const [mode, no, lf, line] = kind.split("|");
    let stop: (() => void) | null = null;
    let cancelled = false;
    void import("@/lib/map/vehicles3d").then((m) => {
      if (cancelled || !canvasRef.current) return;
      stop = m.vehiclePreview(canvasRef.current, {
        mode: (mode === "tram" || mode === "trolleybus" ? mode : "bus") as Mode,
        fleetNo: Number(no),
        lowFloor: lf === "true",
        line,
      });
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [kind]);
  if (!v) return null;
  const mode = (
    v.mode === "tram" || v.mode === "trolleybus" ? v.mode : "bus"
  ) as Mode;
  const info = fleetInfo(v);
  const to = stopNameByU(v.finalU);
  const last = stopNameByU(v.lastU);
  const floorWarn = info.floor === "none";
  return (
    <div
      className={`rounded-2xl bg-card/95 p-3 shadow-card backdrop-blur ${className}`}
      role="dialog"
      aria-label={`Vůz linky ${v.line}`}
    >
      <div className="flex items-start gap-2.5">
        <LineBadge
          line={v.line}
          mode={mode}
          night={/^N/i.test(v.line)}
          size="lg"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-extrabold leading-tight">
            {to ? `→ ${to}` : `Linka ${v.line}`}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted">
            {v.scheduled
              ? "podle jízdního řádu"
              : last
                ? `právě za zastávkou ${last}`
                : "živá poloha"}
            {!v.scheduled && (
              <>
                {" "}
                ·{" "}
                {v.delayMin > 0 ? (
                  <b className={v.delayMin >= 3 ? "text-warn" : ""}>
                    +{v.delayMin} min
                  </b>
                ) : (
                  <b className="text-ok">včas</b>
                )}
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-mr-1 -mt-1 flex h-9 w-9 items-center justify-center rounded-full text-muted active:bg-card-2"
          aria-label="Zavřít kartu vozu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-[42%_1fr] items-center gap-2 rounded-xl bg-card-2 p-2">
        <canvas
          ref={canvasRef}
          className="block h-24 w-full cursor-grab touch-none"
          aria-label={`3D model: ${info.name}. Tažením otočíš.`}
          role="img"
        />
        <div className="min-w-0">
          <p className="text-sm font-bold leading-tight">{info.name}</p>
          <p className="text-[11px] text-muted">
            {!v.scheduled && <>ev. č. {v.fleet ?? v.id} · </>}
            {info.lengthM.toLocaleString("cs-CZ")} m
            {info.since ? ` · v Brně od ${info.since}` : ""}
          </p>
        </div>
        <div className="col-span-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
          <span
            className={`flex items-center gap-1 rounded-full px-2 py-1 ${floorWarn ? (accessible ? "bg-tram/15 text-tram" : "bg-warn/15 text-warn") : "bg-ok/15 text-ok"}`}
          >
            <Accessibility className="h-3.5 w-3.5" /> {FLOOR_TEXT[info.floor]}
          </span>
          {info.ac !== null && (
            <span
              className={`flex items-center gap-1 rounded-full px-2 py-1 ${info.ac ? "bg-bus/15 text-bus" : "bg-card text-muted"}`}
            >
              <Snowflake className="h-3.5 w-3.5" />{" "}
              {info.ac ? "Klimatizace" : "Bez klimatizace"}
            </span>
          )}
        </div>
        {info.note && (
          <p className="col-span-2 text-[11px] leading-snug text-muted">
            {info.note}
          </p>
        )}
      </div>
      {onFollow && (
        <button
          type="button"
          onClick={onFollow}
          className="btn-primary mt-2 min-h-9 w-full text-sm"
        >
          <Video className="h-4 w-4" /> Jet s vozem
        </button>
      )}
      <p className="mt-1 text-[10px] text-muted">
        Typ je odhad podle ev. čísla, nízkou podlahu hlásí vůz. Modelem otočíš
        prstem.
      </p>
    </div>
  );
}
