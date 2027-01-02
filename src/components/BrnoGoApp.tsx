"use client";

import { AT_STOP_M } from "@/lib/catch";
import { ChevronLeft, ChevronRight, Map as MapIcon, MoonStar, Search, SlidersHorizontal, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApi } from "@/hooks/useApi";
import { useIndoors } from "@/hooks/useIndoors";
import { stopsOfPlaceAt } from "@/lib/placeStops";
import { useLocation } from "@/hooks/useLocation";
import { useNow } from "@/hooks/useNow";
import { setEcoPref } from "@/lib/power";
import { useMyPlaces } from "@/hooks/useMyPlaces";
import { useSettings } from "@/hooks/useSettings";
import { decodePlaces } from "@/lib/share";
import type { Amenity, LatLon, Stop } from "@/lib/types";
import { stopChances } from "@/lib/gpsAverage";
import type { PlatformsResponse } from "@/app/api/platforms/route";
import { haversine, walkMinutes } from "@/lib/geo";
import { nearestStops, primaryMode, rankStops, type RankedStop } from "@/lib/scoring";
import { DOCK_MAX, resolveMe, type Destination } from "@/lib/settings";
import { pragueMinutes } from "@/lib/time";
import { isNightTime } from "@/lib/timeContext";
import { logPick, smartOrder } from "@/lib/habits";
import { setMeLook } from "@/lib/map/userMarker";
import { applyAppearance } from "@/lib/appearance";
import { decodeBackup } from "@/lib/backup";
import { useTrip } from "@/hooks/useTrip";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { prefetchOffline, prefetchTiles } from "@/lib/offline/lazy";
import { rememberedWalk } from "@/lib/walkMemory";
import { setStopNames } from "@/lib/stopNames";
import type { DisruptionsResponse, StopsResponse, Weather } from "@/lib/types";
import { BottomBar, type ToolSheet } from "./BottomBar";
import { MapPrefsContext } from "./MapPrefs";
import { DestinationGrid } from "./DestinationGrid";
import { NextDepartures } from "./NextDepartures";
import { useLiveDelays } from "@/hooks/useLiveDelays";
import { DisruptionBanner } from "./DisruptionBanner";
import { HomeNotices } from "./HomeNotices";
import { ImportView } from "./PlacesShare";
import { BottomSheet } from "./BottomSheet";
import { ServiceWorkerRegister } from "./ServiceWorkerRegister";
import { Splash } from "./Splash";
import { StopHeader } from "./StopHeader";
import { WeatherBar } from "./WeatherBar";
import { ConnectionsSheet } from "./sheets/ConnectionsSheet";
import { DeparturesSheet } from "./sheets/DeparturesSheet";
import { DisruptionsSheet } from "./sheets/DisruptionsSheet";
import { SearchSheet } from "./sheets/SearchSheet";
import { Brno3DSheet } from "./sheets/Brno3DSheet";
import { TrafficSheet } from "./sheets/TrafficSheet";
import { LocationSheet } from "./sheets/LocationSheet";
import { NightSheet } from "./sheets/NightSheet";
import { ParkingSheet } from "./sheets/ParkingSheet";
import { RescueSheet } from "./sheets/RescueSheet";
import { SettingsSheet } from "./sheets/SettingsSheet";
import { TicketSheet } from "./sheets/TicketSheet";
import { StatsSheet } from "./sheets/StatsSheet";
import { HomeStatsCard } from "./HomeStatsCard";
import { Onboarding } from "./Onboarding";
import type { PickedPlace } from "./PlacePicker";
import { DepartureBoard } from "./DepartureBoard";
import dynamic from "next/dynamic";
import { TripBanner, TripSheet } from "./sheets/TripSheet";
import { useMoving } from "@/hooks/useMoving";
import { setHereStop } from "@/lib/motion";

