"use client";

import { useCallback, useEffect, useState } from "react";
import { SIMULATED_PLACES } from "@/lib/places";
import type { LatLon } from "@/lib/types";

export type LocationStatus = "pending" | "ok" | "denied" | "unavailable" | "simulated";

export interface LocationState {
  position: LatLon | null;
  accuracyM: number | null;
  status: LocationStatus;
  label: string;
  retry: () => void;
}

/** GPS poloha (watchPosition) nebo simulovaná brněnská poloha. */
export function useLocation(mode: "gps" | "simulated", simulatedPlaceId: string): LocationState {
  const [position, setPosition] = useState<LatLon | null>(null);
  const [accuracyM, setAccuracy] = useState<number | null>(null);
  const [status, setStatus] = useState<LocationStatus>("pending");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (mode === "simulated") {
      const place = SIMULATED_PLACES.find((p) => p.id === simulatedPlaceId) ?? SIMULATED_PLACES[0];
      setPosition({ lat: place.lat, lon: place.lon });
      setAccuracy(null);
      setStatus("simulated");
      return;
    }
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setStatus("unavailable");
      return;
    }
    setStatus((s) => (s === "ok" ? s : "pending"));
    let active = true;
    const onPos = (pos: GeolocationPosition) => {
      if (!active) return;
      setPosition({ lat: pos.coords.latitude, lon: pos.coords.longitude });
      setAccuracy(Math.round(pos.coords.accuracy));
      setStatus("ok");
    };
    const onErr = (err: GeolocationPositionError) => {
      if (!active) return;
      setStatus((s) => (s === "ok" && err.code !== err.PERMISSION_DENIED ? s : err.code === err.PERMISSION_DENIED ? "denied" : "unavailable"));
    };
    // rychlá první poloha (i z mezipaměti), pak průběžné sledování
    navigator.geolocation.getCurrentPosition(onPos, onErr, { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 });
    const id = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 15_000, timeout: 20_000 });
    return () => {
      active = false;
      navigator.geolocation.clearWatch(id);
    };
  }, [mode, simulatedPlaceId, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  const label =
    status === "simulated"
      ? `Simulace: ${(SIMULATED_PLACES.find((p) => p.id === simulatedPlaceId) ?? SIMULATED_PLACES[0]).name}`
      : status === "ok"
        ? `GPS${accuracyM ? ` ±${accuracyM} m` : ""}`
        : status === "pending"
          ? "Zjišťuji polohu…"
          : status === "denied"
            ? "Poloha zamítnuta"
            : "Poloha nedostupná";

  return { position: mode === "simulated" || status === "ok" ? position : null, accuracyM, status, label, retry };
}
