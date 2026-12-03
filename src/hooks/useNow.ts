"use client";

import { useEffect, useState } from "react";

/** Aktuální čas obnovovaný v intervalu (a po návratu do aplikace). */
export function useNow(intervalMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    // skrytá aplikace nepřekresluje (po návratu se čas hned doplní)
    const id = window.setInterval(() => document.visibilityState === "visible" && tick(), intervalMs);
    const onVis = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [intervalMs]);
  return now;
}
