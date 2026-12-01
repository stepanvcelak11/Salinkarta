"use client";

import { Accessibility, Clock, Coins, Droplets, Footprints, Info, Map as MapIcon, MapPin, Pencil, Plus, QrCode, ScanLine, Star, Toilet, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import type { MyPlaces } from "@/hooks/useMyPlaces";
import { ImportView, ScanView, ShareView } from "../PlacesShare";
import { formatDistance, haversine, walkMinutes } from "@/lib/geo";
import type { AmenitiesResponse, Amenity, LatLon, Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import type { MapPoint } from "../VectorMap";
import { PlacePicker, type PickedPlace } from "../PlacePicker";
import dynamic from "next/dynamic";

const VectorMap = dynamic(() => import("../VectorMap").then((m) => m.VectorMap), { ssr: false, loading: () => <div className="h-64 animate-pulse rounded-2xl bg-card-2" /> });
const MapPicker = dynamic(() => import("../MapPicker").then((m) => m.MapPicker), { ssr: false, loading: () => <div className="h-72 animate-pulse rounded-2xl bg-card-2" /> });

type Tab = "toilet" | "fountain" | "mine";

const KIND_LABEL: Record<Amenity["kind"], string> = { toilet: "WC", fountain: "Pítko", other: "Jiné místo" };
const KIND_SHORT: Record<Amenity["kind"], string> = { toilet: "WC", fountain: "H₂O", other: "i" };
const KIND_COLOR: Record<Amenity["kind"], string> = { toilet: "#7c4dff", fountain: "#1c8bb0", other: "#f59e0b" };
const BRNO: LatLon = { lat: 49.1951, lon: 16.6068 };

interface Props {
  open: boolean;
  onClose: () => void;
  position: LatLon | null;
  stops: Stop[];
  walkSpeedKmh: number;
  detour: number;
  mine: MyPlaces;
}

function emptyPlace(kind: Amenity["kind"], position: LatLon | null): Amenity {
  return {
    id: `my-${Date.now().toString(36)}`,
    kind,
    name: "",
    lat: position?.lat ?? 0,
    lon: position?.lon ?? 0,
    accessible: null,
    fee: null,
    openingHours: null,
    note: "",
    custom: true,
  };
}

/** Formulář pro přidání / úpravu vlastního místa. */
function PlaceForm({ initial, position, stops, onSave, onCancel, onDelete }: { initial: Amenity; position: LatLon | null; stops: Stop[]; onSave: (p: Amenity) => string | null; onCancel: () => void; onDelete?: () => void }) {
  const [p, setP] = useState<Amenity>(initial);
  const [error, setError] = useState<string | null>(null);
  const [loc, setLoc] = useState<PickedPlace | null>(
    initial.lat ? { name: "Uložená poloha", lat: initial.lat, lon: initial.lon } : position ? { name: "Moje poloha (tady)", ...position } : null,
  );

  const [mapOpen, setMapOpen] = useState(false);

  const submit = () => {
    if (!loc) return setError("Vyber, kde místo je.");
    const err = onSave({ ...p, lat: loc.lat, lon: loc.lon, fee: p.fee?.trim() || null, openingHours: p.openingHours?.trim() || null, note: p.note?.trim() || undefined });
    if (err) setError(err);
  };

  return (
    <div className="card space-y-3 p-4">
      <h3 className="font-bold">{initial.name ? "Upravit místo" : "Nové místo"}</h3>
      {error && <p className="rounded-xl bg-accent/10 p-2 text-sm font-semibold text-accent">{error}</p>}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-card-2 p-1">
        {(["toilet", "fountain", "other"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setP({ ...p, kind: k })} className={`btn min-h-9 text-sm ${p.kind === k ? "bg-card shadow-card" : "text-muted"}`}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <input className="input" placeholder="Název (např. WC v kavárně Spolek)" maxLength={60} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
      {mapOpen ? (
        <MapPicker
          initial={loc}
          position={position}
          onCancel={() => setMapOpen(false)}
          onPick={(c) => {
            setLoc({ name: "Vybráno na mapě", ...c });
            setMapOpen(false);
          }}
        />
      ) : (
        <div className="space-y-1.5">
          <PlacePicker label="Kde to je" value={loc?.name ?? ""} stops={stops} position={position} onPick={setLoc} />
          <button type="button" onClick={() => setMapOpen(true)} className="btn-soft min-h-10 w-full text-sm">
            <MapPin className="h-4 w-4 text-accent" /> {loc ? "Upřesnit na mapě" : "Vybrat na mapě"}
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <input className="input" placeholder="Poplatek (např. zdarma)" maxLength={40} value={p.fee ?? ""} onChange={(e) => setP({ ...p, fee: e.target.value })} />
        <input className="input" placeholder="Otevřeno (např. 8–22)" maxLength={80} value={p.openingHours ?? ""} onChange={(e) => setP({ ...p, openingHours: e.target.value })} />
      </div>
      <input className="input" placeholder="Poznámka (např. heslo je na účtence)" maxLength={200} value={p.note ?? ""} onChange={(e) => setP({ ...p, note: e.target.value })} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--accent))]" checked={p.accessible === true} onChange={(e) => setP({ ...p, accessible: e.target.checked ? true : null })} />
        Bezbariérové
      </label>
      <div className="flex gap-2">
        {onDelete && (
          <button type="button" className="btn-soft min-h-11 px-3 text-accent" onClick={onDelete} aria-label="Smazat místo">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
        <button type="button" className="btn-soft min-h-11 flex-1" onClick={onCancel}>
          Zrušit
        </button>
        <button type="button" className="btn-primary flex-1" onClick={submit}>
          Uložit
        </button>
      </div>
    </div>
  );
}

/** Záchrana: nejbližší veřejná WC a pítka + vlastní místa uživatele. */
export function RescueSheet({ open, onClose, position, stops, walkSpeedKmh, detour, mine }: Props) {
  const [tab, setTab] = useState<Tab>("toilet");
  const [editing, setEditing] = useState<Amenity | null>(null);
  const { data, error, loading } = useApi<AmenitiesResponse>(open ? "/api/amenities" : null);
  const [view, setView] = useState<"list" | "share" | "scan">("list");
  const [incoming, setIncoming] = useState<Amenity[] | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [focus, setFocus] = useState<string | null>(null);
  const mapBox = useRef<HTMLDivElement>(null);

  const sorted = useMemo(() => {
    const all = [...mine.places, ...(data?.items ?? [])];
    const list = tab === "mine" ? mine.places : all.filter((i) => i.kind === tab);
    return list.map((i) => ({ ...i, distance: position ? haversine(position, i) : null })).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  }, [data, tab, position, mine.places]);
  const items = tab === "mine" ? sorted : sorted.slice(0, 5);

  // na mapě víc míst než v seznamu (nejbližších 60), vlastní místa zlatě
  const points: MapPoint[] = useMemo(
    () => sorted.slice(0, 60).map((i) => ({ id: i.id, lat: i.lat, lon: i.lon, short: KIND_SHORT[i.kind], label: i.name, color: i.custom ? "#f59e0b" : KIND_COLOR[i.kind] })),
    [sorted],
  );
  const focused = focus ? sorted.find((i) => i.id === focus) ?? null : null;
  const showOnMap = (id: string) => {
    setFocus(id);
    mapBox.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const tabs: { id: Tab; label: string; Icon: typeof Toilet }[] = [
    { id: "toilet", label: "WC", Icon: Toilet },
    { id: "fountain", label: "Pítka", Icon: Droplets },
    { id: "mine", label: "Moje", Icon: Star },
  ];

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        setEditing(null);
        setView("list");
        setIncoming(null);
        onClose();
      }}
      tall
      title="WC & pítka"
      subtitle={position ? "Nejbližší místa podle tvé polohy" : "Bez polohy – seznam není seřazený"}
    >
      <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-card-2 p-1" role="tablist">
        {tabs.map(({ id, label, Icon }) => (
          <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => (setTab(id), setView("list"), setFocus(null))} className={`btn min-h-10 gap-1.5 px-2 text-sm ${tab === id ? "bg-card text-ink shadow-card" : "text-muted"}`}>
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{label}</span>
            {id === "mine" && mine.places.length > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold leading-4 text-white">{mine.places.length}</span>}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {toast && <p className="animate-fade-in rounded-2xl bg-ok/15 p-3 text-sm font-semibold text-ok">{toast}</p>}
        {view === "list" && !editing && (points.length > 0 || position) && (
          <div ref={mapBox} className="scroll-mt-2 space-y-2">
            <VectorMap
              key={tab}
              className="h-64 rounded-2xl"
              center={position ?? points[0] ?? BRNO}
              zoom={15}
              bounds={position ? [position, ...sorted.slice(0, 4)] : points.slice(0, 5)}
              maxBoundsZoom={16.5}
              padding={40}
              user={position}
              points={points}
              focusId={focus}
              onPointClick={setFocus}
              label={`Mapa – ${tab === "toilet" ? "WC" : tab === "fountain" ? "pítka" : "moje místa"} v okolí`}
              role="application"
            />
            {focused && (
              <div className="card flex items-center gap-3 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-black text-white" style={{ background: focused.custom ? "#f59e0b" : KIND_COLOR[focused.kind] }}>
                  {KIND_SHORT[focused.kind]}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold leading-tight">{focused.name}</p>
                  <p className="truncate text-xs text-muted">
                    {[focused.openingHours, focused.fee, focused.accessible ? "bezbariérové" : null].filter(Boolean).join(" · ") || KIND_LABEL[focused.kind]}
                  </p>
                </div>
                {focused.distance !== null && (
                  <p className="shrink-0 text-right text-sm font-bold tabular-nums">
                    {formatDistance(focused.distance)}
                    <span className="flex items-center justify-end gap-0.5 text-xs font-normal text-muted">
                      <Footprints className="h-3 w-3" /> {Math.max(1, Math.ceil(walkMinutes(focused.distance, walkSpeedKmh, detour)))} min
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>
        )}
        {tab === "mine" && !editing && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setView(view === "share" ? "list" : "share")} disabled={mine.places.length === 0} className={`btn min-h-10 text-sm ${view === "share" ? "bg-ink text-bg" : "bg-card-2 text-ink"}`}>
              <QrCode className="h-4 w-4" /> Sdílet QR
            </button>
            <button type="button" onClick={() => (setView(view === "scan" ? "list" : "scan"), setIncoming(null))} className={`btn min-h-10 text-sm ${view === "scan" ? "bg-ink text-bg" : "bg-card-2 text-ink"}`}>
              <ScanLine className="h-4 w-4" /> Načíst QR
            </button>
          </div>
        )}
        {tab === "mine" && view === "share" && <ShareView places={mine.places} />}
        {tab === "mine" && view === "scan" && !incoming && <ScanView onPlaces={setIncoming} />}
        {tab === "mine" && incoming && (
          <ImportView
            places={incoming}
            existing={mine.places}
            onCancel={() => (setIncoming(null), setView("list"))}
            onConfirm={(p) => {
              const n = mine.addMany(p);
              setIncoming(null);
              setView("list");
              setToast(`Přidáno ${n} ${n === 1 ? "místo" : n < 5 ? "místa" : "míst"} 🎉`);
              window.setTimeout(() => setToast(null), 3000);
            }}
          />
        )}
        {editing ? (
          <PlaceForm
            key={editing.id}
            initial={editing}
            position={position}
            stops={stops}
            onCancel={() => setEditing(null)}
            onSave={(p) => {
              const err = mine.upsert(p);
              if (!err) setEditing(null);
              return err;
            }}
            onDelete={mine.places.some((x) => x.id === editing.id) ? () => (mine.remove(editing.id), setEditing(null)) : undefined}
          />
        ) : (
          <button type="button" onClick={() => setEditing(emptyPlace(tab === "fountain" ? "fountain" : tab === "mine" ? "other" : "toilet", position))} className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line py-3 text-sm font-semibold text-muted active:bg-card-2">
            <Plus className="h-4 w-4" /> Přidat vlastní místo
          </button>
        )}

        {loading && !data && tab !== "mine" && <div className="h-24 animate-pulse rounded-2xl bg-card-2" />}
        {error && !data && tab !== "mine" && <p className="card p-4 text-sm text-muted">{error}</p>}
        {tab === "mine" && items.length === 0 && !editing && (
          <p className="card p-4 text-sm text-muted">Zatím tu nic nemáš. Přidej si oblíbené WC, pítka nebo jiná užitečná místa – uloží se jen v tvém telefonu.</p>
        )}

        {items.map((i) => (
          <article key={i.id} className={`card p-3.5 ${i.custom ? "ring-1 ring-amber-500/40" : ""}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold leading-tight">{i.name}</p>
                {i.custom && (
                  <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-amber-500">
                    <Star className="h-3 w-3" /> moje · {KIND_LABEL[i.kind]}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-start gap-2">
                {i.distance !== null && (
                  <p className="text-right text-sm font-semibold tabular-nums">
                    {formatDistance(i.distance)}
                    <span className="block text-xs font-normal text-muted">{Math.max(1, Math.ceil(walkMinutes(i.distance, walkSpeedKmh, detour)))} min pěšky</span>
                  </p>
                )}
                {i.custom && (
                  <button type="button" onClick={() => setEditing(i)} className="rounded-full bg-card-2 p-2 text-muted" aria-label="Upravit místo">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {i.accessible !== null && (
                <span className={`chip ${i.accessible ? "bg-bus/10 text-bus" : "bg-card-2 text-muted"}`}>
                  <Accessibility className="h-3.5 w-3.5" /> {i.accessible ? "bezbariérové" : "není bezbariérové"}
                </span>
              )}
              {i.fee && (
                <span className="chip bg-card-2 text-ink">
                  <Coins className="h-3.5 w-3.5" /> {i.fee}
                </span>
              )}
              {i.openingHours && (
                <span className="chip bg-card-2 text-ink">
                  <Clock className="h-3.5 w-3.5" /> {i.openingHours}
                </span>
              )}
            </div>
            {i.note && <p className="mt-2 line-clamp-2 text-xs text-muted">{i.note}</p>}
            <button type="button" onClick={() => showOnMap(i.id)} className={`btn mt-3 min-h-9 w-full text-[13px] ${focus === i.id ? "bg-ink text-bg" : "bg-card-2 text-ink"}`}>
              <MapIcon className="h-4 w-4" /> {focus === i.id ? "Ukázáno na mapě" : "Ukázat na mapě"}
            </button>
          </article>
        ))}

        {data && tab !== "mine" && data.source !== "data.brno" && (
          <p className="flex items-start gap-1.5 px-1 text-xs text-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {tab === "toilet" ? "Otevřená data o veřejných WC v Brně nejsou – seznam je orientační. Svoje ověřená místa si přidej výše." : "Část údajů je ze záložního seznamu."}
          </p>
        )}
        {!position && (
          <p className="flex items-center gap-1.5 px-1 text-xs text-muted">
            <MapPin className="h-3.5 w-3.5" /> Zapni polohu, ať vidíš nejbližší místa.
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
