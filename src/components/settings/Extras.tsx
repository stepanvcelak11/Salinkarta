"use client";

import { ArrowDown, ArrowUp, BellRing, Check, Copy, Download, EyeOff, Plus, QrCode, ScanLine, Share2, Smartphone, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isPinStyle, meElement } from "@/lib/map/userMarker";
import { backupUrl, decodeBackup, encodeBackup, extractBackup } from "@/lib/backup";
import { offlineInfo, prefetchOffline, prefetchTiles, type OfflineInfo } from "@/lib/offline/lazy";
import { askNotify, notifyPermission, type NotifyPermission } from "@/lib/notify";
import { ACCENT_RGB, ACCENTS, HOME_BLOCKS, ME_COLORS, ME_DEFAULTS, ME_EMOJI, ME_STYLES, resolveMe, type MeColor, type MeCustom, type MeLook, type MeStyle, type Destination, type HomeBlock, type Settings } from "@/lib/settings";
import type { Amenity } from "@/lib/types";
import { ScanView } from "../PlacesShare";

const DAYS = ["Ne", "Po", "Út", "St", "Čt", "Pá", "So"];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const parseHm = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : 0;
};

/** Kdy má být cíl na úvodní obrazovce první (např. Po–Pá 7:00–9:00). */
export function WhenRules({ rules, onChange }: { rules: Destination["when"]; onChange: (r: Destination["when"]) => void }) {
  const set = (i: number, patch: Partial<Destination["when"][number]>) => onChange(rules.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <div>
      <span className="label">Ukázat první (nepovinné)</span>
      <div className="space-y-2">
        {rules.map((r, i) => (
          <div key={i} className="space-y-2 rounded-xl bg-card p-2">
            <div className="flex gap-1">
              {ORDER.map((d) => {
                const on = r.days.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set(i, { days: on ? r.days.filter((x) => x !== d) : [...r.days, d] })}
                    className={`h-8 flex-1 rounded-lg text-[11px] font-bold ${on ? "bg-accent text-white" : "bg-card-2 text-muted"}`}
                  >
                    {DAYS[d]}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 text-sm">
              <input type="time" className="input py-1.5" value={hhmm(r.from)} onChange={(e) => set(i, { from: parseHm(e.target.value) })} aria-label="Od" />
              <span className="text-muted">–</span>
              <input type="time" className="input py-1.5" value={hhmm(r.to)} onChange={(e) => set(i, { to: parseHm(e.target.value) })} aria-label="Do" />
              <button type="button" className="btn-soft h-9 min-h-9 w-9 shrink-0 p-0" onClick={() => onChange(rules.filter((_, k) => k !== i))} aria-label="Smazat pravidlo">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
        {rules.length < 4 && (
          <button type="button" className="btn-soft min-h-9 w-full text-xs" onClick={() => onChange([...rules, { days: [1, 2, 3, 4, 5], from: 7 * 60, to: 9 * 60 }])}>
            <Plus className="h-4 w-4" /> Přidat čas (např. všední dny 7:00–9:00)
          </button>
        )}
      </div>
      <p className="mt-1 text-[11px] text-muted">V tu dobu bude cíl na úvodní obrazovce první a označený „teď“. Bez pravidla se to BrnoGo učí samo podle toho, kam kdy jezdíš.</p>
    </div>
  );
}

/** Odkaz „rovnou spoje do cíle“ – ikona na ploše telefonu. */
export function ShortcutButton({ d }: { d: Destination }) {
  const [done, setDone] = useState(false);
  const [help, setHelp] = useState(false);
  const url = typeof window === "undefined" ? "" : `${window.location.origin}/?${new URLSearchParams({ jet: d.id, n: d.label, lat: d.lat.toFixed(5), lon: d.lon.toFixed(5), m: d.placeName })}`;
  const ios = typeof navigator !== "undefined" && /iPhone|iPad/.test(navigator.userAgent);
  const share = async () => {
    setHelp(true);
    try {
      if (navigator.share) await navigator.share({ title: `BrnoGo – ${d.label}`, url });
      else {
        await navigator.clipboard.writeText(url);
        setDone(true);
        window.setTimeout(() => setDone(false), 2000);
      }
    } catch {
      /* zrušeno */
    }
  };
  return (
    <div>
      <button type="button" className="btn-soft min-h-9 w-full text-xs" onClick={share}>
        {done ? <Check className="h-4 w-4 text-ok" /> : <Smartphone className="h-4 w-4" />} Ikona „{d.label}“ na plochu telefonu
      </button>
      {help && (
        <p className="mt-1 rounded-lg bg-card p-2 text-[11px] leading-snug text-muted">
          {ios
            ? "Odkaz otevři v Safari a dej Sdílet → Přidat na plochu. Klepnutím na ikonu se hned ukážou spoje do cíle (odkaz si cíl pamatuje sám)."
            : "Odkaz otevři v Chrome a dej ⋮ → Přidat na plochu. Na Androidu jsou navíc „Domů“ a „Do práce“ i po podržení ikony BrnoGo."}
        </p>
      )}
    </div>
  );
}

/** Vzhled: motiv, barva, velikost písma, animace. */
export function AppearanceEditor({ value, onChange }: { value: Settings["appearance"]; onChange: (a: Settings["appearance"]) => void }) {
  return (
    <>
      <div>
        <span className="label">Motiv</span>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-card-2 p-1">
          {(
            [
              ["system", "Podle telefonu"],
              ["light", "Světlý"],
              ["dark", "Tmavý"],
            ] as const
          ).map(([t, l]) => (
            <button key={t} type="button" onClick={() => onChange({ ...value, theme: t })} className={`btn min-h-10 px-1 text-xs ${value.theme === t ? "bg-card shadow-card" : "text-muted"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className="label">Barva zvýraznění</span>
        <div className="flex flex-wrap gap-2">
          {ACCENTS.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => onChange({ ...value, accent: a })}
              aria-label={ACCENT_RGB[a][2]}
              aria-pressed={value.accent === a}
              className={`flex h-10 w-10 items-center justify-center rounded-full ring-offset-2 ring-offset-card transition ${value.accent === a ? "ring-2 ring-ink" : ""}`}
              style={{ background: `rgb(${ACCENT_RGB[a][0]})` }}
            >
              {value.accent === a && <Check className="h-5 w-5 text-white" />}
            </button>
          ))}
        </div>
      </div>
      <label className="block">
        <span className="label">Velikost písma · {Math.round(value.textScale * 100)} %</span>
        <input type="range" min={0.85} max={1.6} step={0.05} value={value.textScale} onChange={(e) => onChange({ ...value, textScale: Number(e.target.value) })} className="w-full accent-[rgb(var(--accent))]" />
        <span className="flex justify-between text-[11px] text-muted">
          <span>menší</span>
          <span>výchozí</span>
          <span>velké (lepší čitelnost)</span>
        </span>
      </label>
      <button type="button" role="switch" aria-checked={value.contrast === "high"} onClick={() => onChange({ ...value, contrast: value.contrast === "high" ? "normal" : "high" })} className="flex w-full items-center gap-3 rounded-xl bg-card-2 p-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Vysoký kontrast</span>
          <span className="mt-0.5 block text-xs text-muted">Tmavší popisky, výrazné okraje a zvýraznění vybraného tlačítka – líp čitelné na slunci.</span>
        </span>
        <span className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${value.contrast === "high" ? "bg-ok" : "bg-line"}`} aria-hidden>
          <span className={`h-5 w-5 rounded-full bg-white shadow transition ${value.contrast === "high" ? "translate-x-5" : ""}`} />
        </span>
      </button>
      <button type="button" role="switch" aria-checked={value.reduceMotion} onClick={() => onChange({ ...value, reduceMotion: !value.reduceMotion })} className="flex w-full items-center gap-3 rounded-xl bg-card-2 p-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Bez animací</span>
          <span className="mt-0.5 block text-xs text-muted">Žádné pohyblivé efekty (úvodní šalina, sníh…), šetří baterii.</span>
        </span>
        <span className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${value.reduceMotion ? "bg-ok" : "bg-line"}`} aria-hidden>
          <span className={`h-5 w-5 rounded-full bg-white shadow transition ${value.reduceMotion ? "translate-x-5" : ""}`} />
        </span>
      </button>
    </>
  );
}

/** Tlačítko pro povolení notifikací (upozornění na cestě). */
export function NotifyButton() {
  const [perm, setPerm] = useState<NotifyPermission>("default");
  useEffect(() => setPerm(notifyPermission()), []);
  if (perm === "granted") return <p className="flex items-center gap-1.5 text-xs font-semibold text-ok"><Check className="h-4 w-4" /> Notifikace jsou povolené</p>;
  if (perm === "unsupported")
    return <p className="text-[11px] text-muted">Tenhle prohlížeč notifikace neumí{/iPhone|iPad/.test(typeof navigator === "undefined" ? "" : navigator.userAgent) ? " – na iPhonu fungují jen v aplikaci přidané na plochu (iOS 16.4+)" : ""}. Upozorním vibrací a zvukem.</p>;
  return (
    <button type="button" className="btn-soft min-h-10 w-full text-sm" onClick={() => askNotify().then(setPerm)} disabled={perm === "denied"}>
      <BellRing className="h-4 w-4" /> {perm === "denied" ? "Notifikace jsou zakázané v nastavení telefonu" : "Povolit notifikace"}
    </button>
  );
}

/** Přenos nastavení do jiného telefonu (QR kód / odkaz) a načtení z jiného telefonu. */
export function BackupPanel({ settings, places, onImport }: { settings: Settings; places: Amenity[]; onImport: (s: Settings, p: Amenity[]) => void }) {
  const [mode, setMode] = useState<"none" | "show" | "scan">("none");
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const url = typeof window === "undefined" ? "" : backupUrl(window.location.origin, encodeBackup(settings, places));

  useEffect(() => {
    if (mode !== "show") return;
    let alive = true;
    import("qrcode")
      .then((m) => m.default.toDataURL(url, { margin: 1, width: 720, errorCorrectionLevel: "L", color: { dark: "#14171F", light: "#FFFFFF" } }))
      .then((d) => alive && setQr(d))
      .catch(() => alive && setQr(null));
    return () => {
      alive = false;
    };
  }, [mode, url]);

  const accept = (raw: string) => {
    const code = extractBackup(raw);
    const b = code ? decodeBackup(code) : null;
    if (!b) return false;
    if (window.confirm(`Načíst nastavení z jiného telefonu? Přepíše se to současné (${b.settings.destinations.length} cílů${b.places.length ? `, ${b.places.length} vlastních míst se přidá` : ""}).`)) {
      onImport(b.settings, b.places);
      setMode("none");
    }
    return true;
  };

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: "Moje nastavení BrnoGo", url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* zrušeno */
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={`btn min-h-11 text-sm ${mode === "show" ? "bg-ink text-bg" : "bg-card-2"}`} onClick={() => setMode(mode === "show" ? "none" : "show")}>
          <QrCode className="h-4 w-4" /> Odeslat
        </button>
        <button type="button" className={`btn min-h-11 text-sm ${mode === "scan" ? "bg-ink text-bg" : "bg-card-2"}`} onClick={() => setMode(mode === "scan" ? "none" : "scan")}>
          <ScanLine className="h-4 w-4" /> Načíst
        </button>
      </div>
      {mode === "show" && (
        <div className="space-y-2 text-center">
          <div className="mx-auto w-full max-w-[280px] rounded-2xl bg-white p-3">{qr ? <img src={qr} alt="QR kód s nastavením" className="w-full" /> : <div className="aspect-square animate-pulse rounded-xl bg-zinc-200" />}</div>
          <p className="text-xs text-muted">Na druhém telefonu v BrnoGo: Nastavení → Přenos do jiného telefonu → Načíst. Přenesou se cíle, lišta, Šalinkarta, vzhled{places.length ? ` a ${places.length} vlastních míst` : ""}.</p>
          <div className="flex gap-2">
            <button type="button" className="btn-primary flex-1" onClick={share}>
              <Share2 className="h-4 w-4" /> Poslat odkaz
            </button>
            <button
              type="button"
              className="btn-soft min-h-11 px-4"
              aria-label="Kopírovat odkaz"
              onClick={() =>
                navigator.clipboard.writeText(url).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                }, () => {})
              }
            >
              {copied ? <Check className="h-4 w-4 text-ok" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
          <p className="text-[11px] text-muted">Pozor: odkaz obsahuje i tvoje místa (Domů, Práce). Posílej ho jen sobě nebo lidem, kterým věříš.</p>
        </div>
      )}
      {mode === "scan" && <ScanView accept={accept} title="Namiř na QR kód z druhého telefonu" />}
    </div>
  );
}

/** Stav offline jízdního řádu v telefonu + ruční stažení. */
export function OfflineStatus() {
  const [info, setInfo] = useState<OfflineInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => setInfo(offlineInfo()), []);
  const download = async () => {
    setBusy(true);
    setFailed(false);
    const ok = await prefetchOffline(true);
    // podklad mapy Brna dostahuje na pozadí
    if (ok) void prefetchTiles([], true);
    setBusy(false);
    setFailed(!ok);
    setInfo(offlineInfo());
  };
  return (
    <div className="mt-2 space-y-1.5">
      <p>
        <b className="text-ink">Offline jízdní řád:</b>{" "}
        {info ? `uložený v telefonu (${info.stops} zastávek, ${info.patterns} tras, data z ${new Date(info.generatedAt).toLocaleDateString("cs-CZ")}). Bez signálu funguje hledání spojů, odjezdy, noční rozjezd, dojezdová mapa a vozy jezdí podle jízdního řádu (bez zpoždění).` : "zatím nestažený."}
      </p>
      <button type="button" className="btn-soft min-h-8 w-full text-xs" onClick={download} disabled={busy}>
        <Download className={`h-3.5 w-3.5 ${busy ? "animate-bounce" : ""}`} /> {busy ? "Stahuji…" : info ? "Aktualizovat jízdní řád" : "Stáhnout jízdní řád do telefonu"}
      </button>
      {failed && <p className="text-accent">Stažení se nepovedlo – zkus to s připojením k internetu.</p>}
    </div>
  );
}

const BLOCK_META: Record<HomeBlock, { label: string; hint: string }> = {
  search: { label: "Hledání spojení", hint: "pole „Kam pojedeš?“ a mapa" },
  alerts: { label: "Mimořádnosti", hint: "jen když se týkají tvých linek" },
  stop: { label: "Moje zastávka", hint: "nejbližší zastávka, linky, odjezdy" },
  destinations: { label: "Oblíbené cíle", hint: "spoje jedním klepnutím" },
  notices: { label: "Upozornění dopředu", hint: "plánované výluky, konec Šalinkarty" },
  stats: { label: "Moje MHD", hint: "kolik jsi tento měsíc najezdil" },
  night: { label: "Poslední rozjezd domů", hint: "noční linky a kdy vyrazit" },
};

/** Co je na úvodní obrazovce a v jakém pořadí. */
export function HomeLayoutEditor({ value, onChange }: { value: Settings["home"]; onChange: (h: Settings["home"]) => void }) {
  const shown = value.blocks;
  const hidden = HOME_BLOCKS.filter((b) => !shown.includes(b));
  const move = (b: HomeBlock, dir: -1 | 1) => {
    const list = [...shown];
    const i = list.indexOf(b), j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    onChange({ ...value, blocks: list });
  };
  return (
    <>
      <div>
        <span className="label">Na obrazovce (shora dolů)</span>
        <ul className="space-y-1.5">
          {shown.map((b, i) => (
            <li key={b} className="flex items-center gap-2 rounded-xl bg-card-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{BLOCK_META[b].label}</span>
                <span className="block truncate text-[11px] text-muted">{BLOCK_META[b].hint}</span>
              </span>
              <button type="button" className="btn-soft h-8 min-h-8 w-8 bg-card p-0" onClick={() => move(b, -1)} disabled={i === 0} aria-label={`${BLOCK_META[b].label} výš`}>
                <ArrowUp className="h-4 w-4" />
              </button>
              <button type="button" className="btn-soft h-8 min-h-8 w-8 bg-card p-0" onClick={() => move(b, 1)} disabled={i === shown.length - 1} aria-label={`${BLOCK_META[b].label} níž`}>
                <ArrowDown className="h-4 w-4" />
              </button>
              <button type="button" className="btn-soft h-8 min-h-8 w-8 bg-card p-0 text-muted" onClick={() => onChange({ ...value, blocks: shown.filter((x) => x !== b) })} aria-label={`Skrýt ${BLOCK_META[b].label}`}>
                <EyeOff className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </div>
      {hidden.length > 0 && (
        <div>
          <span className="label">Skryté – klepnutím přidáš</span>
          <div className="flex flex-wrap gap-1.5">
            {hidden.map((b) => (
              <button key={b} type="button" className="chip bg-card-2 py-1.5 text-ink" onClick={() => onChange({ ...value, blocks: [...shown, b] })}>
                <Plus className="h-3.5 w-3.5" /> {BLOCK_META[b].label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div>
        <span className="label">Oblíbené cíle</span>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-card-2 p-1">
          {(
            [
              ["comfy", "Velké dlaždice"],
              ["compact", "Kompaktní seznam"],
            ] as const
          ).map(([d, l]) => (
            <button key={d} type="button" onClick={() => onChange({ ...value, density: d })} className={`btn min-h-9 text-xs ${value.density === d ? "bg-card shadow-card" : "text-muted"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className="label">Poslední rozjezd domů</span>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-card-2 p-1">
          {(
            [
              ["always", "Pořád"],
              ["evening", "Jen večer a v noci"],
            ] as const
          ).map(([d, l]) => (
            <button key={d} type="button" onClick={() => onChange({ ...value, night: d })} className={`btn min-h-9 text-xs ${value.night === d ? "bg-card shadow-card" : "text-muted"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export const ME_LABEL: Record<MeStyle, string> = { pulse: "Vlnky", radar: "Radar", arrow: "Šipka", neon: "Neon", vehicle: "Vozidlo", avatar: "Postavička", heart: "Srdce", star: "Hvězda", orbit: "Planeta", pin: "Špendlík" };
const ME_COLOR_LABEL: Record<MeColor, string> = { blue: "Modrá", red: "Červená", green: "Zelená", purple: "Fialová", orange: "Oranžová", yellow: "Žlutá", pink: "Růžová", teal: "Tyrkysová", black: "Černá" };
const MAP_BG =
  "linear-gradient(90deg,transparent 46%,rgb(var(--line)/.9) 46%,rgb(var(--line)/.9) 54%,transparent 54%),linear-gradient(0deg,transparent 30%,rgb(var(--line)/.7) 30%,rgb(var(--line)/.7) 36%,transparent 36%),rgb(var(--card-2))";

/** Živý náhled značky mé polohy na kousku „mapy“. */
function MePreview({ look, h = 84 }: { look: MeLook; h?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(look);
  useEffect(() => {
    ref.current?.replaceChildren(meElement(look));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // špendlíky mají špičku v místě polohy → posunout dolů, ať se vejdou
  return <div ref={ref} className="pointer-events-none flex items-center justify-center" style={{ height: h, paddingTop: isPinStyle(look.style) ? 30 : 0 }} />;
}

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div>
      <span className="label">{label}</span>
      <div className="grid gap-1 rounded-xl bg-card-2 p-1" style={{ gridTemplateColumns: `repeat(${options.length},minmax(0,1fr))` }} role="radiogroup" aria-label={label}>
        {options.map(([v, t]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`min-h-8 truncate rounded-lg px-1 text-xs font-bold ${value === v ? "bg-card text-ink shadow-sm" : "text-muted"}`}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ on, title, onChange }: { on: boolean; title: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center gap-3 rounded-xl bg-card-2 p-3 text-left">
      <span className="min-w-0 flex-1 text-sm font-semibold">{title}</span>
      <span className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${on ? "bg-ok" : "bg-line"}`} aria-hidden>
        <span className={`h-5 w-5 rounded-full bg-white shadow transition ${on ? "translate-x-5" : ""}`} />
      </span>
    </button>
  );
}

type MeSettings = Settings["me"];

/** Vzhled mé polohy na mapě: 10 stylů, každý si pamatuje vlastní úpravy. */
export function MeLookEditor({ value, onChange }: { value: MeSettings; onChange: (v: MeSettings) => void }) {
  const cur = resolveMe(value);
  const st = value.style;
  const set = (patch: Partial<MeCustom>) => onChange({ ...value, custom: { ...value.custom, [st]: { ...(value.custom[st] ?? {}), ...patch } } });
  const changed = !!value.custom[st] && Object.keys(value.custom[st]!).length > 0;
  return (
    <div className="space-y-3">
      <div>
        <span className="label">Moje poloha na mapě</span>
        <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Vzhled mé polohy">
          {ME_STYLES.map((s) => {
            const on = st === s;
            return (
              <button key={s} type="button" role="radio" aria-checked={on} aria-label={ME_LABEL[s]} onClick={() => onChange({ ...value, style: s })} className={`min-w-0 overflow-hidden rounded-xl text-center transition ${on ? "ring-2 ring-accent" : "ring-1 ring-line"}`}>
                <span className="block overflow-hidden" style={{ background: MAP_BG }}>
                  <span className="block origin-center scale-[.72]">
                    <MePreview look={resolveMe(value, s)} h={72} />
                  </span>
                </span>
                <span className={`block truncate px-0.5 py-0.5 text-[10px] font-bold ${on ? "text-accent" : "text-muted"}`}>{ME_LABEL[s]}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 rounded-2xl p-3 ring-1 ring-line">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-extrabold">Upravit: {ME_LABEL[st]}</p>
          {changed && (
            <button type="button" className="chip bg-card-2 text-muted" onClick={() => onChange({ ...value, custom: { ...value.custom, [st]: {} } })}>
              Výchozí
            </button>
          )}
        </div>
        <div className="overflow-hidden rounded-xl" style={{ background: MAP_BG }}>
          <MePreview look={cur} h={110} />
        </div>
        {!(st === "neon" && cur.rainbow) && (
          <div>
            <span className="label">Barva</span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Barva">
              {(Object.keys(ME_COLORS) as MeColor[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={cur.color === c}
                  aria-label={ME_COLOR_LABEL[c]}
                  onClick={() => set({ color: c })}
                  className={`h-8 w-8 rounded-full border-2 border-white shadow ${cur.color === c ? "ring-2 ring-ink ring-offset-2 ring-offset-card" : ""}`}
                  style={{ background: ME_COLORS[c] }}
                />
              ))}
            </div>
          </div>
        )}
        <Seg label="Velikost" value={cur.size} options={[["s", "Malá"], ["m", "Střední"], ["l", "Velká"]]} onChange={(size) => set({ size })} />
        <Seg label="Animace" value={cur.speed} options={[["off", "Vypnutá"], ["slow", "Pomalá"], ["normal", "Běžná"], ["fast", "Rychlá"]]} onChange={(speed) => set({ speed })} />
        {st === "vehicle" && <Seg label="Vozidlo" value={cur.vehicle} options={[["tram", "Šalina"], ["trolleybus", "Trolejbus"], ["bus", "Autobus"]]} onChange={(vehicle) => set({ vehicle })} />}
        {st === "avatar" && (
          <div>
            <span className="label">Postavička</span>
            <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Postavička">
              {ME_EMOJI.map((e) => (
                <button key={e} type="button" role="radio" aria-checked={cur.emoji === e} onClick={() => set({ emoji: e })} className={`flex h-10 items-center justify-center rounded-xl text-xl ${cur.emoji === e ? "bg-accent/15 ring-2 ring-accent" : "bg-card-2"}`}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}
        {st === "pin" && (
          <label className="block">
            <span className="label">Text ve špendlíku (max. 3 znaky)</span>
            <input className="input" value={cur.initials} maxLength={3} onChange={(e) => set({ initials: e.target.value.slice(0, 3) })} placeholder={ME_DEFAULTS.pin.initials} />
          </label>
        )}
        {st === "arrow" && (
          <>
            <Toggle on={cur.cone} title="Kužel pohledu" onChange={(cone) => set({ cone })} />
            <p className="text-xs text-muted">Šipka ukazuje, kam jdeš: při chůzi podle GPS, na místě podle kompasu (pokud ho telefon nabízí).</p>
          </>
        )}
        {st === "neon" && <Toggle on={cur.rainbow} title="Duhový kroužek" onChange={(rainbow) => set({ rainbow })} />}
      </div>
    </div>
  );
}
