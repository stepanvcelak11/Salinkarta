"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { subscribeVehicles } from "@/lib/liveStore";
import type { StreamVehicle } from "@/lib/liveVehicles";
import { askNotify, notify, notifyPermission, unlockAudio } from "@/lib/notify";
import type { Settings } from "@/lib/settings";
import { formatClock } from "@/lib/time";
import { addLog, loadTrip, newTrip, saveTrip, tripToLog, type ActiveTrip } from "@/lib/trip";
import { tripState, type TripState } from "@/lib/tripLive";
import type { Connection, LatLon, Stop } from "@/lib/types";

const VEH: Record<string, string> = { tram: "Šalina", trolleybus: "Trolejbus", bus: "Autobus" };
const plural = (n: number, a: string, b: string, c: string) => (n === 1 ? a : n >= 2 && n <= 4 ? b : c);

/**
 * Probíhající cesta: hlídá odjezd („Vyraz teď“), přestupy a výstup (budík) podle živých poloh
 * vozů a jízdního řádu. Upozorňuje vibrací, zvukem a notifikací.
 */
export function useTrip(stops: Stop[], user: LatLon | null, alerts: Settings["alerts"]) {
  const [trip, setTrip] = useState<ActiveTrip | null>(null);
  const [state, setState] = useState<TripState | null>(null);
  const vehiclesRef = useRef<StreamVehicle[]>([]);
  const tripRef = useRef<ActiveTrip | null>(null);
  tripRef.current = trip;
  const userRef = useRef(user);
  userRef.current = user;
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;

  const uName = useMemo(() => {
    const m = new Map<number, string>();
    for (const s of stops) s.u?.forEach((u) => m.set(u, s.name));
    return m;
  }, [stops]);
  const uNameRef = useRef(uName);
  uNameRef.current = uName;

  useEffect(() => {
    setTrip(loadTrip());
    const onStorage = (e: StorageEvent) => e.key === "brnogo.trip.v1" && setTrip(loadTrip());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const persist = useCallback((t: ActiveTrip | null) => {
    saveTrip(t);
    setTrip(t);
  }, []);

  const finish = useCallback(
    (t: ActiveTrip, st: TripState | null) => {
      // do statistik jen cesta, která opravdu začala
      if (Date.now() >= t.connection.legs[0].departure - 60_000) {
        const late = st ? (st.arrival - t.connection.arrival) / 60_000 : 0;
        addLog(tripToLog(t, late));
      }
      persist(null);
      setState(null);
    },
    [persist],
  );

  const evaluate = useCallback(() => {
    const t = tripRef.current;
    if (!t) return;
    const now = Date.now();
    const st = tripState(t, vehiclesRef.current, uNameRef.current, now, userRef.current);
    setState(st);
    const told = new Set(t.told);
    let changed = st.learned.some((id, i) => id !== t.vehicleIds[i]);
    const tell = (key: string, title: string, body: string, strong = false) => {
      if (told.has(key)) return;
      told.add(key);
      changed = true;
      void notify(title, body, `trip-${key}`, { strong });
    };
    const a = alertsRef.current;
    const legs = t.connection.legs;
    const ph = st.phase;
    if (ph.kind === "go") {
      const l = legs[0];
      if (ph.leaveInMin <= a.leaveLeadMin && ph.depInMin > 0.3)
        tell("leave", `Vyraz teď! ${VEH[l.mode]} ${l.line}`, `Odjíždí v ${formatClock(now + ph.depInMin * 60_000)} z ${l.fromStopName}${l.fromPlatform?.code ? ` (nást. ${l.fromPlatform.code})` : ""}. Chůze ~${Math.max(1, Math.round(t.walkMin))} min.`, true);
    }
    if (ph.kind === "wait" && a.transfer && ph.depInMin <= 2 && ph.depInMin > 0) {
      const l = legs[ph.leg];
      tell(`wait${ph.leg}`, `Přestup: ${l.line} za ${Math.max(1, Math.round(ph.depInMin))} min`, `${l.fromStopName}${l.fromPlatform?.code ? `, nástupiště ${l.fromPlatform.code}` : ""} · směr ${l.headsign}`);
    }
    if (ph.kind === "ride" && a.alight) {
      const l = legs[ph.leg];
      const last = ph.leg === legs.length - 1;
      const soon = ph.toAlight !== null ? ph.toAlight === 1 : ph.arrInMin <= 1.5 && ph.arrInMin > -0.5;
      if (soon)
        tell(
          `alight${ph.leg}`,
          last ? `Příští zastávka: ${l.toStopName} – vystupuješ` : `Příští zastávka: ${l.toStopName} – přestup`,
          last ? (t.target ? `Pak pěšky do cíle ${t.target.name}${t.connection.walkToTargetMin ? ` (~${t.connection.walkToTargetMin} min)` : ""}.` : "Připrav se k výstupu.") : `Dál ${legs[ph.leg + 1].line} směr ${legs[ph.leg + 1].headsign} v ${formatClock(legs[ph.leg + 1].departure)}.`,
          true,
        );
    }
    if (st.transfer && a.transfer && (ph.kind === "ride" || ph.kind === "go")) {
      const n = legs[st.transfer.leg];
      if (st.transfer.marginMin < 0) {
        const m = Math.ceil(-st.transfer.marginMin);
        tell(`miss${st.transfer.leg}`, `Přestup na ${n.line} asi nestihneš`, `Chybí ~${m} ${plural(m, "minuta", "minuty", "minut")}. Otevři BrnoGo – ukážu náhradní spojení.`, true);
      } else if (st.transfer.marginMin < 1 && ph.kind === "ride") tell(`tight${st.transfer.leg}`, `Těsný přestup na ${n.line}`, `Na přestup budeš mít jen ~${Math.max(0, Math.round(st.transfer.marginMin + (n.transferWalkMin ?? 0)))} min – přeběhni.`);
    }
    // konec cesty: 3 min po příchodu do cíle
    if (ph.kind === "done" && now > st.arrival + 3 * 60_000) {
      finish(t, st);
      return;
    }
    if (changed) persist({ ...t, told: [...told], vehicleIds: st.learned.map((id, i) => id ?? t.vehicleIds[i] ?? null) });
  }, [finish, persist]);

  // živé polohy vozů + pravidelné vyhodnocení, dokud cesta běží
  const active = !!trip;
  useEffect(() => {
    if (!active) return;
    const unsub = subscribeVehicles((all) => {
      vehiclesRef.current = [...all.values()];
      evaluate();
    });
    evaluate();
    const timer = window.setInterval(evaluate, 4000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [active, evaluate]);

  // displej nechat svítit (volitelně) – telefon pak aplikaci neuspí a budík spolehlivě zazvoní
  useEffect(() => {
    if (!active || !alerts.keepAwake) return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const get = () => {
      if (document.visibilityState === "visible") nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    };
    get();
    document.addEventListener("visibilitychange", get);
    return () => {
      document.removeEventListener("visibilitychange", get);
      void lock?.release().catch(() => {});
    };
  }, [active, alerts.keepAwake]);

  const start = useCallback(
    (c: Connection, target: ActiveTrip["target"], walkMin: number) => {
      unlockAudio();
      if (notifyPermission() === "default") void askNotify();
      const t = newTrip(c, target, walkMin);
      persist(t);
      tripRef.current = t;
      evaluate();
    },
    [evaluate, persist],
  );

  const stop = useCallback(() => {
    const t = tripRef.current;
    if (t) finish(t, state);
  }, [finish, state]);

  const markBoarded = useCallback(
    (leg: number) => {
      const t = tripRef.current;
      if (!t || t.boarded.includes(leg)) return;
      persist({ ...t, boarded: [...t.boarded, leg] });
    },
    [persist],
  );

  return { trip, state, start, stop, markBoarded };
}

export type TripApi = ReturnType<typeof useTrip>;