const TramSimulator = dynamic(() => import("./TramSimulator").then((m) => m.TramSimulator), { ssr: false });
const HomeMap = dynamic(() => import("./HomeMap").then((m) => m.HomeMap), { ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-card-2" /> });

type Sheet = ToolSheet | "connections" | "night" | "location" | "disruptions" | "search" | "searchMap" | "brno3d" | "sim" | "departures" | "import" | "trip" | null;

/**
 * Vykreslit do <body>: panel s kartami nad mapou je posunutý (transform), takže „fixed“ prvky
 * uvnitř (lišta, tabule) by se posouvaly s ním a mohly skončit mimo obrazovku.
 */
function ToBody({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.body), []);
  return el ? createPortal(children, el) : null;
}

export function BrnoGoApp() {
  const { settings, loaded, save, update } = useSettings();
  const mine = useMyPlaces();
  const [incoming, setIncoming] = useState<Amenity[] | null>(null);
  const now = useNow(15_000);
  const mapPrefs = useMemo(
    () => ({ liveVehicles: settings.liveVehicles, reachMap: settings.reachMap, walkSpeedKmh: settings.walkSpeedKmh, detour: settings.detour, accessible: settings.accessible, learnDelays: settings.learnDelays }),
    [settings.liveVehicles, settings.reachMap, settings.walkSpeedKmh, settings.detour, settings.accessible, settings.learnDelays],
  );
  // přesná GPS během hlídané cesty (stav cesty se zjistí až níž – předává se přes stav)
  const [tripRunning, setTripRunning] = useState(false);
  const location = useLocation(settings.locationMode, settings.simulatedPlaceId, { precise: tripRunning });
  // vzhled z nastavení (motiv, barva, písmo)
  useEffect(() => {
    if (loaded) applyAppearance(settings.appearance);
  }, [loaded, settings.appearance]);
  // vzhled mé polohy na mapách
  useEffect(() => {
    if (loaded) setMeLook(resolveMe(settings.me));
  }, [loaded, settings.me]);
  useEffect(() => {
    if (loaded) setEcoPref(settings.eco);
  }, [loaded, settings.eco]);
  const stopsApi = useApi<StopsResponse>("/api/stops");
  const platformsApi = useApi<PlatformsResponse>("/api/platforms");
  const disruptionsApi = useApi<DisruptionsResponse>("/api/disruptions", 5 * 60_000);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [destination, setDestination] = useState<Destination | null>(null);
  const [sessionStopId, setSessionStopId] = useState<string | null>(null);
  const [connectionLines, setConnectionLines] = useState<string[]>([]);
  const [online, setOnline] = useState(true);
  const [settingsFocus, setSettingsFocus] = useState<string | null>(null);
  const [board, setBoard] = useState<Stop | null>(null);
  /** cíl z klepnutí do mapy na úvodní obrazovce */
  const [searchTo, setSearchTo] = useState<PickedPlace | null>(null);
  useEffect(() => {
    if (sheet !== "search") setSearchTo(null);
  }, [sheet]);
  // tablet / počítač a telefon na šířku: karty vlevo, mapa vpravo; v telefonu na výšku mapa jen v rozložení „Mapa“
  const wide = useMediaQuery("(min-width: 1024px), (orientation: landscape) and (min-width: 560px) and (max-height: 600px)");
  // telefon na šířku: málo místa na výšku – nižší lišta nástrojů
  const shortScreen = useMediaQuery("(max-height: 600px)");
  // vedle mapy jde panel s kartami odsunout – celá obrazovka pro mapu (jízda s vozem, 3D)
  const [panelHidden, setPanelHidden] = useState(false);
  const sideHidden = wide && panelHidden;
  // nová Autoškola šaliny: jednou ji přidej do spodní lišty, je-li v ní místo
  useEffect(() => {
    if (!loaded || settings.simDock) return;
    const room = settings.dock.length < DOCK_MAX && !settings.dock.includes("sim");
    update({ simDock: true, ...(room ? { dock: [...settings.dock, "sim"] } : {}) });
  }, [loaded, settings.simDock, settings.dock, update]);
  const mapHome = wide || settings.layout === "map";
  // panel přes mapu jde stáhnout dolů – víc mapy, nahoře zůstane jen kousek
  const [lowPanel, setLowPanel] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const sheetMode = mapHome && !wide;
  useEffect(() => {
    const el = panelRef.current;
    if (!sheetMode || !el) return;
    let y0: number | null = null;
    let dy = 0;
    let v = 0;
    let t = 0;
    const low = () => el.dataset.low === "1";
    const start = (e: TouchEvent) => {
      // táhnout jde jen, když je panel odscrollovaný úplně nahoru
      y0 = window.scrollY <= 2 ? e.touches[0].clientY : null;
      dy = 0;
      v = 0;
      t = performance.now();
    };
    const move = (e: TouchEvent) => {
      if (y0 === null) return;
      const ny = e.touches[0].clientY - y0;
      const now = performance.now();
      v = 0.7 * v + 0.3 * ((ny - dy) / Math.max(1, now - t));
      t = now;
      dy = ny;
      // správným směrem 1:1, opačným jen s odporem (gumička)
      // tažení nahoru u vytaženého panelu = běžné posouvání obsahu
      if (!low() && dy <= 0) return;
      const pull = low() ? (dy < 0 ? dy : Math.sqrt(dy) * 2) : dy;
      e.preventDefault();
      el.style.transition = "none";
      el.style.transform = `translateY(calc(var(--low) + ${pull}px))`;
    };
    const end = () => {
      if (y0 === null) return;
      y0 = null;
      el.style.transition = "";
      el.style.transform = "";
      // stačí i rychlé švihnutí
      if (!low() && (dy > 60 || (v > 0.5 && dy > 15))) setLowPanel(true);
      else if (low() && (dy < -40 || (v < -0.5 && dy < -12))) setLowPanel(false);
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [sheetMode, loaded]);
  // s mapou nahoře: nejdřív zastávka a moje cíle, pod nimi hledání a úplně dole mimořádnosti
  const homeBlocks = mapHome
    ? [...settings.home.blocks.filter((b) => b !== "search" && b !== "alerts"), ...(["search", "alerts"] as const).filter((b) => settings.home.blocks.includes(b))]
    : settings.home.blocks;

  const stops = useMemo(() => stopsApi.data?.stops ?? [], [stopsApi.data]);
  const liveDelays = useLiveDelays(stops);
  useEffect(() => setStopNames(stops), [stops]);
  // odjezdová tabule z odkazu (?tabule=zastávka) – např. tablet na zdi
  const boardLink = useRef(false);
  useEffect(() => {
    if (boardLink.current || !stops.length) return;
    boardLink.current = true;
    const id = new URLSearchParams(window.location.search).get("tabule");
    const st = id ? stops.find((x) => x.id === id) : null;
    if (st) setBoard(st);
  }, [stops]);
  const lineModes = stopsApi.data?.lineModes ?? {};
  const manualStopId = sessionStopId ?? settings.manualStopId;
  const manualStop = manualStopId ? (stops.find((s) => s.id === manualStopId) ?? null) : null;
  const position = location.position ?? (manualStop ? { lat: manualStop.lat, lon: manualStop.lon } : null);
  const hasRealPosition = location.position !== null;
  /** poloha uvnitř domu? (obrysy budov z mapy) – na zastávce ani na chodníku uvnitř být nemůžeš */
  const indoors = useIndoors(hasRealPosition ? location.position : null);
  /** uvnitř a u svého místa (domov, práce…) – tam jsi doma, ne na vedlejší zastávce */
  const atOwnPlace = indoors === true && !!location.position && settings.destinations.some((d) => haversine(d, location.position!) <= 80);
  // jsi u uloženého místa se zastávkami (Domov: šalina i autobus) → start ze všech jeho zastávek
  const hereStopsKey = stopsOfPlaceAt(settings.destinations, location.position).join(",");
  const hereStops = useMemo(() => (hereStopsKey ? hereStopsKey.split(",") : []), [hereStopsKey]);
  // stojíš u zastávky (stejný výpočet jako „Stojíš tady · jistota“) – předá se hlídané cestě
  const [tripAtStop, setTripAtStop] = useState<{ id: string; name: string } | null>(null);
  const tripApi = useTrip(stops, location.position, settings.alerts, { walkSpeedKmh: settings.walkSpeedKmh, detour: settings.detour, exitBufferMin: settings.exitBufferMin, indoors, atOwnPlace, atStopId: tripAtStop?.id ?? null, atStopName: tripAtStop?.name ?? null });
  useEffect(() => setTripRunning(!!tripApi.trip), [tripApi.trip]);

  // zkratky z manifestu (?action=night / ticket)
  useEffect(() => {
    const action = new URLSearchParams(window.location.search).get("action");
    if (action === "night") setSheet("night");
    if (action === "ticket") setSheet("ticket");
    if (action === "search") setSheet("search");
    if (action === "trip") setSheet("trip");
    // sdílená místa z odkazu / QR kódu (?mista=…)
    const shared = new URLSearchParams(window.location.search).get("mista");
    if (shared) {
      const places = decodePlaces(shared);
      if (places?.length) {
        setIncoming(places);
        setSheet("import");
      }
      const url = new URL(window.location.href);
      url.searchParams.delete("mista");
      window.history.replaceState(null, "", url.toString());
    }
    const on = () => setOnline(navigator.onLine);
    on();
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);

  // zástupce na ploše (?jet=cíl) a přenos nastavení (?nastaveni=…) – až po načtení nastavení
  const linkHandled = useRef(false);
  useEffect(() => {
    if (!loaded || linkHandled.current) return;
    linkHandled.current = true;
    const q = new URLSearchParams(window.location.search);
    const url = new URL(window.location.href);
    const jet = q.get("jet");
    if (jet) {
      const lat = Number(q.get("lat")), lon = Number(q.get("lon"));
      const d =
        settings.destinations.find((x) => x.id === jet) ??
        settings.destinations.find((x) => x.role === jet) ??
        (Number.isFinite(lat) && Number.isFinite(lon) && lat && lon
          ? { id: `jet-${jet}`, label: q.get("n") ?? "Cíl", icon: "star" as const, role: "other" as const, placeName: q.get("m") ?? q.get("n") ?? "Cíl", lat, lon, priority: 99, stops: [], when: [] }
          : null);
      if (d) {
        setDestination(d);
        setSheet("connections");
      }
      ["jet", "n", "lat", "lon", "m"].forEach((k) => url.searchParams.delete(k));
    }
    const code = q.get("nastaveni");
    if (code) {
      url.searchParams.delete("nastaveni");
      const b = decodeBackup(code);
      if (b && window.confirm(`Načíst nastavení BrnoGo z odkazu? Přepíše se to současné (${b.settings.destinations.length} cílů${b.places.length ? ` + ${b.places.length} vlastních míst` : ""}).`)) {
        save(b.settings);
        if (b.places.length) mine.addMany(b.places);
      }
    }
    if (jet || code) window.history.replaceState(null, "", url.toString());
  }, [loaded, settings.destinations, save, mine]);

  // jízdní řád do telefonu (na pozadí, když je signál) – hledání spojů pak jde i offline
  useEffect(() => {
    if (!loaded) return;
    const t = window.setTimeout(() => {
      if (navigator.onLine === false) return;
      void prefetchOffline().then(() => prefetchTiles([...(location.position ? [location.position] : []), ...settings.destinations]));
      // kód map a 3D si stáhni dopředu (service worker ho uloží) – bez signálu by mapa nešla otevřít
      void Promise.all([
        import("./RouteMap"),
        import("./VectorMap"),
        import("./MapPicker"),
        import("./PlatformMap"),
        import("./Map3D"),
        import("@/lib/map/vehicles3d"),
        import("@/lib/liveStore").then((m) => m.loadScheduleCode()),
        import("@/lib/map/geometry").then((m) => m.loadLocalGeometry()),
        import("@/lib/map/runtime").then((m) => m.loadMapLib()),
        fetch("/map/linky.json"),
        fetch("/map/pohyb.json"),
      ]).catch(() => {});
    }, 6000);
    return () => window.clearTimeout(t);
    // jednou po startu (poloha a cíle z té chvíle stačí)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // GPS zamítnuta a není ručně vybraná zastávka → okamžitě nabídnout výběr
  const prompted = useRef(false);
  useEffect(() => {
    if (prompted.current || !loaded || stops.length === 0 || !settings.onboarded) return;
    if ((location.status === "denied" || location.status === "unavailable") && !manualStop) {
      prompted.current = true;
      setSheet("location");
    }
  }, [loaded, location.status, manualStop, stops.length, settings.onboarded]);

  const ranked: RankedStop[] = useMemo(() => {
    if (!position || stops.length === 0) return [];
    const r = rankStops(stops, position, { radiusM: settings.radiusM, weights: settings.weights, walkSpeedKmh: settings.walkSpeedKmh, detour: settings.detour });
    return r.length > 0 ? r : nearestStops(stops, position, 5, settings.walkSpeedKmh, settings.detour);
  }, [position, stops, settings.radiusM, settings.weights, settings.walkSpeedKmh, settings.detour]);

  /**
   * U které zastávky právě stojím: Gaussova pravděpodobnost podle vzdálenosti k nástupištím
   * a střední chyby polohy (zpřesněné průměrováním GPS). V centru, kde je víc zastávek
   * blízko u sebe, rozhodne až dostatečně přesná poloha.
   */
  const atStop = useMemo(() => {
    if (!hasRealPosition || !location.position || !location.accuracyM || stops.length === 0) return null;
    const sigma = location.refined ? location.refined.sigmaM : location.accuracyM / 2;
    const byStop = new Map<string, LatLon[]>();
    for (const p of platformsApi.data?.platforms ?? []) {
      const arr = byStop.get(p.stopId) ?? [];
      arr.push(p);
      byStop.set(p.stopId, arr);
    }
    const near = stops.filter((s) => haversine(s, location.position!) <= 400);
    const chances = stopChances(
      near.map((s) => ({ item: s, points: byStop.get(s.id) ?? [s] })),
      location.position,
      sigma,
    );
    const top = chances[0];
    if (!top || atOwnPlace) return null;
    // GPS ukazuje dovnitř domu, ale kousek je zastávka: uvnitř stát nemůžeš, odrazy od fasád
    // polohu posunou – nejspíš čekáš venku na zastávce (doma/v práci se tohle nepoužije)
    if (indoors === true && top.distanceM <= Math.min(80, Math.max(45, location.accuracyM))) return { stop: top.item, p: top.p, distanceM: 0 };
    return top.p >= 0.7 && top.distanceM <= 45 ? { stop: top.item, p: top.p, distanceM: top.distanceM } : null;
  }, [hasRealPosition, location.position, location.accuracyM, location.refined, stops, platformsApi.data, indoors, atOwnPlace]);

  const atStopKey = atStop && !manualStop ? atStop.stop.id : null;
  useEffect(() => {
    const h = atStop && !manualStop ? { id: atStop.stop.id, name: atStop.stop.name } : null;
    setTripAtStop(h);
    setHereStop(h);
  }, [atStopKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected: RankedStop | null = useMemo(() => {
    if (!manualStop && atStop) {
      const d = atStop.distanceM;
      return ranked.find((r) => r.stop.id === atStop.stop.id) ?? { stop: atStop.stop, distanceM: d, effectiveM: d, walkMin: walkMinutes(d, settings.walkSpeedKmh, settings.detour), primaryMode: primaryMode(atStop.stop.modes) };
    }
    if (manualStop) {
      const d = position ? haversine(position, manualStop) : 0;
      return { stop: manualStop, distanceM: d, effectiveM: d, walkMin: walkMinutes(d, settings.walkSpeedKmh, settings.detour), primaryMode: primaryMode(manualStop.modes) };
    }
    return ranked[0] ?? null;
  }, [manualStop, atStop, position, ranked, settings.walkSpeedKmh, settings.detour]);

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
  // pořadí cílů: vlastní časy u cílů > naučené návyky > ráno práce / odpoledne domů
  const smart = useMemo(() => smartOrder(settings.destinations, now, settings.smartOrder), [settings.destinations, now, settings.smartOrder]);
  const orderedDestinations = smart.ordered;
  const promotedId = smart.promotedId;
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
  const activeDisruptions = useMemo(() => relevantDisruptions.filter((d) => !d.upcoming), [relevantDisruptions]);
  const upcomingDisruptions = useMemo(() => relevantDisruptions.filter((d) => d.upcoming), [relevantDisruptions]);

  const closeSheet = useCallback(() => setSheet(null), []);
  const onLines = useCallback((lines: string[]) => setConnectionLines((prev) => (lines.every((l) => prev.includes(l)) ? prev : [...new Set([...prev, ...lines])])), []);

  const moving = useMoving();
  // odhad času na zastávku: chůze + volitelná rezerva na cestu z budovy
  // bez přesné polohy (doma v budově, ručně vybraná zastávka) se použije zapamatovaná chůze
  // stojíš přímo u zastávky (podle GPS) → chůze 0, žádná rezerva z budovy („Je tu za 3 min“ místo „Vyraz“)
  // (doma uvnitř u zastávky pod okny ale ne – tam opravdu ještě musíš vyjít)
  const atSelectedStop = hasRealPosition && !!selected && !atOwnPlace && ((atStop?.stop.id === selected.stop.id && atStop.distanceM === 0) || selected.distanceM <= AT_STOP_M);
  // venku na chodníku (podle obrysů domů) nebo už jdeš (GPS se hýbe) – rezerva na cestu z budovy neplatí
  const exitBuffer = indoors === false || moving ? 0 : settings.exitBufferMin;
  const walkMin = atSelectedStop ? 0 : (hasRealPosition && selected ? selected.walkMin : (rememberedWalk(selected?.stop.id) ?? 0)) + exitBuffer;
  const locationProblem = location.status === "denied" || location.status === "unavailable";

  // úvodní obrazovka s projíždějící šalinou/trolejbusem/autobusem – vždy na stejném místě stromu,
  // aby se při načtení nastavení nespustila znovu; zmizí, až je appka připravená (1,2–3 s)
  const splash = <Splash key="splash" ready={loaded && !stopsApi.loading} />;

  if (!loaded) {
    // čas i nastavení jsou známé až v prohlížeči – do té doby jen úvodní obrazovka (bez hydratačních rozdílů)
    return (
      <>
        {splash}
        <div className="min-h-dvh" aria-busy="true">
          <ServiceWorkerRegister />
        </div>
      </>
    );
  }


  return (
    <MapPrefsContext.Provider value={mapPrefs}>
    {splash}
    {!settings.onboarded && !board && <Onboarding settings={settings} stops={stops} position={location.position} onDone={save} />}
    <div className={wide ? "flex" : ""}>
    {mapHome && (
      <div className={wide ? "sticky top-0 order-2 h-dvh min-w-0 flex-1 pr-[env(safe-area-inset-right)]" : "fixed inset-x-0 top-0 z-0 h-dvh touch-none"}>
        <HomeMap
          className="h-full"
          center={position ?? selected?.stop ?? { lat: 49.1951, lon: 16.6068 }}
          user={location.position}
          stops={stops}
          destinations={settings.destinations}
          stop={selected?.stop ?? null}
          onDestination={(d) => {
            logPick(d.id);
            setDestination(d);
            setSheet("connections");
          }}
          delays={liveDelays}
          now={now}
          lineModes={lineModes}
          onBoard={(s) => setBoard(s)}
          onPeek={() => !wide && setLowPanel(true)}
          bottomInset={wide ? 0 : lowPanel ? 184 : Math.round(window.innerHeight * 0.54)}
          onPickPlace={(p) => {
            setSearchTo(p);
            setSheet("search");
          }}
          top={
            <div className="flex h-8 w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full bg-card/95 px-1 shadow-card backdrop-blur">
              {!online && (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-warn px-2 py-0.5 text-[11px] font-bold text-white" aria-label="Offline">
                  <WifiOff className="h-3 w-3" />
                </span>
              )}
              <div className="min-w-0">
                <WeatherBar compact weather={weatherApi.data} error={weatherApi.error} loading={weatherApi.loading} />
              </div>
            </div>
          }
        />
      </div>
    )}
    {wide && (
      <button
        type="button"
        onClick={() => setPanelHidden((h) => !h)}
        aria-label={sideHidden ? "Ukázat panel s kartami" : "Odsunout panel – víc místa pro mapu"}
        aria-expanded={!sideHidden}
        className="fixed top-1/2 z-40 flex h-16 w-7 -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-line/70 bg-card/95 text-muted shadow-card backdrop-blur active:scale-95"
        style={{ left: sideHidden ? "env(safe-area-inset-left)" : "min(36rem, 46vw)" }}
      >
        {sideHidden ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
      </button>
    )}
    <div
      ref={panelRef}
      data-low={sheetMode && lowPanel ? "1" : "0"}
      className={`min-h-dvh pb-32 ${
        wide
          ? `order-1 w-[min(36rem,46vw)] shrink-0 border-r border-line/60 pl-[env(safe-area-inset-left)] ${sideHidden ? "hidden" : ""}`
          : mapHome
            ? `relative z-10 mx-auto mt-[46dvh] max-w-xl rounded-t-3xl bg-bg shadow-sheet transition-transform duration-[480ms] ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform [transform:translateY(var(--low))] ${lowPanel ? "[--low:calc(54dvh-11.5rem)]" : "[--low:0px]"}`
            : "mx-auto max-w-xl"
      }`}
    >
      <ServiceWorkerRegister />
      {!wide && mapHome && (
        <button
          type="button"
          onClick={() => {
            if (lowPanel) return setLowPanel(false);
            window.scrollTo({ top: window.scrollY > 40 ? 0 : window.innerHeight * 0.42, behavior: "smooth" });
          }}
          className="flex w-full justify-center rounded-t-3xl bg-bg pb-1 pt-2.5"
          aria-label={lowPanel ? "Vytáhnout panel nahoru" : "Přepnout mezi mapou a kartami (stažením dolů ukážeš víc mapy)"}
        >
          <span className="h-1.5 w-10 rounded-full bg-line" />
        </button>
      )}
      {!mapHome && <header className="sticky top-0 z-30 border-b border-line/50 bg-bg pt-safe">
        {/* jen počasí (bez pozdravu a hodin – čas ukazuje telefon) */}
        <div className="flex items-center gap-2 px-4 pb-2.5 pt-2.5">
          {!online && (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-warn/15 px-2.5 py-1 text-xs font-bold text-warn">
              <WifiOff className="h-3.5 w-3.5" /> Offline · jízdní řád v telefonu
            </span>
          )}
          <div className="min-w-0 flex-1">
            <WeatherBar weather={weatherApi.data} error={weatherApi.error} loading={weatherApi.loading} />
          </div>
        </div>
      </header>}

      <main className="stagger space-y-4 px-4 pt-3">
        {tripApi.trip && <TripBanner trip={tripApi.trip} state={tripApi.state} onOpen={() => setSheet("trip")} />}
        {homeBlocks.map((b) => {
          switch (b) {
            case "search":
              return (
                <div key={b}>
        <div className="flex w-full items-stretch overflow-hidden rounded-2xl border border-line/70 bg-card shadow-card">
          <button type="button" onClick={() => setSheet("search")} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition active:bg-card-2">
            <Search className="h-5 w-5 shrink-0 text-accent" />
            <span className="truncate text-[15px] font-semibold text-muted">Kam pojedeš? Hledat spojení…</span>
          </button>
          <button
            type="button"
            onClick={() => setSheet("searchMap")}
            className="flex shrink-0 items-center gap-1.5 border-l border-line/70 px-3.5 text-xs font-bold text-accent transition active:bg-card-2"
            aria-label="Mapa – vybrat cíl na mapě"
          >
            <MapIcon className="h-5 w-5" /> Mapa
          </button>
        </div>
        {mapHome && <p className="mt-1.5 px-1 text-xs text-muted">Klepni na zastávku v mapě a uvidíš, co z ní jede. Klepnutím kamkoli jinam hledám spoje tam.</p>}

                </div>
              );
            case "alerts":
              return <DisruptionBanner key={b} items={activeDisruptions} onOpen={() => setSheet("disruptions")} />;
            case "stop":
              return (
                <div key={b} className="space-y-4">
        <StopHeader
          selected={selected}
          alternatives={alternatives}
          isManual={!!manualStop}
          atStopP={!manualStop && atStop ? atStop.p : null}
          hasPosition={hasRealPosition}
          here={atSelectedStop}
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
          onDepartures={() => setSheet("departures")}
          on3d={() => setSheet("brno3d")}
        />

        {selected && <NextDepartures stop={selected.stop} now={now} delays={liveDelays} onAll={() => setSheet("departures")} />}

        {stopsApi.error && !stopsApi.data && (
          <div className="card p-4 text-sm">
            <p className="font-semibold">Zastávky se nepodařilo načíst.</p>
            <p className="mt-1 text-muted">{stopsApi.error}</p>
            <button type="button" className="btn-soft mt-3" onClick={stopsApi.reload}>
              Zkusit znovu
            </button>
          </div>
        )}

                </div>
              );
            case "destinations":
              return (
                <div key={b}>
        <DestinationGrid
          destinations={orderedDestinations}
          promotedId={promotedId}
          stop={selected?.stop ?? null}
          now={now}
          walkMin={walkMin}
          walkSpeedKmh={settings.walkSpeedKmh}
          detour={settings.detour}
          style={settings.travelStyle}
          user={location.position}
          originStops={hereStops}
          exitBufferMin={exitBuffer}
          compact={settings.home.density === "compact"}
          onEdit={() => {
            setSettingsFocus("cile");
            setSheet("settings");
          }}
          onPick={(d) => {
            logPick(d.id);
            setDestination(d);
            setSheet("connections");
          }}
        />

                </div>
              );
            case "notices":
              return (
                <div key={b}>
        <HomeNotices upcoming={upcomingDisruptions} pass={settings.pass} now={now} onDisruptions={() => setSheet("disruptions")} onPass={() => setSheet("ticket")} />

                </div>
              );
            case "stats":
              return <HomeStatsCard key={b} onOpen={() => setSheet("stats")} refreshKey={tripApi.trip?.id ?? "none"} />;
            case "night":
              if (settings.home.night === "evening" && !(minutesOfDay >= 20 * 60 || minutesOfDay < 4 * 60)) return null;
              return (
                <div key={b}>
        <button
          type="button"
          onClick={() => setSheet("night")}
          disabled={!home}
          className={`flex w-full items-center gap-3 rounded-2xl p-3.5 text-left transition active:scale-[.98] disabled:opacity-50 ${
            night ? "bg-gradient-to-r from-night to-indigo-900 text-white shadow-card" : "card"
          }`}
        >
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${night ? "bg-white/15" : "bg-night/10 dark:bg-white/10"}`}>
            <MoonStar className={`h-5 w-5 ${night ? "text-yellow-300" : "text-indigo-500 dark:text-indigo-300"}`} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold">Poslední rozjezd domů</span>
            <span className={`block text-xs ${night ? "text-white/70" : "text-muted"}`}>Noční linky N89–N99 a kdy vyrazit</span>
          </span>
          <ChevronRight className={`h-5 w-5 ${night ? "text-white/70" : "text-muted"}`} />
        </button>
                </div>
              );
          }
        })}
        {/* když by uživatel schoval všechno, aspoň cesta k nastavení */}
        <button
          type="button"
          onClick={() => {
            setSettingsFocus("domov");
            setSheet("settings");
          }}
          className="mx-auto flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold text-muted transition active:bg-card-2"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" /> Upravit úvodní obrazovku
        </button>
      </main>

      <ToBody><BottomBar items={settings.dock} side={wide} compact={shortScreen} hidden={sideHidden} onOpen={(s) => setSheet(s === "map" ? "searchMap" : s)} /></ToBody>
      {sheet === "sim" && <TramSimulator user={location.position} onClose={closeSheet} />}

      <ConnectionsSheet
        open={sheet === "connections"}
        onClose={closeSheet}
        destination={destination}
        stop={selected?.stop ?? null}
        user={location.position}
        originStops={hereStops}
        walkMin={walkMin}
        now={now}
        walkSpeedKmh={settings.walkSpeedKmh}
        detour={settings.detour}
        onLines={onLines}
        style={settings.travelStyle}
        onStyleChange={(s) => update({ travelStyle: s })}
        exitBufferMin={exitBuffer}
        weather={weatherApi.data}
        weatherAware={settings.weatherAware}
        onRide={(c) => {
          tripApi.start(c, destination ? { lat: destination.lat, lon: destination.lon, name: destination.placeName, ...(destination.stops.length ? { stops: destination.stops.map((s) => s.id) } : {}) } : null, c.originWalkMin !== undefined ? c.originWalkMin + exitBuffer : walkMin);
          setSheet("trip");
        }}
      />
      <TripSheet
        open={sheet === "trip"}
        onClose={closeSheet}
        api={tripApi}
        user={location.position}
        now={now}
        alerts={settings.alerts}
        onAlerts={(alerts) => update({ alerts })}
        walkSpeedKmh={settings.walkSpeedKmh}
        detour={settings.detour}
        style={settings.travelStyle}
        onSwitch={(c) => tripApi.trip && tripApi.start(c, tripApi.trip.target, 0)}
      />
      <StatsSheet open={sheet === "stats"} onClose={closeSheet} lineModes={lineModes} />
      <NightSheet open={sheet === "night"} onClose={closeSheet} home={home} position={position} stopId={selected?.stop.id ?? null} now={now} walkSpeedKmh={settings.walkSpeedKmh} detour={settings.detour} />
      <ParkingSheet open={sheet === "parking"} onClose={closeSheet} position={position} now={now} />
      <RescueSheet open={sheet === "rescue"} onClose={closeSheet} position={position} stops={stops} walkSpeedKmh={settings.walkSpeedKmh} detour={settings.detour} mine={mine} />
      <TrafficSheet open={sheet === "traffic"} onClose={closeSheet} position={position} now={now} />
      <DeparturesSheet
        open={sheet === "departures"}
        onClose={closeSheet}
        stop={selected?.stop ?? null}
        now={now}
        delays={liveDelays}
        onBoard={() => {
          setBoard(selected?.stop ?? null);
          closeSheet();
        }}
      />
      {board && <ToBody><DepartureBoard stop={board} onClose={() => setBoard(null)} /></ToBody>}
      <Brno3DSheet open={sheet === "brno3d"} onClose={closeSheet} stops={stops} start={selected?.stop ?? null} user={location.position} />
      <SearchSheet
        open={sheet === "search" || sheet === "searchMap"}
        startOnMap={sheet === "searchMap"}
        initialTo={searchTo}
        onClose={() => {
          setSearchTo(null);
          closeSheet();
        }}
        stops={stops}
        position={location.position}
        currentStop={selected?.stop ?? null}
        destinations={settings.destinations}
        originStops={hereStops}
        weights={settings.weights}
        walkSpeedKmh={settings.walkSpeedKmh}
        detour={settings.detour}
        style={settings.travelStyle}
        onStyleChange={(s) => update({ travelStyle: s })}
        onRide={(c, target, walk) => {
          // chůze na zastávku: z bodu na mapě už je v hledání, od mé zastávky jako u cílů
          tripApi.start(c, target, walk > 0 ? walk + exitBuffer : c.legs[0].fromStopId === selected?.stop.id ? walkMin : exitBuffer);
          setSheet("trip");
        }}
      />
      <BottomSheet open={sheet === "import"} onClose={() => (setIncoming(null), closeSheet())} title="Sdílená místa">
        {typeof navigator !== "undefined" && /iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia("(display-mode: standalone)").matches && (
          <p className="mb-3 rounded-2xl bg-card-2 p-3 text-xs text-muted">
            Otevřelo se to v Safari. Pokud máš BrnoGo na ploše, naskenuj QR kód raději přímo v aplikaci (WC & pítka → Moje → Načíst QR) – Safari a aplikace na ploše mají na iPhonu oddělená data.
          </p>
        )}
        {incoming && (
          <ImportView
            places={incoming}
            existing={mine.places}
            onCancel={() => (setIncoming(null), closeSheet())}
            onConfirm={(p) => {
              mine.addMany(p);
              setIncoming(null);
              setSheet("rescue");
            }}
          />
        )}
      </BottomSheet>
      <TicketSheet
        open={sheet === "ticket"}
        onClose={closeSheet}
        pass={settings.pass}
        now={now}
        onEditPass={() => {
          setSettingsFocus("salinkarta");
          setSheet("settings");
        }}
      />
      <SettingsSheet
        open={sheet === "settings"}
        onClose={() => {
          setSettingsFocus(null);
          closeSheet();
        }}
        settings={settings}
        onSave={save}
        stops={stops}
        position={location.position}
        focusSection={settingsFocus}
        places={mine.places}
        onImport={(s2, p) => {
          save(s2);
          if (p.length) mine.addMany(p);
        }}
      />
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
    </div>
    </MapPrefsContext.Provider>
  );
}
