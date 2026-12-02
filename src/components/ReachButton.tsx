"use client";

import type { Map as MlMap } from "maplibre-gl";
import { Timer } from "lucide-react";
import { useState } from "react";
import { hideReach, REACH_BANDS, showReach, type ReachData } from "@/lib/map/reachLayer";
import { mapVariant } from "@/lib/map/runtime";
import type { LatLon } from "@/lib/types";
import { useMapPrefs } from "./MapPrefs";

/** Tlačítko „Kam to stihnu?“: obarví mapu podle toho, kam se odsud dostaneš za 10/20/30 min. */
export function ReachButton({ getMap, origin, className = "" }: { getMap: () => MlMap | null; origin: LatLon; className?: string }) {
  const prefs = useMapPrefs();
  const [reach, setReach] = useState<"off" | "loading" | "on" | "error">("off");
  const toggle = async () => {
    const map = getMap();
    if (!map) return;
    if (reach === "on") {
      hideReach(map);
      setReach("off");
      return;
    }
    setReach("loading");
    try {
      const url = `/api/reach?${new URLSearchParams({ lat: origin.lat.toFixed(5), lon: origin.lon.toFixed(5), speed: String(prefs.walkSpeedKmh), detour: String(prefs.detour) })}`;
      // bez signálu spočítá dojezdovou mapu telefon z uloženého jízdního řádu
      const fromPhone = () => import("@/lib/offline/timetable").then((m) => m.offlineAnswer(url) as Promise<ReachData | null>);
      let data: ReachData | null = navigator.onLine === false ? await fromPhone() : null;
      if (!data) {
        const r = await fetch(url).catch(() => null);
        data = r?.ok && r.headers.get("X-BrnoGo-Offline") !== "1" ? ((await r.json()) as ReachData) : await fromPhone();
      }
      if (!data) throw new Error();
      const m = getMap();
      if (!m) return;
      showReach(m, data, origin, mapVariant());
      m.easeTo({ center: [origin.lon, origin.lat], zoom: 12, pitch: 0, duration: 500 });
      setReach("on");
    } catch {
      setReach("error");
    }
  };
  return (
    <div className={`flex flex-col items-start gap-1 ${className}`}>
      <button type="button" onClick={toggle} aria-pressed={reach === "on"} className={`flex h-9 items-center gap-1 rounded-full px-3 text-xs font-bold shadow-card active:scale-95 ${reach === "on" ? "bg-ink text-bg" : "bg-card/95"}`}>
        <Timer className="h-4 w-4" /> {reach === "loading" ? "Počítám…" : reach === "on" ? "Skrýt dojezd" : reach === "error" ? "Zkusit znovu" : "Kam to stihnu?"}
      </button>
      {reach === "on" && (
        <div className="flex gap-1.5 rounded-full bg-card/95 px-2 py-1 text-[10px] font-bold shadow-card">
          {[...REACH_BANDS].reverse().map((b) => (
            <span key={b.min} className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color }} /> {b.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
