"use client";

import { MoonStar, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { useLocation } from "@/hooks/useLocation";
import { useNow } from "@/hooks/useNow";
import { useSettings } from "@/hooks/useSettings";
import { haversine, walkMinutes } from "@/lib/geo";
import { nearestStops, primaryMode, rankStops, type RankedStop } from "@/lib/scoring";
import type { Destination } from "@/lib/settings";
import { formatClock, pragueMinutes } from "@/lib/time";
import { isNightTime, orderDestinations, dayPeriod } from "@/lib/timeContext";
import type { DisruptionsResponse, StopsResponse, Weather } from "@/lib/types";
import { BottomBar, type ToolSheet } from "./BottomBar";
import { DestinationGrid } from "./DestinationGrid";
import { DisruptionBanner } from "./DisruptionBanner";
import { ServiceWorkerRegister } from "./ServiceWorkerRegister";
import { StopHeader } from "./StopHeader";
import { WeatherBar } from "./WeatherBar";
import { ConnectionsSheet } from "./sheets/ConnectionsSheet";
import { DisruptionsSheet } from "./sheets/DisruptionsSheet";
import { LocationSheet } from "./sheets/LocationSheet";
import { NightSheet } from "./sheets/NightSheet";
import { ParkingSheet } from "./sheets/ParkingSheet";
import { RescueSheet } from "./sheets/RescueSheet";
import { SettingsSheet } from "./sheets/SettingsSheet";
import { TicketSheet } from "./sheets/TicketSheet";

type Sheet = ToolSheet | "connections" | "night" | "location" | "disruptions" | null;

export function BrnoGoApp() {
  const { settings, loaded, save, update } = useSettings();
  const now = useNow(15_000);
  const location = useLocation(settings.locationMode, settings.simulatedPlaceId);
  const stopsApi = useApi<StopsResponse>("/api/stops");
  const disruptionsApi = useApi<DisruptionsResponse>("/api/disruptions", 5 * 60_000);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [destination, setDestination] = useState<Destination | null>(null);
  const [sessionStopId, setSessionStopId] = useState<string | null>(null);
  const [connectionLines, setConnectionLines] = useState<string[]>([]);
  const [online, setOnline] = useState(true);

  const stops = useMemo(() => stopsApi.data?.stops ?? [], [stopsApi.data]);
  const lineModes = stopsApi.data?.lineModes ?? {};
  const manualStopId = sessionStopId ?? settings.manualStopId;
  const manualStop = manualStopId ? (stops.find((s) => s.id === manualStopId) ?? null) : null;
  const position = location.position ?? (manualStop ? { lat: manualStop.lat, lon: manualStop.lon } : null);
  const hasRealPosition = location.position !== null;

  // zkratky z manifestu (?action=night / ticket)
  useEffect(() => {
    const action = new URLSearchParams(window.location.search).get("action");
    if (action === "night") setSheet("night");
    if (action === "ticket") setSheet("ticket");
    const on = () => setOnline(navigator.onLine);
    on();
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);

  // GPS zamítnuta a není ručně vybraná zastávka → okamžitě nabídnout výběr
  const prompted = useRef(false);
  useEffect(() => {
    if (prompted.current || !loaded || stops.length === 0) return;
    if ((location.status === "denied" || location.status === "unavailable") && !manualStop) {
      prompted.current = true;
      setSheet("location");
    }
  }, [loaded, location.status, manualStop, stops.length]);

  const ranked: RankedStop[] = useMemo(() => {
    if (!position || stops.length === 0) return [];
    const r = rankStops(stops, position, { radiusM: settings.radiusM, weights: settings.weights, walkSpeedKmh: settings.walkSpeedKmh, detour: settings.detour });
    return r.length > 0 ? r : nearestStops(stops, position, 5, settings.walkSpeedKmh, settings.detour);
  }, [position, stops, settings.radiusM, settings.weights, settings.walkSpeedKmh, settings.detour]);

  const selected: RankedStop | null = useMemo(() => {
    if (manualStop) {
      const d = position ? haversine(position, manualStop) : 0;
      return { stop: manualStop, distanceM: d, effectiveM: d, walkMin: walkMinutes(d, settings.walkSpeedKmh, settings.detour), primaryMode: primaryMode(manualStop.modes) };
    }
    return ranked[0] ?? null;
  }, [manualStop, position, ranked, settings.walkSpeedKmh, settings.detour]);

  const alternatives = useMemo(() => {
    if (!selected || !position) return [];
    const others = ranked.filter((r) => r.stop.id !== selected.stop.id);
    if (others.length >= 4) return others.slice(0, 4);
    const extra = nearestStops(stops, position, 8, settings.walkSpeedKmh, settings.detour).filter((r) => r.stop.id !== selected.stop.id && !others.some((o) => o.stop.id === r.stop.id));
    return [...others, ...extra].slice(0, 4);
  }, [ranked, selected, position, stops, settings.walkSpeedKmh, settings.detour]);

  const weatherPoint = selected?.stop ?? position;
  const weatherApi = useApi<Weather>(weatherPoint ? `/api/weather?lat=${weatherPoint.lat.toFixed(3)}&lon=${weatherPoint.lon.toFixed(3)}` : null, 10 * 60_000);

  const minutesOfDay = pragueMinutes(now);
  const orderedDestinations = useMemo(() => orderDestinations(settings.destinations, minutesOfDay), [settings.destinations, minutesOfDay]);
  const period = dayPeriod(minutesOfDay);
  const promotedId = period === "morning" ? (orderedDestinations.find((d) => d.role === "work")?.id ?? null) : period === "afternoon" ? (orderedDestinations.find((d) => d.role === "home")?.id ?? null) : null;
  const home = settings.destinations.find((d) => d.role === "home") ?? null;
  const night = isNightTime(minutesOfDay);

  // linky relevantní pro uživatele: vybraná zastávka, okolí oblíbených cílů a právě zobrazené spoje
  const relevantLines = useMemo(() => {
    const set = new Set<string>(connectionLines);
    selected?.stop.lines.forEach((l) => set.add(l));
    for (const d of settings.destinations) for (const s of stops) if (haversine(s, d) <= 500) s.lines.forEach((l) => set.add(l));
    return set;
  }, [connectionLines, selected, settings.destinations, stops]);

  const relevantDisruptions = useMemo(() => (disruptionsApi.data?.items ?? []).filter((d) => d.lines.some((l) => relevantLines.has(l))), [disruptionsApi.data, relevantLines]);

  const closeSheet = useCallback(() => setSheet(null), []);
  const onLines = useCallback((lines: string[]) => setConnectionLines((prev) => (lines.every((l) => prev.includes(l)) ? prev : [...new Set([...prev, ...lines])])), []);

  const walkMin = hasRealPosition && selected ? selected.walkMin : 0;
  const locationProblem = location.status === "denied" || location.status === "unavailable";

  if (!loaded) {
    // čas i nastavení jsou známé až v prohlížeči – do té doby jednoduchý splash (bez hydratačních rozdílů)
    return (
      <div className="flex min-h-dvh items-center justify-center" aria-busy="true">
        <ServiceWorkerRegister />
        <span className="animate-pulse2 text-2xl font-black text-accent">BrnoGo</span>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-dvh max-w-xl pb-28">
      <ServiceWorkerRegister />
      <header className="sticky top-0 z-30 bg-bg/95 backdrop-blur pt-safe">
        <DisruptionBanner items={relevantDisruptions} onOpen={() => setSheet("disruptions")} />
        <div className="flex items-center justify-between gap-3 px-4">
          <WeatherBar weather={weatherApi.data} error={weatherApi.error} loading={weatherApi.loading} />
          <span className="flex shrink-0 items-center gap-2 text-sm font-bold tabular-nums">
            {!online && <WifiOff className="h-4 w-4 text-warn" aria-label="Offline" />}
            {formatClock(now)}
          </span>
        </div>
      </header>

      <main className="space-y-4 px-4 pt-2">
        <StopHeader
          selected={selected}
          alternatives={alternatives}
          isManual={!!manualStop}
          hasPosition={hasRealPosition}
          locationLabel={manualStop && !hasRealPosition ? "Zastávka vybrána ručně" : location.label}
          locationProblem={locationProblem && !manualStop}
          loading={stopsApi.loading || location.status === "pending"}
          lineModes={lineModes}
          onSelect={(id) => setSessionStopId(id)}
          onAuto={() => {
            setSessionStopId(null);
            if (settings.manualStopId) update({ manualStopId: null });
          }}
          onLocationClick={() => setSheet("location")}
        />

        {stopsApi.error && !stopsApi.data && (
          <div className="card p-4 text-sm">
            <p className="font-semibold">Zastávky se nepodařilo načíst.</p>
            <p className="mt-1 text-muted">{stopsApi.error}</p>
            <button type="button" className="btn-soft mt-3" onClick={stopsApi.reload}>
              Zkusit znovu
            </button>
          </div>
        )}

        <DestinationGrid
          destinations={orderedDestinations}
          promotedId={promotedId}
          disabled={!selected}
          onPick={(d) => {
            setDestination(d);
            setSheet("connections");
          }}
        />

        <button
          type="button"
          onClick={() => setSheet("night")}
          disabled={!home}
          className={`btn min-h-16 w-full text-lg ${night ? "bg-night text-white shadow-card ring-2 ring-accent/60" : "card text-ink"}`}
        >
          <MoonStar className={`h-6 w-6 ${night ? "text-yellow-300" : "text-night dark:text-white"}`} />
          Poslední rozjezd domů
        </button>
      </main>

      <BottomBar onOpen={(s) => setSheet(s)} />

      <ConnectionsSheet
        open={sheet === "connections"}
        onClose={closeSheet}
        destination={destination}
        stop={selected?.stop ?? null}
        user={location.position}
        walkMin={walkMin}
        now={now}
        walkSpeedKmh={settings.walkSpeedKmh}
        detour={settings.detour}
        onLines={onLines}
      />
      <NightSheet open={sheet === "night"} onClose={closeSheet} home={home} position={position} stopId={selected?.stop.id ?? null} now={now} walkSpeedKmh={settings.walkSpeedKmh} detour={settings.detour} />
      <ParkingSheet open={sheet === "parking"} onClose={closeSheet} position={position} now={now} />
      <RescueSheet open={sheet === "rescue"} onClose={closeSheet} position={position} walkSpeedKmh={settings.walkSpeedKmh} detour={settings.detour} />
      <TicketSheet open={sheet === "ticket"} onClose={closeSheet} />
      <SettingsSheet open={sheet === "settings"} onClose={closeSheet} settings={settings} onSave={save} stops={stops} position={location.position} />
      <DisruptionsSheet open={sheet === "disruptions"} onClose={closeSheet} items={relevantDisruptions} lineModes={lineModes} />
      <LocationSheet
        open={sheet === "location"}
        onClose={closeSheet}
        stops={stops}
        gpsDenied={location.status === "denied"}
        onUseGps={() => {
          setSessionStopId(null);
          update({ locationMode: "gps", manualStopId: null });
          location.retry();
          closeSheet();
        }}
        onSimulate={(id) => {
          setSessionStopId(null);
          update({ locationMode: "simulated", simulatedPlaceId: id, manualStopId: null });
          closeSheet();
        }}
        onPickStop={(id) => {
          setSessionStopId(null);
          update({ manualStopId: id });
          closeSheet();
        }}
      />
    </div>
  );
}
