"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { setMeHeading } from "@/lib/map/userMarker";
import { GpsAverager, type GpsAverage } from "@/lib/gpsAverage";
import { SIMULATED_PLACES } from "@/lib/places";
import type { LatLon } from "@/lib/types";

export type LocationStatus = "pending" | "ok" | "denied" | "unavailable" | "simulated";

export interface LocationState {
  position: LatLon | null;
  accuracyM: number | null;
  /** zpřesnění průměrováním (když stojíš na místě) */
  refined: GpsAverage | null;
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
  const [refined, setRefined] = useState<GpsAverage | null>(null);
  const averager = useRef(new GpsAverager());

  useEffect(() => {
    if (mode === "simulated") {
      const place = SIMULATED_PLACES.find((p) => p.id === simulatedPlaceId) ?? SIMULATED_PLACES[0];
      setPosition({ lat: place.lat, lon: place.lon });
      setAccuracy(null);
      setRefined(null);
      setStatus("simulated");
      return;
    }
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setStatus("unavailable");
      return;
    }
    setStatus((s) => (s === "ok" ? s : "pending"));
    let active = true;
    averager.current.reset();
    const onPos = (pos: GeolocationPosition) => {
      if (!active) return;
      const c = pos.coords;
      // směr chůze/jízdy pro šipku mé polohy (jen když se opravdu hýbu)
      if (c.heading !== null && !Number.isNaN(c.heading) && (c.speed ?? 0) > 0.8) setMeHeading(c.heading);
      // stará poloha z mezipaměti do průměru nepatří
      const fresh = Date.now() - pos.timestamp < 30_000;
      const avg = fresh ? averager.current.add({ lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, t: pos.timestamp, speed: c.speed }) : null;
      if (avg?.averaging) {
        setPosition({ lat: avg.lat, lon: avg.lon });
        setAccuracy(Math.max(1, Math.round(avg.sigmaM * 2)));
        setRefined(avg);
      } else {
        setPosition({ lat: c.latitude, lon: c.longitude });
        setAccuracy(Math.round(c.accuracy));
        setRefined(null);
      }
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
        ? refined
          ? `GPS zpřesněno ±${accuracyM} m · ${refined.n} měření`
          : `GPS${accuracyM ? ` ±${accuracyM} m` : ""}`
        : status === "pending"
          ? "Zjišťuji polohu…"
          : status === "denied"
            ? "Poloha zamítnuta"
            : "Poloha nedostupná";

  return { position: mode === "simulated" || status === "ok" ? position : null, accuracyM, refined: status === "ok" ? refined : null, status, label, retry };
}
