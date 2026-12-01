"use client";

import { ArrowUpDown, CalendarClock, ChevronDown, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { nearestStops, rankStops, type ModeWeights } from "@/lib/scoring";
import { TRAVEL_STYLE_PARAMS, type TravelStyle } from "@/lib/travelStyle";
import type { Connection, ConnectionsResponse, LatLon, Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { ConnectionCard, ConnectionSkeleton } from "../ConnectionCard";
import { PlacePicker, type PickedPlace } from "../PlacePicker";
import { SourceNote } from "../SourceNote";
import { TravelStyleSlider } from "../TravelStyleSlider";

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
}

type When = "now" | "custom";

/** Datum/čas pro <input type="datetime-local"> v místním čase zařízení. */
function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Klasické vyhledávání spojení odkudkoliv kamkoliv, teď nebo do budoucna. */
export function SearchSheet({ open, onClose, stops, position, currentStop, weights, walkSpeedKmh, detour, style, onStyleChange }: Props) {
  const [from, setFrom] = useState<PickedPlace | null>(null);
  const [to, setTo] = useState<PickedPlace | null>(null);
  const [when, setWhen] = useState<When>("now");
  const [at, setAt] = useState<string>(() => toLocalInput(Date.now() + 30 * 60_000));
  const [results, setResults] = useState<Connection[] | null>(null);
  const [source, setSource] = useState<ConnectionsResponse["source"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && !from && currentStop) setFrom({ name: currentStop.name, lat: currentStop.lat, lon: currentStop.lon, stopId: currentStop.id });
  }, [open, from, currentStop]);

  /** výchozí zastávka: vybraná zastávka, jinak nejlepší zastávka u zvoleného místa (s prioritou šalin) */
  const originStop = useMemo(() => {
    if (!from) return null;
    if (from.stopId) return stops.find((s) => s.id === from.stopId) ?? null;
    const ranked = rankStops(stops, from, { radiusM: 600, weights, walkSpeedKmh, detour });
    return (ranked[0] ?? nearestStops(stops, from, 1, walkSpeedKmh, detour)[0])?.stop ?? null;
  }, [from, stops, weights, walkSpeedKmh, detour]);

  const fetchPage = async (fromMs: number, append: boolean) => {
    if (!originStop || !to) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: originStop.id,
        toLat: String(to.lat),
        toLon: String(to.lon),
        limit: "5",
        speed: String(walkSpeedKmh),
        detour: String(detour),
        style,
        at: String(Math.round(fromMs)),
      });
      if (to.stopId) params.set("toStops", to.stopId);
      const res = await fetch(`/api/connections?${params}`);
      const body = (await res.json()) as ConnectionsResponse & { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Hledání selhalo.");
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

  const startMs = when === "now" ? Date.now() : new Date(at).getTime();
  const search = () => fetchPage(startMs, false);
  const later = () => {
    const last = results?.[results.length - 1];
    if (last) fetchPage(last.departure + 60_000, true);
  };

  // nové hledání při změně stylu cestování
  useEffect(() => {
    if (results && results.length) void fetchPage(startMs, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [style]);

  const swap = () => {
    setFrom(to);
    setTo(from);
    setResults(null);
  };

  const now = Date.now();
  const isNow = when === "now";

  return (
    <BottomSheet open={open} onClose={onClose} tall title="Hledat spojení" subtitle="Odkudkoliv kamkoliv – teď nebo na později">
      <div className="space-y-3">
        <div className="card space-y-1 p-3">
          <PlacePicker label="Odkud" value={from?.name ?? ""} stops={stops} position={position} onPick={(p) => (setFrom(p), setResults(null))} />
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
          {from && originStop && !from.stopId && <p className="px-1 text-[11px] text-muted">Pojedeš ze zastávky {originStop.name}.</p>}
        </div>

        <div className="card space-y-2 p-3">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-card-2 p-1">
            <button type="button" onClick={() => setWhen("now")} className={`btn min-h-9 text-sm ${isNow ? "bg-card shadow-card" : "text-muted"}`}>
              Teď
            </button>
            <button type="button" onClick={() => setWhen("custom")} className={`btn min-h-9 text-sm ${!isNow ? "bg-card shadow-card" : "text-muted"}`}>
              <CalendarClock className="h-4 w-4" /> Jindy
            </button>
          </div>
          {!isNow && (
            <div className="space-y-2">
              <input type="datetime-local" className="input" value={at} onChange={(e) => setAt(e.target.value)} aria-label="Datum a čas odjezdu" />
              <div className="flex flex-wrap gap-1.5">
                {[
                  ["+30 min", 30],
                  ["+1 h", 60],
                  ["Zítra 7:00", -1],
                ].map(([label, add]) => (
                  <button
                    key={label}
                    type="button"
                    className="chip bg-card-2 py-1.5 text-muted"
                    onClick={() => {
                      if (add === -1) {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        d.setHours(7, 0, 0, 0);
                        setAt(toLocalInput(d.getTime()));
                      } else setAt(toLocalInput(Date.now() + (add as number) * 60_000));
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <TravelStyleSlider value={style} onChange={onStyleChange} compact />
          <p className="px-1 text-[11px] text-muted">{TRAVEL_STYLE_PARAMS[style].hint}</p>
        </div>

        <button type="button" className="btn-primary w-full" onClick={search} disabled={!originStop || !to || loading}>
          <Search className="h-5 w-5" /> Hledat
        </button>

        {loading && !results && [0, 1].map((i) => <ConnectionSkeleton key={i} />)}
        {error && <p className="card p-4 text-sm text-muted">{error}</p>}
        {results?.map((c) => (
          <ConnectionCard
            key={c.id}
            connection={c}
            walkMin={0}
            now={now}
            user={null}
            showCatch={false}
            target={to ? { lat: to.lat, lon: to.lon, name: to.name } : null}
            fastest={results.length > 1 && c.arrival === Math.min(...results.map((x) => x.arrival))}
          />
        ))}
        {results && results.length > 0 && (
          <button type="button" className="btn-soft w-full" onClick={later} disabled={loading}>
            <ChevronDown className="h-4 w-4" /> Pozdější spoje
          </button>
        )}
        {source && <SourceNote source={source} />}
      </div>
    </BottomSheet>
  );
}
