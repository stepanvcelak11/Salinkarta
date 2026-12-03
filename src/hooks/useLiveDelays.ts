"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { directionDelays } from "@/lib/liveDepartures";
import { subscribeVehicles } from "@/lib/liveStore";
import type { StreamVehicle } from "@/lib/liveVehicles";
import type { Stop } from "@/lib/types";

/**
 * Živá zpoždění podle linky a směru (medián vozů). Obnovuje se nejvýš jednou za 10 s,
 * ať se kvůli každé poloze nepřekresluje celá obrazovka. `null` = živá data nejsou.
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

  useEffect(() => {
    if (!enabled) return;
    let last = 0;
    let latest: Map<number, StreamVehicle> | null = null;
    let timer: number | null = null;
    const flush = () => {
      timer = null;
      last = Date.now();
      if (!latest) return;
      const d = directionDelays(latest.values(), uRef.current);
      setDelays(d.size ? d : null);
    };
    const unsub = subscribeVehicles((all) => {
      latest = all;
      if (timer !== null) return;
      timer = window.setTimeout(flush, Math.max(0, 10_000 - (Date.now() - last)));
    });
    return () => {
      unsub();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [enabled]);

  return enabled ? delays : null;
}
