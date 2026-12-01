"use client";

import { ArrowDown, ArrowUp, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { PRESET_TARGETS, SIMULATED_PLACES } from "@/lib/places";
import { DEFAULT_SETTINGS, DESTINATION_ICONS, settingsSchema, type Destination, type Settings } from "@/lib/settings";
import type { LatLon, Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { ICON_LABELS } from "../DestinationIcon";

interface Props {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onSave: (s: Settings) => boolean;
  stops: Stop[];
  position: LatLon | null;
  focusSection?: string | null;
}

interface Status {
  network: { source: string; origin: string; generatedAt: string; stops: number; patterns: number };
}

const collator = new Intl.Collator("cs");

function NumberField({ label, value, step, min, max, suffix, onChange }: { label: string; value: number; step: number; min: number; max: number; suffix?: string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <div className="flex items-center gap-3">
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-8 flex-1 accent-[rgb(var(--accent))]" />
        <span className="w-20 text-right font-semibold tabular-nums">
          {value.toLocaleString("cs-CZ")}
          {suffix}
        </span>
      </div>
    </label>
  );
}

/** Nastavení: oblíbené cíle, koeficienty dopravy, chůze a výchozí poloha (uloženo v localStorage). */
export function SettingsSheet({ open, onClose, settings, onSave, stops, position, focusSection }: Props) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [error, setError] = useState<string | null>(null);
  const status = useApi<Status>(open ? "/api/status" : null);

  useEffect(() => {
    if (open) {
      setDraft(structuredClone(settings));
      setError(null);
    }
  }, [open, settings]);

  useEffect(() => {
    if (!open || !focusSection) return;
    const t = window.setTimeout(() => document.getElementById(focusSection)?.scrollIntoView({ behavior: "smooth", block: "start" }), 350);
    return () => window.clearTimeout(t);
  }, [open, focusSection]);

  const sortedStops = [...stops].sort((a, b) => collator.compare(a.name, b.name));
  const dests = [...draft.destinations].sort((a, b) => a.priority - b.priority);

  const setDest = (id: string, patch: Partial<Destination>) =>
    setDraft((d) => ({ ...d, destinations: d.destinations.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));

  const move = (id: string, dir: -1 | 1) => {
    const list = [...dests];
    const i = list.findIndex((d) => d.id === id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setDraft((d) => ({ ...d, destinations: list.map((x, k) => ({ ...x, priority: k })) }));
  };

  const pickPlace = (id: string, value: string) => {
    if (value === "here" && position) return setDest(id, { lat: position.lat, lon: position.lon, placeName: "Moje poloha" });
    const [kind, key] = value.split(":");
    if (kind === "preset") {
      const p = PRESET_TARGETS.find((x) => x.id === key);
      if (p) setDest(id, { lat: p.lat, lon: p.lon, placeName: p.name });
    } else if (kind === "stop") {
      const s = stops.find((x) => x.id === key);
      if (s) setDest(id, { lat: s.lat, lon: s.lon, placeName: s.name });
    }
  };

  const add = () => {
    const p = PRESET_TARGETS[0];
    setDraft((d) => ({
      ...d,
      destinations: [...d.destinations, { id: `d${Date.now().toString(36)}`, label: "Nový cíl", icon: "star", role: "other", placeName: p.name, lat: p.lat, lon: p.lon, priority: d.destinations.length }],
    }));
  };

  const save = () => {
    const parsed = settingsSchema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues.some((i) => i.path[0] === "pass") ? "Odkaz na Brno iD musí začínat https://" : "Zkontroluj nastavení – každý cíl musí mít název.");
      return;
    }
    if (onSave(parsed.data)) onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      tall
      title="Nastavení"
      footer={
        <div className="flex gap-2">
          <button type="button" className="btn-soft" onClick={() => setDraft(structuredClone(DEFAULT_SETTINGS))} aria-label="Obnovit výchozí nastavení">
            <RotateCcw className="h-4 w-4" />
          </button>
          <button type="button" className="btn-primary flex-1" onClick={save}>
            <Save className="h-5 w-5" /> Uložit
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {error && <p className="rounded-xl bg-accent/10 p-3 text-sm font-semibold text-accent">{error}</p>}

        <section>
          <h3 className="mb-2 text-lg font-bold">Oblíbené cíle</h3>
          <div className="space-y-3">
            {dests.map((d, i) => (
              <div key={d.id} className="card space-y-3 p-3">
                <div className="flex gap-2">
                  <select className="input w-auto" value={d.icon} onChange={(e) => setDest(d.id, { icon: e.target.value as Destination["icon"] })} aria-label="Ikona">
                    {DESTINATION_ICONS.map((ic) => (
                      <option key={ic} value={ic}>
                        {ICON_LABELS[ic]}
                      </option>
                    ))}
                  </select>
                  <input className="input" value={d.label} maxLength={32} onChange={(e) => setDest(d.id, { label: e.target.value })} aria-label="Název cíle" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className="label">Role</span>
                    <select className="input" value={d.role} onChange={(e) => setDest(d.id, { role: e.target.value as Destination["role"] })}>
                      <option value="home">Domů</option>
                      <option value="work">Práce / Škola</option>
                      <option value="other">Jiný cíl</option>
                    </select>
                  </label>
                  <label>
                    <span className="label">Místo</span>
                    <select className="input" value="" onChange={(e) => e.target.value && pickPlace(d.id, e.target.value)}>
                      <option value="">{d.placeName}</option>
                      {position && <option value="here">📍 Moje aktuální poloha</option>}
                      <optgroup label="Předvolby">
                        {PRESET_TARGETS.map((p) => (
                          <option key={p.id} value={`preset:${p.id}`}>
                            {p.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Zastávky">
                        {sortedStops.map((s) => (
                          <option key={s.id} value={`stop:${s.id}`}>
                            {s.name}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </label>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="btn-soft min-h-10 flex-1" onClick={() => move(d.id, -1)} disabled={i === 0} aria-label="Posunout výš">
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button type="button" className="btn-soft min-h-10 flex-1" onClick={() => move(d.id, 1)} disabled={i === dests.length - 1} aria-label="Posunout níž">
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    className="btn-soft min-h-10 flex-1 text-accent"
                    onClick={() => setDraft((s) => ({ ...s, destinations: s.destinations.filter((x) => x.id !== d.id) }))}
                    disabled={dests.length <= 1}
                    aria-label="Smazat cíl"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
            {dests.length < 8 && (
              <button type="button" className="btn-soft w-full" onClick={add}>
                <Plus className="h-5 w-5" /> Přidat cíl
              </button>
            )}
          </div>
        </section>

        <section id="salinkarta" className="space-y-3">
          <h3 className="text-lg font-bold">Moje Šalinkarta</h3>
          <p className="text-sm text-muted">Údaje jsou jen pro tvůj přehled v panelu Jízdenka (ukládají se pouze v tomto telefonu).</p>
          <label className="block">
            <span className="label">Platí do</span>
            <input
              type="date"
              className="input"
              value={draft.pass.validTo ?? ""}
              onChange={(e) => setDraft((d) => ({ ...d, pass: { ...d.pass, validTo: e.target.value || null } }))}
            />
          </label>
          <label className="block">
            <span className="label">Typ jízdenky</span>
            <input className="input" placeholder="např. Roční · zóny 100+101" maxLength={60} value={draft.pass.label} onChange={(e) => setDraft((d) => ({ ...d, pass: { ...d.pass, label: e.target.value } }))} />
          </label>
          <label className="block">
            <span className="label">Nosič</span>
            <input className="input" placeholder="např. Apple Pay •• 1234 / Občanka" maxLength={60} value={draft.pass.carrier} onChange={(e) => setDraft((d) => ({ ...d, pass: { ...d.pass, carrier: e.target.value } }))} />
          </label>
          <label className="block">
            <span className="label">Můj odkaz na Brno iD (nepovinné)</span>
            <input
              className="input"
              type="url"
              inputMode="url"
              placeholder="https://www.brnoid.cz/…"
              maxLength={400}
              value={draft.pass.url}
              onChange={(e) => setDraft((d) => ({ ...d, pass: { ...d.pass, url: e.target.value.trim() } }))}
            />
            <span className="mt-1 block text-xs text-muted">Přihlas se v Safari, otevři stránku se Šalinkartou, zkopíruj adresu a vlož ji sem.</span>
          </label>
        </section>

        <section className="space-y-4">
          <h3 className="text-lg font-bold">Výběr zastávky</h3>
          <p className="text-sm text-muted">Efektivní vzdálenost = reálná vzdálenost × koeficient. Nižší koeficient = vyšší priorita.</p>
          <NumberField label="Koeficient šalina" value={draft.weights.tram} step={0.1} min={0.5} max={3} suffix="×" onChange={(v) => setDraft((d) => ({ ...d, weights: { ...d.weights, tram: v } }))} />
          <NumberField label="Koeficient trolejbus" value={draft.weights.trolleybus} step={0.1} min={0.5} max={3} suffix="×" onChange={(v) => setDraft((d) => ({ ...d, weights: { ...d.weights, trolleybus: v } }))} />
          <NumberField label="Koeficient autobus" value={draft.weights.bus} step={0.1} min={0.5} max={3} suffix="×" onChange={(v) => setDraft((d) => ({ ...d, weights: { ...d.weights, bus: v } }))} />
          <NumberField label="Okruh hledání" value={draft.radiusM} step={50} min={200} max={2000} suffix=" m" onChange={(v) => setDraft((d) => ({ ...d, radiusM: v }))} />
          <NumberField label="Rychlost chůze" value={draft.walkSpeedKmh} step={0.1} min={2} max={8} suffix=" km/h" onChange={(v) => setDraft((d) => ({ ...d, walkSpeedKmh: v }))} />
          <NumberField label="Rezerva na cestu ven (budova, výtah…)" value={draft.exitBufferMin} step={1} min={0} max={15} suffix=" min" onChange={(v) => setDraft((d) => ({ ...d, exitBufferMin: v }))} />
          <NumberField label="Koeficient zástavby" value={draft.detour} step={0.05} min={1} max={2} suffix="×" onChange={(v) => setDraft((d) => ({ ...d, detour: v }))} />
        </section>

        <section className="space-y-3">
          <h3 className="text-lg font-bold">Poloha</h3>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-card-2 p-1">
            {(["gps", "simulated"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setDraft((d) => ({ ...d, locationMode: m }))} className={`btn min-h-11 ${draft.locationMode === m ? "bg-card shadow-card" : "text-muted"}`}>
                {m === "gps" ? "GPS" : "Simulace"}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="label">Výchozí simulovaná poloha</span>
            <select className="input" value={draft.simulatedPlaceId} onChange={(e) => setDraft((d) => ({ ...d, simulatedPlaceId: e.target.value }))}>
              {SIMULATED_PLACES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </section>

        <section className="rounded-xl bg-card-2 p-3 text-xs text-muted">
          <p className="font-semibold text-ink">Data</p>
          {status.data ? (
            <p className="mt-1">
              Jízdní řády: {status.data.network.source === "gtfs" ? "GTFS IDS JMK (Kordis)" : "záložní model sítě"} · {status.data.network.stops} zastávek · aktualizace{" "}
              {new Date(status.data.network.generatedAt).toLocaleString("cs-CZ")}
            </p>
          ) : (
            <p className="mt-1">Načítám…</p>
          )}
          <p className="mt-1">Nastavení je uložené jen v tomto zařízení.</p>
        </section>
      </div>
    </BottomSheet>
  );
}
