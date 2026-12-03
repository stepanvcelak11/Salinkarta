"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { directionDelays } from "@/lib/liveDepartures";
import { currentVehicles, fetchSnapshot, streamActive } from "@/lib/liveStore";
import type { Stop } from "@/lib/types";

const EVERY_MS = 30_000;

/**
 * Živá zpoždění podle linky a směru (medián vozů), obnova jednou za 30 s a jen s aplikací
 * na obrazovce. Když běží živá mapa, vezme vozy z jejího streamu, jinak stáhne malý snímek.
 * `null` = živá data nejsou.
 */
export function useLiveDelays(stops: Stop[], enabled = true): Map<string, number> | null {
  const [delays, setDelays] = useState<Map<string, number> | null>(null);
  const uName = useMemo(() => {
    const m = new Map<number, string>();
    for (const s of stops) s.u?.forEach((u) => m.set(u, s.name));
    return m;
  }, [stops]);
  const uRef = useRef(uName);
  uRef.current = uName;
  const ready = uName.size > 0;

  useEffect(() => {
    if (!enabled || !ready) return;
    let alive = true;
    let last = 0;
    const run = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < EVERY_MS - 1000) return;
      last = Date.now();
      try {
        const list = streamActive() ? [...currentVehicles().values()] : await fetchSnapshot();
        if (!alive) return;
        const d = directionDelays(list, uRef.current);
        setDelays(d.size ? d : null);
      } catch {
        /* bez sítě – zůstane poslední odhad */
      }
    };
    void run();
    const t = window.setInterval(run, EVERY_MS);
    const onVis = () => void run();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [enabled, ready]);

  return enabled ? delays : null;
}
