"use client";

import { clearDelays, delayStats } from "@/lib/delays";
import { ArrowDown, BatteryMedium, Sparkles, ArrowUp, BellRing, House, ChevronDown, Gauge, LayoutGrid, Map as MapIcon, MapPin, Minus, Navigation, Palette, Plus, RotateCcw, Check, Smartphone, Star, Ticket, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApi } from "@/hooks/useApi";
import { PRESET_TARGETS, SIMULATED_PLACES } from "@/lib/places";
import { DEFAULT_SETTINGS, DESTINATION_ICONS, DOCK_ITEMS, DOCK_MAX, settingsSchema, type Destination, type DockItem, type Settings } from "@/lib/settings";
import { TRAVEL_STYLE_PARAMS } from "@/lib/travelStyle";
import type { LatLon, Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { DOCK_META } from "../BottomBar";
import { DestinationIcon, ICON_LABELS } from "../DestinationIcon";
import { PlacePicker } from "../PlacePicker";
import { TravelStyleSlider } from "../TravelStyleSlider";
import { AppearanceEditor, ME_LABEL, MeLookEditor, BackupPanel, HomeLayoutEditor, NotifyButton, OfflineStatus, ShortcutButton, WhenRules } from "../settings/Extras";
import { applyAppearance } from "@/lib/appearance";
import { clearHabits, pickCounts } from "@/lib/habits";
import type { Amenity } from "@/lib/types";

interface Props {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onSave: (s: Settings) => boolean;
  stops: Stop[];
  position: LatLon | null;
  focusSection?: string | null;
  /** vlastní místa (pro přenos do jiného telefonu) */
  places: Amenity[];
  onImport: (s: Settings, places: Amenity[]) => void;
}

interface Status {
  network: { source: string; origin: string; generatedAt: string; stops: number; patterns: number };
}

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

type SectionId = "cile" | "lista" | "salinkarta" | "cestovani" | "zastavky" | "poloha" | "mapa" | "vzhled" | "baterie" | "domov" | "upozorneni" | "prenos";

function Switch({ checked, onChange, title, hint }: { checked: boolean; onChange: (v: boolean) => void; title: string; hint: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-start gap-3 rounded-xl bg-card-2 p-3 text-left">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block text-xs text-muted">{hint}</span>
      </span>
      <span className={`mt-0.5 flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${checked ? "bg-ok" : "bg-line"}`} aria-hidden>
        <span className={`h-5 w-5 rounded-full bg-white shadow transition ${checked ? "translate-x-5" : ""}`} />
      </span>
    </button>
  );
}

/** barva ikony podle sekce – v dlouhém nastavení se líp hledá */
const SECTION_TINT: Record<SectionId, string> = {
  cile: "bg-rose-500/15 text-rose-500",
  domov: "bg-accent/10 text-accent",
  lista: "bg-sky-500/15 text-sky-500",
  salinkarta: "bg-red-500/15 text-red-500",
  cestovani: "bg-emerald-500/15 text-emerald-500",
  upozorneni: "bg-amber-500/15 text-amber-500",
  zastavky: "bg-teal-500/15 text-teal-500",
  poloha: "bg-blue-500/15 text-blue-500",
  vzhled: "bg-violet-500/15 text-violet-500",
  baterie: "bg-green-500/15 text-green-600",
  mapa: "bg-lime-500/15 text-lime-600",
  prenos: "bg-slate-500/15 text-slate-500",
};

function Section({ id, open, onToggle, Icon, title, summary, children }: { id: SectionId; open: boolean; onToggle: (id: SectionId) => void; Icon: typeof Star; title: string; summary: string; children: ReactNode }) {
  return (
    <section id={id} className="card scroll-mt-2 overflow-hidden p-0">
      <button type="button" onClick={() => onToggle(id)} aria-expanded={open} className="flex w-full items-center gap-3 p-3.5 text-left transition active:bg-card-2">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${SECTION_TINT[id]}`}>
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold">{title}</span>
          <span className="block truncate text-xs text-muted">{summary}</span>
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="animate-expand space-y-4 border-t border-line/70 p-3.5">{children}</div>}
    </section>
  );
}

/** Nastavení: oblíbené cíle, koeficienty dopravy, chůze a výchozí poloha (uloženo v localStorage). */
function DelayMemory() {
  const [st, setSt] = useState(() => (typeof window === "undefined" ? null : delayStats()));
  if (!st || !st.samples) return null;
  return (
    <div className="flex items-center gap-2 rounded-xl bg-card-2 p-2.5 text-xs text-muted">
      <span className="flex-1">
        Naučeno: {st.connections} {st.connections === 1 ? "spoj" : st.connections < 5 ? "spoje" : "spojů"}, {st.samples} měření
      </span>
      <button
        type="button"
        className="btn-soft min-h-8 px-2.5 text-xs"
        onClick={() => {
          clearDelays();
          setSt(delayStats());
        }}
      >
        <Trash2 className="h-3.5 w-3.5" /> Zapomenout
      </button>
    </div>
  );
}

export function SettingsSheet({ open, onClose, settings, onSave, stops, position, focusSection, places, onImport }: Props) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [error, setError] = useState<string | null>(null);
  const status = useApi<Status>(open ? "/api/status" : null);
  const [openSec, setOpenSec] = useState<SectionId | null>(null);
  const [editDest, setEditDest] = useState<string | null>(null);
  const toggle = (id: SectionId) => setOpenSec((c) => (c === id ? null : id));

  useEffect(() => {
    if (open) {
      setDraft(structuredClone(settings));
      setError(null);
      setEditDest(null);
      setOpenSec((focusSection as SectionId | null) ?? null);
    }
    // jen při otevření – změny se ukládají průběžně (a nesmí zavírat rozbalenou sekci)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // průběžné ukládání: každá platná změna se hned uloží (bez tlačítka Uložit)
  const firstDraft = useRef(true);
  useEffect(() => {
    if (!open) {
      firstDraft.current = true;
      return;
    }
    if (firstDraft.current) {
      firstDraft.current = false;
      return;
    }
    const parsed = settingsSchema.safeParse(draft);
    if (parsed.success) {
      setError(null);
      onSave(parsed.data);
    } else setError(parsed.error.issues.some((i) => i.path[0] === "pass") ? "Odkaz na Brno iD musí začínat https:// – zatím neuloženo." : "Každý cíl musí mít název – zatím neuloženo.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  useEffect(() => {
    if (!open || !focusSection) return;
    const t = window.setTimeout(() => document.getElementById(focusSection)?.scrollIntoView({ behavior: "smooth", block: "start" }), 350);
    return () => window.clearTimeout(t);
  }, [open, focusSection]);

  const dests = [...draft.destinations].sort((a, b) => a.priority - b.priority);

  // vzhled hned při výběru
  useEffect(() => {
    if (open) applyAppearance(draft.appearance);
  }, [open, draft.appearance]);
  const [habitCounts, setHabitCounts] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    if (open) setHabitCounts(pickCounts());
  }, [open]);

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

  const add = () => {
    const p = PRESET_TARGETS[0];
    const id = `d${Date.now().toString(36)}`;
    setEditDest(id);
    setDraft((d) => ({
      ...d,
      destinations: [...d.destinations, { id, label: "Nový cíl", icon: "star", role: "other", placeName: p.name, lat: p.lat, lon: p.lon, priority: d.destinations.length, stops: [], when: [] }],
    }));
  };

  const dock = draft.dock;
  const toggleDock = (it: DockItem) =>
    setDraft((d) => ({ ...d, dock: d.dock.includes(it) ? d.dock.filter((x) => x !== it) : d.dock.length < DOCK_MAX ? [...d.dock, it] : d.dock }));
  const moveDock = (it: DockItem, dir: -1 | 1) =>
    setDraft((d) => {
      const list = [...d.dock];
      const i = list.indexOf(it);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return d;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...d, dock: list };
    });


  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      tall
      title="Nastavení"
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-soft"
            onClick={() => window.confirm("Vrátit všechno nastavení na výchozí? Cíle, lišta i vzhled se přepíšou.") && setDraft(structuredClone(DEFAULT_SETTINGS))}
            aria-label="Obnovit výchozí nastavení"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button type="button" className="btn-primary flex-1" onClick={onClose}>
            <Check className="h-5 w-5" /> Hotovo
          </button>
        </div>
      }
    >
      <div className="space-y-2.5">
        {error && <p className="rounded-xl bg-accent/10 p-3 text-sm font-semibold text-accent">{error}</p>}

        <h3 className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-muted">Moje Brno</h3>
        <Section id="cile" open={openSec === "cile"} onToggle={toggle} Icon={Star} title="Oblíbené cíle" summary={dests.map((d) => d.label).join(" · ") || "Žádné cíle"}>
          <div className="space-y-2">
            {dests.map((d, i) =>
              editDest !== d.id ? (
                <button key={d.id} type="button" onClick={() => setEditDest(d.id)} className="flex w-full items-center gap-3 rounded-xl bg-card-2 p-2.5 text-left transition active:scale-[.98]">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-card text-accent">
                    <DestinationIcon icon={d.icon} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{d.label}</span>
                    <span className="block truncate text-xs text-muted">
                      {d.placeName}
                      {d.stops.length ? ` · ${d.stops.length} zast.` : ""}
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-accent">Upravit</span>
                </button>
              ) : (
              <div key={d.id} className="space-y-3 rounded-xl bg-card-2/60 p-3 ring-1 ring-accent/30">
                <div className="flex items-center gap-2">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
                    <DestinationIcon icon={d.icon} className="h-5 w-5" />
                  </span>
                  <input className="input font-semibold" value={d.label} maxLength={32} onChange={(e) => setDest(d.id, { label: e.target.value })} aria-label="Název cíle" placeholder="Název cíle" />
                </div>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Ikona">
                  {DESTINATION_ICONS.map((ic) => (
                    <button
                      key={ic}
                      type="button"
                      role="radio"
                      aria-checked={d.icon === ic}
                      aria-label={ICON_LABELS[ic]}
                      onClick={() => setDest(d.id, { icon: ic })}
                      className={`flex h-9 w-9 items-center justify-center rounded-xl transition ${d.icon === ic ? "bg-accent text-white" : "bg-card text-muted"}`}
                    >
                      <DestinationIcon icon={ic} className="h-4 w-4" />
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-card p-1" role="radiogroup" aria-label="Role">
                  {(
                    [
                      ["home", "Domů"],
                      ["work", "Práce/Škola"],
                      ["other", "Jiný"],
                    ] as const
                  ).map(([r, l]) => (
                    <button key={r} type="button" role="radio" aria-checked={d.role === r} onClick={() => setDest(d.id, { role: r })} className={`btn min-h-8 px-1 text-xs ${d.role === r ? "bg-accent text-white" : "text-muted"}`}>
                      {l}
                    </button>
                  ))}
                </div>
                <PlacePicker label="Místo" value={d.placeName} stops={stops} position={position} onPick={(p) => setDest(d.id, { lat: p.lat, lon: p.lon, placeName: p.name })} />
                <div>
                  <span className="label">Zastávky pro tento cíl (nepovinné)</span>
                  {d.stops.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {d.stops.map((st) => (
                        <span key={st.id} className="chip bg-card-2 py-1.5 text-ink">
                          {st.name}
                          <button type="button" onClick={() => setDest(d.id, { stops: d.stops.filter((x) => x.id !== st.id) })} className="ml-0.5 text-muted" aria-label={`Odebrat ${st.name}`}>
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {d.stops.length < 4 && (
                    <PlacePicker
                      label=""
                      value=""
                      buttonText={d.stops.length ? "Přidat další zastávku…" : "Přidat zastávku (třeba šalina i autobus)…"}
                      stopsOnly
                      stops={stops}
                      position={null}
                      onPick={(p) => p.stopId && !d.stops.some((x) => x.id === p.stopId) && setDest(d.id, { stops: [...d.stops, { id: p.stopId, name: p.name }] })}
                    />
                  )}
                  <p className="mt-1 text-[11px] text-muted">Bez zastávek hledám všechny zastávky do ~650 m od místa. Se zastávkami si při hledání vybereš, na kterou jet.</p>
                </div>
                <WhenRules rules={d.when ?? []} onChange={(when) => setDest(d.id, { when })} />
                <ShortcutButton d={d} />
                <div className="flex gap-2">
                  <button type="button" className="btn-soft min-h-9 flex-1" onClick={() => move(d.id, -1)} disabled={i === 0} aria-label="Posunout výš">
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button type="button" className="btn-soft min-h-9 flex-1" onClick={() => move(d.id, 1)} disabled={i === dests.length - 1} aria-label="Posunout níž">
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    className="btn-soft min-h-9 flex-1 text-accent"
                    onClick={() => setDraft((s) => ({ ...s, destinations: s.destinations.filter((x) => x.id !== d.id) }))}
                    disabled={dests.length <= 1}
                    aria-label="Smazat cíl"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button type="button" className="btn-primary min-h-9 flex-1" onClick={() => setEditDest(null)}>
                    Hotovo
                  </button>
                </div>
              </div>
              ),
            )}
            {dests.length < 8 && (
              <button type="button" className="btn-soft w-full" onClick={add}>
                <Plus className="h-5 w-5" /> Přidat cíl
              </button>
            )}
          </div>
        </Section>

        <Section
          id="domov"
          open={openSec === "domov"}
          onToggle={toggle}
          Icon={House}
          title="Úvodní obrazovka"
          summary={`${draft.home.blocks.length} bloků · ${draft.home.density === "compact" ? "kompaktní cíle" : "velké dlaždice"}${draft.smartOrder ? " · učí se" : ""}`}
        >
          <div>
            <span className="label">Rozložení</span>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-card-2 p-1" role="radiogroup" aria-label="Rozložení úvodní obrazovky">
              {(
                [
                  ["classic", "Karty"],
                  ["map", "Mapa (zkušební)"],
                ] as const
              ).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={draft.layout === v} onClick={() => setDraft((d) => ({ ...d, layout: v }))} className={`btn min-h-10 px-1 text-xs ${draft.layout === v ? "bg-card shadow-card" : "text-muted"}`}>
                  {l}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-muted">
              {draft.layout === "map" ? "Za vším je živá mapa okolí s vozy, karty se vysouvají zespodu. Na tabletu a počítači jsou karty vlevo a mapa vpravo." : "Klasické karty pod sebou. Na tabletu a počítači ve dvou sloupcích."}
            </p>
          </div>
          <HomeLayoutEditor value={draft.home} onChange={(home) => setDraft((d) => ({ ...d, home }))} />
          <button type="button" className="btn-soft min-h-9 w-full text-xs" onClick={() => {
              onSave({ ...draft, onboarded: false });
              onClose();
            }}>
            <Sparkles className="h-3.5 w-3.5" /> Spustit úvodního průvodce znovu
          </button>
          <Switch
            checked={draft.smartOrder}
            onChange={(v) => setDraft((d) => ({ ...d, smartOrder: v }))}
            title="Učit se moje cesty"
            hint="Podle toho, kdy který cíl otevíráš, dám ten pravděpodobný nahoru (ráno Práce, v pátek večer Centrum…). Vlastní časy u cílů mají přednost."
          />
          {habitCounts.size > 0 && (
            <div className="rounded-xl bg-card-2 p-3 text-xs">
              <p className="font-semibold">Co už vím</p>
              <ul className="mt-1 space-y-0.5 text-muted">
                {dests
                  .filter((d) => habitCounts.get(d.id))
                  .map((d) => (
                    <li key={d.id}>
                      {d.label}: {habitCounts.get(d.id)}× otevřeno
                    </li>
                  ))}
              </ul>
              <button
                type="button"
                className="btn-soft mt-2 min-h-8 w-full text-xs"
                onClick={() => {
                  clearHabits();
                  setHabitCounts(new Map());
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> Zapomenout naučené
              </button>
            </div>
          )}
        </Section>

        <Section id="lista" open={openSec === "lista"} onToggle={toggle} Icon={LayoutGrid} title="Spodní lišta" summary={dock.length ? dock.map((x) => DOCK_META[x].label).join(" · ") : "Jen Nastavení"}>
          <p className="text-xs text-muted">Vyber až {DOCK_MAX} nástroje, které chceš mít po ruce. Nastavení zůstává vždy vpravo.</p>
          {dock.length > 0 && (
            <ol className="space-y-1.5">
              {dock.map((it, i) => {
                const m = DOCK_META[it];
                return (
                  <li key={it} className="flex items-center gap-2 rounded-xl bg-card-2 p-2">
                    <span className="w-4 text-center text-xs font-bold text-muted">{i + 1}</span>
                    <m.Icon className={`h-5 w-5 ${m.tint}`} />
                    <span className="flex-1 text-sm font-semibold">{m.label}</span>
                    <button type="button" className="btn-soft h-8 min-h-8 w-8 p-0" onClick={() => moveDock(it, -1)} disabled={i === 0} aria-label={`${m.label} doleva`}>
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button type="button" className="btn-soft h-8 min-h-8 w-8 p-0" onClick={() => moveDock(it, 1)} disabled={i === dock.length - 1} aria-label={`${m.label} doprava`}>
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button type="button" className="btn-soft h-8 min-h-8 w-8 p-0 text-accent" onClick={() => toggleDock(it)} aria-label={`Odebrat ${m.label}`}>
                      <Minus className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          {DOCK_ITEMS.some((it) => !dock.includes(it)) && (
            <div>
              <span className="label">Přidat</span>
              <div className="grid grid-cols-2 gap-1.5">
                {DOCK_ITEMS.filter((it) => !dock.includes(it)).map((it) => {
                  const m = DOCK_META[it];
                  const full = dock.length >= DOCK_MAX;
                  return (
                    <button key={it} type="button" disabled={full} onClick={() => toggleDock(it)} className="flex items-center gap-2 rounded-xl border border-line/70 p-2 text-left transition active:scale-[.98] disabled:opacity-40">
                      <m.Icon className={`h-5 w-5 shrink-0 ${m.tint}`} />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{m.label}</span>
                        <span className="block truncate text-[11px] text-muted">{m.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {dock.length >= DOCK_MAX && <p className="mt-1.5 text-[11px] text-muted">Lišta je plná – nejdřív něco odeber.</p>}
            </div>
          )}
        </Section>

        <Section
          id="salinkarta"
          open={openSec === "salinkarta"}
          onToggle={toggle}
          Icon={Ticket}
          title="Moje Šalinkarta"
          summary={draft.pass.validTo ? `Platí do ${new Date(draft.pass.validTo).toLocaleDateString("cs-CZ")}${draft.pass.label ? ` · ${draft.pass.label}` : ""}` : "Nevyplněno"}
        >
          <p className="text-xs text-muted">Jen pro tvůj přehled v panelu Jízdenka (uloženo pouze v tomto telefonu).</p>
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
        </Section>

        <h3 className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-muted">Na cestě</h3>
        <Section
          id="cestovani"
          open={openSec === "cestovani"}
          onToggle={toggle}
          Icon={Navigation}
          title="Cestování"
          summary={`${TRAVEL_STYLE_PARAMS[draft.travelStyle].label} · chůze ${draft.walkSpeedKmh.toLocaleString("cs-CZ")} km/h${draft.exitBufferMin ? ` · +${draft.exitBufferMin} min ven` : ""}`}
        >
          <TravelStyleSlider value={draft.travelStyle} onChange={(st) => setDraft((d) => ({ ...d, travelStyle: st }))} />
          <NumberField label="Rychlost chůze" value={draft.walkSpeedKmh} step={0.1} min={2} max={8} suffix=" km/h" onChange={(v) => setDraft((d) => ({ ...d, walkSpeedKmh: v }))} />
          <NumberField label="Rezerva na cestu ven (budova, výtah…)" value={draft.exitBufferMin} step={1} min={0} max={15} suffix=" min" onChange={(v) => setDraft((d) => ({ ...d, exitBufferMin: v }))} />
          <Switch
            checked={draft.weatherAware}
            onChange={(v) => setDraft((d) => ({ ...d, weatherAware: v }))}
            title="Zohlednit počasí"
            hint="Když prší, sněží nebo mrzne, dám nahoru spoj s nejkratší chůzí a ukážu, která nástupiště mají budku."
          />
          <Switch
            checked={draft.accessible}
            onChange={(v) => setDraft((d) => ({ ...d, accessible: v }))}
            title="Bezbariérově (kočárek, vozík, hůl)"
            hint="Na přestupy počítám o polovinu delší docházku a +2 min rezervu, varuju před vozy s vysokou podlahou a v kartě vozu ukážu, kde je nízkopodlažní část."
          />
          <Switch
            checked={draft.learnDelays}
            onChange={(v) => setDraft((d) => ({ ...d, learnDelays: v }))}
            title="Učit se zpoždění mých spojů"
            hint="Pamatuju si, s jakým zpožděním tvoje spoje opravdu jezdí (jen v telefonu), a u spoje ukážu „obvykle +3 min“. Stačí pár dní běžného ježdění."
          />
          <DelayMemory />
        </Section>

        <Section
          id="upozorneni"
          open={openSec === "upozorneni"}
          onToggle={toggle}
          Icon={BellRing}
          title="Upozornění na cestě"
          summary={[draft.alerts.leaveLeadMin ? `„Vyraz“ ${draft.alerts.leaveLeadMin} min předem` : "„Vyraz“ přesně", draft.alerts.alight ? "budík na výstup" : null, draft.alerts.transfer ? "přestupy" : null].filter(Boolean).join(" · ")}
        >
          <p className="text-xs text-muted">Platí pro cestu spuštěnou tlačítkem „Jedu tímto“ u spoje.</p>
          <NumberField label="Upozornit „Vyraz teď“ předem" value={draft.alerts.leaveLeadMin} step={1} min={0} max={10} suffix=" min" onChange={(v) => setDraft((d) => ({ ...d, alerts: { ...d.alerts, leaveLeadMin: v } }))} />
          <Switch checked={draft.alerts.alight} onChange={(v) => setDraft((d) => ({ ...d, alerts: { ...d.alerts, alight: v } }))} title="Budík na výstup" hint="Zavibruje a cinkne zastávku před tou, kde vystupuješ – i když usneš v nočním rozjezdu." />
          <Switch checked={draft.alerts.transfer} onChange={(v) => setDraft((d) => ({ ...d, alerts: { ...d.alerts, transfer: v } }))} title="Hlídat přestupy" hint="Podle zpoždění obou vozů poznám, že přestup nestihneš, a hned ukážu náhradu." />
          <Switch checked={draft.alerts.keepAwake} onChange={(v) => setDraft((d) => ({ ...d, alerts: { ...d.alerts, keepAwake: v } }))} title="Displej svítí během cesty" hint="Telefon BrnoGo neuspí, takže upozornění přijdou určitě (stojí trochu baterie)." />
          <NotifyButton />
        </Section>

        <Section id="zastavky" open={openSec === "zastavky"} onToggle={toggle} Icon={Gauge} title="Výběr nejbližší zastávky" summary={`Okruh ${draft.radiusM} m · šalina ${draft.weights.tram}× · trolejbus ${draft.weights.trolleybus}× · bus ${draft.weights.bus}×`}>
          <p className="text-xs text-muted">Pro pokročilé. Efektivní vzdálenost = skutečná × koeficient; nižší koeficient = zastávka má přednost.</p>
          <NumberField label="Šalina" value={draft.weights.tram} step={0.1} min={0.5} max={3} suffix="×" onChange={(v) => setDraft((d) => ({ ...d, weights: { ...d.weights, tram: v } }))} />
          <NumberField label="Trolejbus" value={draft.weights.trolleybus} step={0.1} min={0.5} max={3} suffix="×" onChange={(v) => setDraft((d) => ({ ...d, weights: { ...d.weights, trolleybus: v } }))} />
          <NumberField label="Autobus" value={draft.weights.bus} step={0.1} min={0.5} max={3} suffix="×" onChange={(v) => setDraft((d) => ({ ...d, weights: { ...d.weights, bus: v } }))} />
          <NumberField label="Okruh hledání" value={draft.radiusM} step={50} min={200} max={2000} suffix=" m" onChange={(v) => setDraft((d) => ({ ...d, radiusM: v }))} />
          <NumberField label="Koeficient zástavby (oklika ulicemi)" value={draft.detour} step={0.05} min={1} max={2} suffix="×" onChange={(v) => setDraft((d) => ({ ...d, detour: v }))} />
        </Section>

        <Section
          id="poloha"
          open={openSec === "poloha"}
          onToggle={toggle}
          Icon={MapPin}
          title="Poloha"
          summary={draft.locationMode === "gps" ? "GPS" : `Simulace · ${SIMULATED_PLACES.find((p) => p.id === draft.simulatedPlaceId)?.name ?? ""}`}
        >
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
        </Section>

        <h3 className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-muted">Vzhled a mapa</h3>
        <Section
          id="vzhled"
          open={openSec === "vzhled"}
          onToggle={toggle}
          Icon={Palette}
          title="Vzhled"
          summary={`${draft.appearance.theme === "system" ? "Podle telefonu" : draft.appearance.theme === "dark" ? "Tmavý" : "Světlý"} · písmo ${Math.round(draft.appearance.textScale * 100)} %${draft.appearance.reduceMotion ? " · bez animací" : ""}`}
        >
          <AppearanceEditor value={draft.appearance} onChange={(appearance) => setDraft((d) => ({ ...d, appearance }))} />
        </Section>

        <Section
          id="baterie"
          open={openSec === "baterie"}
          onToggle={toggle}
          Icon={BatteryMedium}
          title="Úspora baterie"
          summary={draft.eco === "on" ? "úsporný režim zapnutý" : draft.eco === "off" ? "vypnuto" : "automaticky při slabé baterii"}
        >
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-card-2 p-1" role="radiogroup" aria-label="Úsporný režim">
            {([["auto", "Automaticky"], ["on", "Zapnuto"], ["off", "Vypnuto"]] as const).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={draft.eco === v} onClick={() => setDraft((d) => ({ ...d, eco: v }))} className={`rounded-lg py-2 text-xs font-bold ${draft.eco === v ? "bg-card text-ink shadow-sm" : "text-muted"}`}>
                {l}
              </button>
            ))}
          </div>
          <p className="px-1 text-xs text-muted">
            Úsporný režim vypne nekonečné animace (poloha, tečky „živě“) a průhledné rozmazání, vozy v mapě se překreslují řidčeji, mapa se kreslí v nižším rozlišení a GPS běží v úsporném
            režimu (přesná jen během hlídané cesty). <b className="text-ink">Automaticky</b> se zapne pod 20 % baterie, když telefon nenabíjíš (pokud to prohlížeč umí zjistit – Android/Chrome ano, iPhone ne).
          </p>
          <p className="px-1 text-xs text-muted">Vždy (i bez úsporného režimu): GPS je přesná jen 2 min po otevření a během cesty, skrytá aplikace nepoužívá GPS ani živý stream, mapa kreslí jen vozy ve výřezu.</p>
        </Section>

        <Section
          id="mapa"
          open={openSec === "mapa"}
          onToggle={toggle}
          Icon={MapIcon}
          title="Mapa"
          summary={[draft.liveVehicles ? "živé vozy" : "bez vozů", draft.reachMap ? "dojezdová mapa" : null, `poloha: ${ME_LABEL[draft.me.style].toLowerCase()}`].filter(Boolean).join(" · ")}
        >
          <MeLookEditor value={draft.me} onChange={(me) => setDraft((d) => ({ ...d, me }))} />
          <Switch
            checked={draft.liveVehicles}
            onChange={(v) => setDraft((d) => ({ ...d, liveVehicles: v }))}
            title="Živé polohy vozů"
            hint="Šaliny, trolejbusy a busy se v mapách hýbou podle skutečné polohy (aktualizace ~10 s)."
          />
          <Switch
            checked={draft.reachMap}
            onChange={(v) => setDraft((d) => ({ ...d, reachMap: v }))}
            title="Dojezdová mapa „Kam to stihnu?“"
            hint="Ve velké mapě přibude tlačítko, které obarví, kam se odsud dostaneš za 10, 20 a 30 minut."
          />
        </Section>

        <h3 className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-muted">Záloha</h3>
        <Section id="prenos" open={openSec === "prenos"} onToggle={toggle} Icon={Smartphone} title="Přenos do jiného telefonu" summary="QR kód nebo odkaz s celým nastavením">
          <BackupPanel
            settings={settings}
            places={places}
            onImport={(s2, p) => {
              onImport(s2, p);
              onClose();
            }}
          />
        </Section>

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
          <p className="mt-1">Změny se ukládají hned. Nastavení je jen v tomto zařízení.</p>
          <OfflineStatus />
        </section>
      </div>
    </BottomSheet>
  );
}
