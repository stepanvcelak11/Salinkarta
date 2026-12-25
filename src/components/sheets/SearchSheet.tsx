"use client";

import { offlineWhy } from "@/lib/offline/lazy";
import { ArrowUpDown, CalendarClock, ChevronDown, Flag, History, Map as MapIcon, Search, Star, WifiOff } from "lucide-react";
import { loadRecent, pushRecent, type RecentPlace } from "@/lib/recentPlaces";
import { fetchApi } from "@/lib/apiFetch";
import { formatClock, serviceNote } from "@/lib/time";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMapPrefs } from "../MapPrefs";
import { haversine, walkMinutes } from "@/lib/geo";
import { nearestStops, rankStops, type ModeWeights } from "@/lib/scoring";
import { TRAVEL_STYLE_PARAMS, type TravelStyle } from "@/lib/travelStyle";
import type { Connection, ConnectionsResponse, LatLon, Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { ConnectionCard, ConnectionSkeleton } from "../ConnectionCard";
import { PlacePicker, type PickedPlace } from "../PlacePicker";
import { SourceNote } from "../SourceNote";
import { TravelStyleSlider } from "../TravelStyleSlider";

const MapPicker = dynamic(() => import("../MapPicker").then((m) => m.MapPicker), {
  ssr: false,
  loading: () => <div className="h-[46dvh] min-h-72 animate-pulse rounded-2xl bg-card-2" />,
});

interface Props {
  open: boolean;
  onClose: () => void;
  stops: Stop[];
  position: LatLon | null;
  currentStop: Stop | null;
  weights: ModeWeights;
  walkSpeedKmh: number;
  detour: number;
  style: TravelStyle;
  onStyleChange: (s: TravelStyle) => void;
  /** otevřít rovnou s výběrem cíle na mapě */
  startOnMap?: boolean;
  /** otevřít rovnou s tímto cílem a hned hledat (klepnutí do mapy na úvodní obrazovce) */
  initialTo?: PickedPlace | null;
  /** moje cíle (Domů, Práce…) jako rychlá volba */
  destinations?: { id: string; label: string; placeName: string; lat: number; lon: number; stops?: { id: string }[] }[];
  /** zastávky uloženého místa, kde právě jsi (obě zastávky u domu…) */
  originStops?: string[];
  /** „Jedu tímto“ – spustí hlídání cesty (cíl, chůze na výchozí zastávku v min) */
  onRide?: (c: Connection, target: LatLon & { name: string }, walkMin: number) => void;
}

/** teď / odjezd v daný čas / „být tam do“ daného času */
type When = "now" | "custom" | "arrive";

/** Datum/čas pro <input type="datetime-local"> v místním čase zařízení. */
function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Klasické vyhledávání spojení odkudkoliv kamkoliv, teď nebo do budoucna. */
export function SearchSheet({ open, onClose, stops, position, currentStop, weights, walkSpeedKmh, detour, style, onStyleChange, startOnMap = false, initialTo = null, onRide, destinations = [], originStops = [] }: Props) {
  const [recent, setRecent] = useState<RecentPlace[]>([]);
  useEffect(() => {
    if (open) setRecent(loadRecent());
  }, [open]);
  /** rychlá volba cíle: rovnou hledá */
  const quickTo = (p: PickedPlace) => {
    setTo(p);
    setMapFor(null);
    setResults(null);
    setAutoSearch(true);
  };
  const { accessible } = useMapPrefs();
  const [from, setFrom] = useState<PickedPlace | null>(null);
  const [to, setTo] = useState<PickedPlace | null>(null);
  const [when, setWhen] = useState<When>("now");
  const [at, setAt] = useState<string>(() => toLocalInput(Date.now() + 30 * 60_000));
  // „být tam do“: výchozí nejbližší celá hodina za víc než 45 min
  const [arriveInput, setArriveInput] = useState<string>(() => toLocalInput(Math.ceil((Date.now() + 45 * 60_000) / 3_600_000) * 3_600_000));
  const [results, setResults] = useState<Connection[] | null>(null);
  const [source, setSource] = useState<ConnectionsResponse["source"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [offlineRes, setOfflineRes] = useState(false);
  const [resNote, setResNote] = useState<string | null>(null);
  /** čas, do kdy chci být v cíli (pro výsledky v režimu „Být tam do“) */
  const [arriveAt, setArriveAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** který bod se právě vybírá na mapě */
  const [mapFor, setMapFor] = useState<"from" | "to" | null>(null);
  /** po výběru z mapy rovnou vyhledat */
  const [autoSearch, setAutoSearch] = useState(false);
  const mapBoxRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const scrollToResults = useRef(false);

  useEffect(() => {
    if (mapFor) window.setTimeout(() => mapBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 320);
  }, [mapFor]);

  useEffect(() => {
    if (results && scrollToResults.current) {
      scrollToResults.current = false;
      window.setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    }
  }, [results]);

  useEffect(() => {
    if (open && startOnMap) setMapFor("to");
    if (!open) setMapFor(null);
  }, [open, startOnMap]);

  useEffect(() => {
    if (!open || !initialTo) return;
    setTo(initialTo);
    setMapFor(null);
    setResults(null);
    setAutoSearch(true);
  }, [open, initialTo]);

  /**
   * „Odkud“ = zastávka, u které jsi PRÁVĚ TEĎ. Při každém otevření se doplní znovu (dřív zůstala
   * zastávka z minulého hledání, i když ses mezitím přesunul) a dokud ji ručně nezměníš,
   * jde s polohou (GPS se zpřesňuje, přejdeš k jiné zastávce…).
   */
  const [fromManual, setFromManual] = useState(false);
  useEffect(() => {
    if (!open) {
      setFromManual(false);
      return;
    }
    if (fromManual) return;
    if (currentStop) setFrom({ name: currentStop.name, lat: currentStop.lat, lon: currentStop.lon, stopId: currentStop.id });
    else if (position) setFrom({ ...position, name: "Moje poloha" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fromManual, currentStop?.id, !!position]);

  /** výchozí zastávka: vybraná zastávka, jinak nejlepší zastávka u zvoleného místa (s prioritou šalin) */
  const originStop = useMemo(() => {
    if (!from) return null;
    if (from.stopId) return stops.find((s) => s.id === from.stopId) ?? null;
    const ranked = rankStops(stops, from, { radiusM: 600, weights, walkSpeedKmh, detour });
    return (ranked[0] ?? nearestStops(stops, from, 1, walkSpeedKmh, detour)[0])?.stop ?? null;
  }, [from, stops, weights, walkSpeedKmh, detour]);

  /** chůze z vybraného bodu (ne zastávky) na výchozí zastávku */
  const originWalk = useMemo(() => {
    if (!from || from.stopId || !originStop) return 0;
    return Math.ceil(walkMinutes(haversine(from, originStop), walkSpeedKmh, detour));
  }, [from, originStop, walkSpeedKmh, detour]);

  const fetchPage = async (fromMs: number, append: boolean) => {
    if (!originStop || !to) return;
    setLoading(true);
    setError(null);
    try {
      if (!append) setRecent(pushRecent(to));
      const params = new URLSearchParams({
        from: originStop.id,
        toLat: String(to.lat),
        toLon: String(to.lon),
        limit: "5",
        speed: String(walkSpeedKmh),
        detour: String(detour),
        style,
      });
      if (accessible) params.set("acc", "1");
      if (when === "arrive" && !append) {
        // „být tam do“: server hledá nejpozdější spoje, které dorazí včas
        params.set("arriveBy", String(Math.round(fromMs)));
        params.set("at", String(Math.max(Date.now(), Date.now() + originWalk * 60_000)));
      } else if (when !== "now" || append || originWalk > 0) params.set("at", String(Math.round(fromMs + (append ? 0 : originWalk * 60_000))));
      // „teď“ ze zastávky bez času: server přidá živé polohy a spoje, které ještě stojí na zastávce
      // vždy i okolní zastávky (start i cíl): klepnutí přímo na zastávku i kousek vedle ní pak
      // dá stejné spoje – vybraná zastávka má jen nulovou chůzi, ostatní svou docházku
      // „odkud“ doplněné z GPS: okolní zastávky se měří od tebe, ne od středu zastávky
      const fromPoint = !fromManual && position && from?.stopId && from.stopId === currentStop?.id ? position : from;
      if (fromPoint) {
        params.set("fromLat", fromPoint.lat.toFixed(5));
        params.set("fromLon", fromPoint.lon.toFixed(5));
        if (originWalk > 0) params.set("originWalk", String(originWalk));
      }
      // místa s uloženými zastávkami (Domov: šalina i autobus) – hledá se ze všech / do všech najednou
      const fromStops = from?.stopIds?.length ? from.stopIds : fromPoint !== from ? originStops : [];
      if (fromPoint && fromStops.length) params.set("fromStops", fromStops.join(","));
      if (to.stopIds?.length) params.set("toStops", to.stopIds.join(","));
      const { body, ok, offline: off } = await fetchApi<ConnectionsResponse & { error?: string }>(`/api/connections?${params}`);
      if (!ok) throw new Error(body.error ?? "Hledání selhalo.");
      setOfflineRes(off);
      if (!append) setResNote(body.connections.length ? (body.message ?? null) : null);
      setArriveAt(when === "arrive" && !append ? fromMs : append ? arriveAt : null);
      setSource(body.source);
      setResults((prev) => {
        const merged = append && prev ? [...prev, ...body.connections.filter((c) => !prev.some((p) => p.id === c.id))] : body.connections;
        return merged;
      });
      if (!append && body.connections.length === 0) setError(body.message ?? "Žádný spoj jsem nenašel.");
    } catch (e) {
      setError((e as Error).message === "Failed to fetch" ? "Nepodařilo se spojit se serverem." : (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const startMs = when === "now" ? Date.now() : new Date(when === "arrive" ? arriveInput : at).getTime();
  const search = () => fetchPage(startMs, false);
  const later = () => {
    const last = results?.[results.length - 1];
    if (last) fetchPage(last.departure + 60_000, true);
  };

  useEffect(() => {
    if (autoSearch && originStop && to) {
      setAutoSearch(false);
      scrollToResults.current = true;
      void fetchPage(startMs, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSearch, originStop, to]);

  /** pojmenování bodu z mapy podle nejbližší zastávky */
  const mapPlace = (p: LatLon): PickedPlace => {
    let best: { stop: Stop; d: number } | null = null;
    for (const st of stops) {
      const d = haversine(p, st);
      if (!best || d < best.d) best = { stop: st, d };
    }
    const name = best ? (best.d < 40 ? `Místo u zastávky ${best.stop.name}` : `Bod na mapě · ${Math.round(best.d)} m od ${best.stop.name}`) : "Bod na mapě";
    return { name, lat: p.lat, lon: p.lon };
  };

  const pickOnMap = (p: LatLon) => {
    const place = mapPlace(p);
    if (mapFor === "from") (setFrom(place), setFromManual(true));
    else {
      setTo(place);
      if (!from && position) setFrom({ ...position, name: "Moje poloha" });
    }
    setMapFor(null);
    setResults(null);
    setAutoSearch(true);
  };

  // nové hledání při změně stylu cestování
  useEffect(() => {
    if (results && results.length) void fetchPage(startMs, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [style]);

  const swap = () => {
    setFromManual(true);
    setFrom(to);
    setTo(from);
    setResults(null);
  };

  const now = Date.now();

  return (
    <BottomSheet open={open} onClose={onClose} tall title="Hledat spojení" subtitle="Odkudkoliv kamkoliv – teď nebo na později">
      <div className="space-y-3">
        <div className="card space-y-1 p-3">
          <PlacePicker label="Odkud" value={from?.name ?? ""} stops={stops} position={position} onPick={(p) => (setFrom(p), setFromManual(true), setResults(null))} />
          <div className="flex items-center gap-2 py-0.5">
            <span className="h-px flex-1 bg-line" aria-hidden />
            <button
              type="button"
              onClick={swap}
              className="flex h-8 items-center gap-1 rounded-full border border-line bg-card px-3 text-xs font-semibold text-muted shadow-sm active:scale-95"
              aria-label="Prohodit odkud a kam"
            >
              <ArrowUpDown className="h-3.5 w-3.5" /> Prohodit
            </button>
            <span className="h-px flex-1 bg-line" aria-hidden />
          </div>
          <PlacePicker label="Kam" value={to?.name ?? ""} stops={stops} position={position} onPick={(p) => (setTo(p), setResults(null))} />
          {(destinations.length > 0 || recent.length > 0) && (
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 pt-1.5" aria-label="Rychlá volba cíle">
              {destinations.map((d) => (
                <button key={d.id} type="button" onClick={() => quickTo({ name: d.label, lat: d.lat, lon: d.lon, ...(d.stops?.length ? { stopIds: d.stops.map((s) => s.id) } : {}) })} className={`chip shrink-0 py-1.5 ${to?.name === d.label ? "bg-accent text-white" : "bg-accent/10 text-accent"}`}>
                  <Star className="h-3.5 w-3.5" /> {d.label}
                </button>
              ))}
              {recent
                .filter((r) => !destinations.some((d) => d.label === r.name))
                .map((r) => (
                  <button key={r.name} type="button" onClick={() => quickTo(r)} className={`chip max-w-[14rem] shrink-0 py-1.5 ${to?.name === r.name ? "bg-ink text-bg" : "bg-card-2 text-ink"}`}>
                    <History className="h-3.5 w-3.5 shrink-0 text-muted" /> <span className="truncate">{r.name}</span>
                  </button>
                ))}
            </div>
          )}
          <div className="flex gap-1.5 pt-1.5">
            <button type="button" onClick={() => setMapFor(mapFor === "to" ? null : "to")} className={`chip flex-1 justify-center py-2 ${mapFor === "to" ? "bg-accent text-white" : "bg-card-2 text-ink"}`}>
              <MapIcon className="h-3.5 w-3.5" /> Cíl na mapě
            </button>
            <button type="button" onClick={() => setMapFor(mapFor === "from" ? null : "from")} className={`chip flex-1 justify-center py-2 ${mapFor === "from" ? "bg-accent text-white" : "bg-card-2 text-muted"}`}>
              <MapIcon className="h-3.5 w-3.5" /> Start na mapě
            </button>
          </div>
          {from && originStop && !from.stopId && (
            <p className="px-1 pt-1 text-[11px] text-muted">
              Pojedeš ze zastávky <b className="text-ink">{originStop.name}</b>
              {originWalk > 0 && <> · ~{originWalk} min pěšky (už započteno)</>}.
            </p>
          )}
        </div>

        <div className="card space-y-2 p-3">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-card-2 p-1" role="radiogroup" aria-label="Kdy">
            {(
              [
                ["now", "Teď"],
                ["custom", "Odjezd v"],
                ["arrive", "Být tam do"],
              ] as const
            ).map(([w, label]) => (
              <button key={w} type="button" role="radio" aria-checked={when === w} onClick={() => (setWhen(w), setResults(null))} className={`btn min-h-9 px-1 text-[13px] ${when === w ? "bg-card shadow-card" : "text-muted"}`}>
                {w === "custom" && <CalendarClock className="h-4 w-4" />}
                {w === "arrive" && <Flag className="h-4 w-4" />}
                {label}
              </button>
            ))}
          </div>
          {when !== "now" && (
            <div className="space-y-2">
              <input
                type="datetime-local"
                className="input"
                value={when === "arrive" ? arriveInput : at}
                onChange={(e) => (when === "arrive" ? setArriveInput(e.target.value) : setAt(e.target.value))}
                aria-label={when === "arrive" ? "Kdy chci být v cíli" : "Datum a čas odjezdu"}
              />
              <div className="flex flex-wrap gap-1.5">
                {(when === "arrive"
                  ? ([
                      ["za 30 min", 30],
                      ["za 1 h", 60],
                      ["Zítra 8:00", -8],
                      ["Zítra 9:00", -9],
                    ] as const)
                  : ([
                      ["+30 min", 30],
                      ["+1 h", 60],
                      ["Zítra 7:00", -7],
                    ] as const)
                ).map(([label, add]) => (
                  <button
                    key={label}
                    type="button"
                    className="chip bg-card-2 py-1.5 text-muted"
                    onClick={() => {
                      // zaokrouhleno na 5 min (16:10, ne 16:08)
                      let ms = Math.ceil((Date.now() + add * 60_000) / 300_000) * 300_000;
                      if (add < 0) {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        d.setHours(-add, 0, 0, 0);
                        ms = d.getTime();
                      }
                      (when === "arrive" ? setArriveInput : setAt)(toLocalInput(ms));
                      setResults(null);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {when === "arrive" && <p className="px-1 text-[11px] text-muted">Najdu spoje, které tě do cíle dovezou nejpozději v tenhle čas – a řeknu, kdy nejpozději vyrazit.</p>}
            </div>
          )}
          <TravelStyleSlider value={style} onChange={onStyleChange} compact />
          <p className="px-1 text-[11px] text-muted">{TRAVEL_STYLE_PARAMS[style].hint}</p>
        </div>

        {mapFor && (
          <div ref={mapBoxRef} className="card scroll-mt-2 space-y-2 p-2">
            <p className="px-1 pt-1 text-sm font-bold">{mapFor === "to" ? "Kam chceš dojet?" : "Odkud vyrážíš?"}</p>
            <MapPicker
              key={mapFor}
              initial={mapFor === "to" ? (to && !to.stopId ? to : null) : from && !from.stopId ? from : null}
              position={position}
              stops={stops}
              tall
              zoom={mapFor === "to" ? 14 : 17}
              confirmText={mapFor === "to" ? "Hledat spoj sem" : "Vyrazit odsud"}
              hint="Posuň mapu tak, aby špendlík ukazoval na místo – zastávky ti najdu sám."
              onPick={pickOnMap}
              onCancel={() => setMapFor(null)}
              showVehicles
            />
          </div>
        )}

        <button type="button" className="btn-primary w-full" onClick={search} disabled={!originStop || !to || loading}>
          <Search className="h-5 w-5" /> Hledat
        </button>

        <div ref={resultsRef} className="scroll-mt-2" aria-hidden />
        {loading && !results && [0, 1].map((i) => <ConnectionSkeleton key={i} />)}
        {error && <p className="card p-4 text-sm text-muted">{error}</p>}
        {offlineRes && results && (
          <p className="flex items-center gap-2 rounded-xl bg-card-2 p-3 text-sm text-muted">
            <WifiOff className="h-4 w-4 shrink-0" /> {offlineWhy()} – spoje z jízdního řádu v telefonu.
          </p>
        )}
        {results && results.length > 0 && resNote && <p role="note" className="rounded-xl bg-card-2 px-3 py-2 text-[13px] font-medium">{resNote}</p>}
        {results && results.length > 0 && serviceNote(results[0].departure) && (
          <p role="note" className="rounded-xl bg-warn/10 px-3 py-2 text-[13px] font-medium">{serviceNote(results[0].departure)}</p>
        )}
        {arriveAt !== null && results && results.length > 0 && (() => {
          // doporučení = nejpozdější odjezd (server je řadí od něj)
          const last = results.reduce((a, b) => (b.departure > a.departure ? b : a));
          const leave = last.departure - (last.originWalkMin ?? originWalk) * 60_000;
          return (
            <div className="rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-700 p-4 text-white shadow-card">
              <p className="text-sm font-semibold text-white/80">Abys byl v cíli do {formatClock(arriveAt)}</p>
              <p className="text-2xl font-extrabold">vyraz nejpozději v {formatClock(leave)}</p>
              <p className="mt-0.5 text-sm text-white/85">
                {last.legs.map((l) => l.line).join(" → ")} z {last.legs[0].fromStopName} · v cíli {formatClock(last.arrival)}
                {arriveAt - last.arrival >= 60_000 ? ` (${Math.round((arriveAt - last.arrival) / 60_000)} min rezerva)` : ""}
              </p>
            </div>
          );
        })()}
        {results?.map((c) => (
          <ConnectionCard
            key={c.id}
            connection={c}
            walkMin={0}
            now={now}
            user={position}
            showCatch={false}
            target={to ? { lat: to.lat, lon: to.lon, name: to.name } : null}
            fastest={arriveAt === null && results.length > 1 && c.arrival === Math.min(...results.map((x) => x.arrival))}
            onRide={
              onRide && to && c.legs[0].departure > Date.now() - 60_000
                ? () => onRide(c, { lat: to.lat, lon: to.lon, name: to.name }, c.originWalkMin ?? originWalk)
                : undefined
            }
            extra={
              arriveAt !== null ? (
                <span className="chip bg-ok/10 px-2 py-0.5 text-[11px] text-ok">
                  vyraz v {formatClock(c.departure - (c.originWalkMin ?? originWalk) * 60_000)} · rezerva {Math.max(0, Math.round((arriveAt - c.arrival) / 60_000))} min
                </span>
              ) : undefined
            }
          />
        ))}
        {results && results.length > 0 && arriveAt === null && (
          <button type="button" className="btn-soft w-full" onClick={later} disabled={loading}>
            <ChevronDown className="h-4 w-4" /> Pozdější spoje
          </button>
        )}
        {source && <SourceNote source={source} />}
      </div>
    </BottomSheet>
  );
}
