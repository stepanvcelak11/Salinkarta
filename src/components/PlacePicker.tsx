"use client";

import { normName, stopScore } from "@/lib/stopSearch";
import { Check, LocateFixed, MapPin, Search, Star, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatDistance, haversine } from "@/lib/geo";
import { LANDMARKS, PRESET_TARGETS } from "@/lib/places";
import type { LatLon, Stop } from "@/lib/types";
import { ModeIcons } from "./ModeIcon";

export interface PickedPlace extends LatLon {
  name: string;
  /** ID zastávky, pokud bylo vybráno ze zastávek */
  stopId?: string;
  /** zastávky uložené u místa (Domov: šalina i autobus) – hledá se do / ze všech */
  stopIds?: string[];
}

const norm = normName;
const score = stopScore;

interface Props {
  label: string;
  value: string;
  stops: Stop[];
  position: LatLon | null;
  onPick: (p: PickedPlace) => void;
  /** nabízet jen zastávky (bez předvoleb a polohy) */
  stopsOnly?: boolean;
  /** text tlačítka místo hodnoty (např. „Přidat zastávku“) */
  buttonText?: string;
}

/** Výběr místa psaním – hledá v zastávkách i předvolbách (bez ohledu na diakritiku). */
export function PlacePicker({ label, value, stops, position, onPick, stopsOnly = false, buttonText }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) setQ("");
  }, [open]);

  const results = useMemo(() => {
    const nq = norm(q);
    const presets = stopsOnly ? [] : PRESET_TARGETS.map((p) => ({ key: p.id, name: p.name, lat: p.lat, lon: p.lon, stop: null as Stop | null }));
    const stopItems = stops.map((s) => ({ key: s.id, name: s.name, lat: s.lat, lon: s.lon, stop: s as Stop | null }));
    if (!nq) return { presets, stops: [] as typeof stopItems };
    const rank = <T extends { name: string; lat: number; lon: number }>(arr: T[]) =>
      arr
        .map((x) => ({ x, s: score(x.name, nq) }))
        .filter((r) => r.s > 0)
        // stejně dobrá shoda (např. 15× „Modřice, …“) → nejdřív ty nejblíž mně, jinak abecedně
        .sort((a, b) => b.s - a.s || (position ? haversine(position, a.x) - haversine(position, b.x) : 0) || a.x.name.localeCompare(b.x.name, "cs"))
        .map((r) => r.x);
    // známá místa jen při psaní, i podle přezdívky („Špilas“, „Mahenka“)
    const marks = stopsOnly ? [] : LANDMARKS.filter((l) => l.alias && norm(l.alias).startsWith(nq) && nq.length >= 3).map((p) => ({ key: p.id, name: p.name, lat: p.lat, lon: p.lon, stop: null as Stop | null }));
    const named = stopsOnly ? [] : rank(LANDMARKS.map((p) => ({ key: p.id, name: p.name, lat: p.lat, lon: p.lon, stop: null as Stop | null })));
    const places = [...marks, ...named.filter((n) => !marks.some((m) => m.key === n.key)), ...rank(presets)];
    return { presets: places.slice(0, 5), stops: rank(stopItems).slice(0, 12) };
  }, [q, stops, stopsOnly, position]);

  // bez psaní: 5 nejbližších zastávek podle GPS (nejrychlejší výběr „odkud“)
  const nearby = useMemo(() => {
    if (!position || q) return [];
    return stops
      .map((s) => ({ s, d: haversine(position, s) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 5);
  }, [position, q, stops]);

  const pick = (p: PickedPlace) => {
    onPick(p);
    setOpen(false);
  };

  if (!open) {
    return (
      <div>
        {label && <span className="label">{label}</span>}
        <button type="button" onClick={() => setOpen(true)} className="input flex items-center gap-2 text-left">
          <MapPin className="h-4 w-4 shrink-0 text-accent" />
          <span className={`min-w-0 flex-1 truncate ${buttonText ? "text-muted" : ""}`}>{buttonText ?? (value || "Vyber místo…")}</span>
          <Search className="h-4 w-4 shrink-0 text-muted" />
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-accent/40 bg-card p-2 shadow-card">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input
          ref={inputRef}
          autoFocus
          className="input pl-9 pr-10"
          placeholder="Začni psát název zastávky…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          type="text"
          enterKeyHint="done"
          autoComplete="off"
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            if (e.key === "Enter") {
              const first = results.stops[0] ?? results.presets[0];
              if (first) pick(first);
            }
          }}
        />
        <button type="button" onClick={() => setOpen(false)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-muted" aria-label="Zavřít hledání">
          <X className="h-4 w-4" />
        </button>
      </div>
      <ul className="mt-2 max-h-72 overflow-y-auto overscroll-contain">
        {position && !q && !stopsOnly && (
          <li>
            <button type="button" onClick={() => pick({ ...position, name: "Moje poloha" })} className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left active:bg-card-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-bus/15 text-bus">
                <LocateFixed className="h-4 w-4" />
              </span>
              <span className="text-sm font-semibold">Moje aktuální poloha</span>
            </button>
          </li>
        )}
        {nearby.length > 0 && <li className="px-2 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-muted">Nejblíž tobě</li>}
        {nearby.map(({ s: st, d }) => (
          <li key={`near-${st.id}`}>
            <button type="button" onClick={() => pick({ name: st.name, lat: st.lat, lon: st.lon, stopId: st.id })} className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left active:bg-card-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-card-2">
                <ModeIcons modes={st.modes} className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{st.name}</span>
                <span className="block truncate text-[11px] text-muted">{st.lines.filter((l) => !l.startsWith("N")).slice(0, 6).join(" · ")}</span>
              </span>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-muted">{formatDistance(d)}</span>
              {st.name === value && <Check className="h-4 w-4 text-ok" />}
            </button>
          </li>
        ))}
        {nearby.length > 0 && results.presets.length > 0 && <li className="px-2 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wide text-muted">Oblíbené</li>}
        {results.presets.map((p) => (
          <li key={p.key}>
            <button type="button" onClick={() => pick(p)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left active:bg-card-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500">
                <Star className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
              {p.name === value && <Check className="h-4 w-4 text-ok" />}
            </button>
          </li>
        ))}
        {results.stops.map((p) => (
          <li key={p.key}>
            <button type="button" onClick={() => pick({ name: p.name, lat: p.lat, lon: p.lon, stopId: p.stop?.id })} className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left active:bg-card-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-card-2">{p.stop && <ModeIcons modes={p.stop.modes} className="h-3.5 w-3.5" />}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{p.name}</span>
                {p.stop && <span className="block truncate text-[11px] text-muted">zastávka · {p.stop.lines.filter((l) => !l.startsWith("N")).slice(0, 6).join(" · ")}</span>}
              </span>
              {p.name === value && <Check className="h-4 w-4 text-ok" />}
            </button>
          </li>
        ))}
        {q && results.stops.length === 0 && results.presets.length === 0 && <li className="px-2 py-3 text-sm text-muted">Nic jsem nenašel – zkus jiný název.</li>}
        {!q && stopsOnly && <li className="px-2 py-3 text-sm text-muted">Napiš název zastávky…</li>}
        {!q && !stopsOnly && <li className="px-2 pb-1 pt-2 text-[11px] text-muted">Tip: napiš začátek názvu, např. „kolej“, „ceska“ nebo „mendl“.</li>}
      </ul>
    </div>
  );
}
