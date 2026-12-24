"use client";

import { useEffect, useRef, useState } from "react";
import { haversine } from "@/lib/geo";
import type { LatLon } from "@/lib/types";

/** Je poloha uvnitř budovy? Přepočítá se, až se poloha posune o víc než ~8 m. */
export function useIndoors(position: LatLon | null): boolean | null {
  const [indoors, setIndoors] = useState<boolean | null>(null);
  const last = useRef<LatLon | null>(null);
  const req = useRef(0);
  useEffect(() => {
    if (!position) {
      last.current = null;
      setIndoors(null);
      return;
    }
    if (last.current && haversine(last.current, position) < 8) return;
    last.current = position;
    const id = ++req.current;
    // starší dotaz (poloha se mezitím posunula) výsledek nepřepíše
    // obrysy budov (dekodér dlaždic) až když je poloha – úvodní obrazovka se načte rychleji
    void import("@/lib/buildings").then((m) => m.insideBuilding(position)).catch(() => null).then((v) => id === req.current && setIndoors(v));
  }, [position]);
  return indoors;
}
