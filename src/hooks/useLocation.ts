"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { setMeHeading } from "@/lib/map/userMarker";
import { isEco, subscribeEco } from "@/lib/power";
import { GpsAverager, type GpsAverage } from "@/lib/gpsAverage";
import { SIMULATED_PLACES } from "@/lib/places";
import { recordFix } from "@/lib/motion";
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
export function useLocation(mode: "gps" | "simulated", simulatedPlaceId: string, opts: { precise?: boolean } = {}): LocationState {
  /** přesná GPS (víc baterie) – během hlídané cesty pořád, jinak jen chvíli po otevření */
  const preciseRef = useRef(!!opts.precise);
  preciseRef.current = !!opts.precise;
  const preciseKick = useRef<(() => void) | null>(null);
  useEffect(() => preciseKick.current?.(), [opts.precise]);
  const lastSet = useRef<{ lat: number; lon: number; acc: number; t: number } | null>(null);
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
    lastSet.current = null;
    const onPos = (pos: GeolocationPosition) => {
      if (!active) return;
      const c = pos.coords;
      // směr chůze/jízdy pro šipku mé polohy (jen když se opravdu hýbu)
      if (c.heading !== null && !Number.isNaN(c.heading) && (c.speed ?? 0) > 0.8) setMeHeading(c.heading);
      // stará poloha z mezipaměti do průměru nepatří
      const fresh = Date.now() - pos.timestamp < 30_000;
      if (fresh) recordFix(c.latitude, c.longitude, pos.timestamp, c.accuracy);
      const avg = fresh ? averager.current.add({ lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, t: pos.timestamp, speed: c.speed }) : null;
      // stejná poloha (do 3 m, stejná přesnost) nebo víc než 1× za s → nepřekreslovat celou aplikaci
      const nl = avg?.averaging ? avg.lat : c.latitude, nn = avg?.averaging ? avg.lon : c.longitude;
      const acc = Math.round(avg?.averaging ? avg.sigmaM * 2 : c.accuracy);
      const prev = lastSet.current, t = Date.now();
      if (prev) {
        const moved = Math.hypot((nn - prev.lon) * 72_900, (nl - prev.lat) * 111_320);
        if (t - prev.t < 1000 || (moved < 3 && Math.abs(acc - prev.acc) < 3 && t - prev.t < 20_000)) return;
      }
      lastSet.current = { lat: nl, lon: nn, acc, t };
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
    // rychlá první poloha (i z mezipaměti), pak průběžné sledování.
    // Přesná GPS jen 2 min po otevření (zpřesnění zastávky) a během hlídané cesty; jinak
    // úsporná (Wi-Fi/síť) – na výběr zastávky stačí. Skrytá aplikace GPS nepoužívá vůbec.
    navigator.geolocation.getCurrentPosition(onPos, onErr, { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 });
    let watchId: number | null = null;
    let high: boolean | null = null;
    let highUntil = Date.now() + 120_000;
    const wantHigh = () => preciseRef.current || (!isEco() && Date.now() < highUntil);
    const start = () => {
      const h = wantHigh();
      if (watchId !== null && h === high) return;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      high = h;
      watchId = navigator.geolocation.watchPosition(onPos, onErr, h ? { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 } : { enableHighAccuracy: false, maximumAge: 30_000, timeout: 30_000 });
    };
    const stop = () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      watchId = null;
      high = null;
    };
    start();
    const timer = window.setInterval(() => watchId !== null && start(), 15_000);
    const onVis = () => {
      if (document.visibilityState === "visible") {
        highUntil = Date.now() + 120_000;
        start();
      } else if (!preciseRef.current) stop();
    };
    document.addEventListener("visibilitychange", onVis);
    const unEco = subscribeEco(() => watchId !== null && start());
    preciseKick.current = () => watchId !== null && start();
    return () => {
      active = false;
      stop();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
      unEco();
      preciseKick.current = null;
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
