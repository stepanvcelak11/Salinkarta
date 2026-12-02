"use client";

import { Clock, Leaf, Route, Timer, Trash2, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { clearLogs, computeStats, loadLogs, type TripLog } from "@/lib/trip";
import { computeBadges, riddenGeo } from "@/lib/achievements";
import type { Mode } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { LineBadge } from "../LineBadge";

const RiddenMap = dynamic(
  () => import("../RiddenMap").then((m) => m.RiddenMap),
  {
    ssr: false,
    loading: () => <div className="h-64 animate-pulse rounded-2xl bg-card-2" />,
  },
);

const fmtNum = (n: number, d = 0) =>
  n.toLocaleString("cs-CZ", {
    maximumFractionDigits: d,
    minimumFractionDigits: 0,
  });
const hours = (min: number) =>
  min < 90 ? `${Math.round(min)} min` : `${fmtNum(min / 60, 1)} h`;

function Tile({
  Icon,
  value,
  label,
  tint,
}: {
  Icon: typeof Clock;
  value: string;
  label: string;
  tint: string;
}) {
  return (
    <div className="card p-3">
      <Icon className={`h-5 w-5 ${tint}`} />
      <p className="mt-1.5 text-2xl font-extrabold tabular-nums leading-none">
        {value}
      </p>
      <p className="mt-1 text-[11px] font-semibold text-muted">{label}</p>
    </div>
  );
}

type Range = "month" | "year" | "all";

/** „Můj rok v MHD“: kolik jsem najezdil, nejčastější linky, ušetřené CO₂… */
export function StatsSheet({
  open,
  onClose,
  lineModes = {},
}: {
  open: boolean;
  onClose: () => void;
  lineModes?: Record<string, Mode>;
}) {
  const [tab, setTab] = useState<"stats" | "badges" | "map">("stats");
  const [logs, setLogs] = useState<TripLog[]>([]);
  const [range, setRange] = useState<Range>("year");
  useEffect(() => {
    if (open) setLogs(loadLogs());
  }, [open]);

  const now = new Date();
  const filtered = useMemo(() => {
    const from =
      range === "month"
        ? new Date(now.getFullYear(), now.getMonth(), 1).getTime()
        : range === "year"
          ? new Date(now.getFullYear(), 0, 1).getTime()
          : 0;
    return logs.filter((l) => l.dep >= from);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logs, range]);
  const s = useMemo(() => computeStats(filtered), [filtered]);
  // odznaky a mapa vždy ze všech cest
  const badges = useMemo(
    () => computeBadges(logs, lineModes),
    [logs, lineModes],
  );
  const ridden = useMemo(() => riddenGeo(logs).segments, [logs]);
  const doneBadges = badges.filter((b) => b.done).length;
  const maxHour = Math.max(1, ...s.byHour);
  const totalLegs = s.byMode.tram + s.byMode.trolleybus + s.byMode.bus || 1;
  const rangeLabel =
    range === "month"
      ? now.toLocaleDateString("cs-CZ", { month: "long" })
      : range === "year"
        ? `rok ${now.getFullYear()}`
        : "celkem";

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      tall
      title="Moje MHD"
      subtitle={`Statistiky cest · ${rangeLabel}`}
    >
      <div className="space-y-3">
        <div
          className="grid grid-cols-3 gap-1 rounded-xl bg-card-2 p-1"
          role="tablist"
          aria-label="Moje MHD"
        >
          {(
            [
              ["stats", "Statistiky"],
              ["badges", `Odznaky ${doneBadges}/${badges.length}`],
              ["map", "Projeté Brno"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`btn min-h-10 px-1 text-xs ${tab === k ? "bg-card shadow-card" : "text-muted"}`}
            >
              {l}
            </button>
          ))}
        </div>

        {tab === "badges" && (
          <ul className="grid grid-cols-2 gap-2">
            {badges.map((b) => (
              <li
                key={b.id}
                className={`card p-3 ${b.done ? "" : "opacity-75"}`}
              >
                <p
                  className={`text-3xl ${b.done ? "" : "grayscale"}`}
                  aria-hidden
                >
                  {b.emoji}
                </p>
                <p className="mt-1 text-sm font-extrabold leading-tight">
                  {b.title} {b.done && <span className="text-ok">✓</span>}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted">
                  {b.desc}
                </p>
                {!b.done && (
                  <>
                    <span
                      className="mt-2 block h-1.5 overflow-hidden rounded-full bg-card-2"
                      aria-hidden
                    >
                      <span
                        className="block h-full rounded-full bg-accent"
                        style={{ width: `${b.progress * 100}%` }}
                      />
                    </span>
                    <p className="mt-1 text-[10px] font-semibold tabular-nums text-muted">
                      {b.progressText}
                    </p>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        {tab === "map" && (
          <div className="space-y-2">
            {open && <RiddenMap logs={logs} />}
            <p className="px-1 text-xs text-muted">
              {ridden
                ? `${ridden} projetých úseků mezi zastávkami. Čím častěji úsekem jezdíš, tím je čára tlustší.`
                : "Až pojedeš s „Jedu tímto“, tvoje trasy se tu vybarví."}
            </p>
          </div>
        )}

        {tab === "stats" && (
          <>
            <div
              className="grid grid-cols-3 gap-1 rounded-xl bg-card-2 p-1"
              role="radiogroup"
              aria-label="Období"
            >
              {(["month", "year", "all"] as Range[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={range === r}
                  onClick={() => setRange(r)}
                  className={`btn min-h-9 text-sm ${range === r ? "bg-card shadow-card" : "text-muted"}`}
                >
                  {r === "month" ? "Měsíc" : r === "year" ? "Rok" : "Vše"}
                </button>
              ))}
            </div>

            {s.trips === 0 ? (
              <div className="card p-5 text-center">
                <p className="text-4xl">🚋</p>
                <p className="mt-2 font-bold">Zatím tu nic není</p>
                <p className="mt-1 text-sm text-muted">
                  U spoje klepni na <b>„Jedu tímto“</b> – BrnoGo tě provede
                  cestou (budík na výstup, hlídání přestupu) a cestu sem
                  započítá.
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-700 p-4 text-white shadow-card">
                  <p className="text-sm font-semibold text-white/80">
                    Najezdil jsi
                  </p>
                  <p className="text-4xl font-extrabold tabular-nums">
                    {fmtNum(s.km, 1)} km
                  </p>
                  <p className="mt-1 text-sm text-white/85">
                    za {s.trips}{" "}
                    {s.trips === 1 ? "cestu" : s.trips < 5 ? "cesty" : "cest"}{" "}
                    ve {s.days} {s.days === 1 ? "dni" : "dnech"}
                    {s.km >= 40
                      ? ` · to je ${fmtNum(s.km / 205, 1)}× Brno–Praha`
                      : s.km >= 3
                        ? ` · ${fmtNum(s.km / 1.4, 0)}× Česká–Hlavní nádraží`
                        : ""}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Tile
                    Icon={Clock}
                    value={hours(s.rideMin)}
                    label="ve voze"
                    tint="text-bus"
                  />
                  <Tile
                    Icon={Timer}
                    value={hours(s.waitMin)}
                    label="čekání na přestupech"
                    tint="text-warn"
                  />
                  <Tile
                    Icon={Leaf}
                    value={`${fmtNum(s.co2SavedKg, 1)} kg`}
                    label="CO₂ ušetřeno proti autu"
                    tint="text-ok"
                  />
                  <Tile
                    Icon={TrendingUp}
                    value={`${Math.round(s.onTimeShare * 100)} %`}
                    label={`dojezdů včas · průměrně +${fmtNum(s.avgLate, 1)} min`}
                    tint="text-accent"
                  />
                </div>

                <section className="card p-3">
                  <p className="text-sm font-bold">Nejčastější linky</p>
                  <ul className="mt-2 space-y-1.5">
                    {s.topLines.map((l) => (
                      <li
                        key={l.line}
                        className="flex items-center gap-2 text-sm"
                      >
                        <LineBadge
                          line={l.line}
                          mode={l.mode}
                          night={/^N/i.test(l.line)}
                          size="sm"
                        />
                        <span className="h-2 flex-1 overflow-hidden rounded-full bg-card-2">
                          <span
                            className={`block h-full rounded-full ${l.mode === "tram" ? "bg-tram" : l.mode === "trolleybus" ? "bg-trolley" : "bg-bus"}`}
                            style={{
                              width: `${(l.n / s.topLines[0].n) * 100}%`,
                            }}
                          />
                        </span>
                        <span className="w-8 text-right font-bold tabular-nums">
                          {l.n}×
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div
                    className="mt-3 flex h-2.5 overflow-hidden rounded-full"
                    aria-label="Podíl druhů dopravy"
                  >
                    <span
                      className="bg-tram"
                      style={{ width: `${(s.byMode.tram / totalLegs) * 100}%` }}
                    />
                    <span
                      className="bg-trolley"
                      style={{
                        width: `${(s.byMode.trolleybus / totalLegs) * 100}%`,
                      }}
                    />
                    <span
                      className="bg-bus"
                      style={{ width: `${(s.byMode.bus / totalLegs) * 100}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-muted">
                    šalina {Math.round((s.byMode.tram / totalLegs) * 100)} % ·
                    trolejbus{" "}
                    {Math.round((s.byMode.trolleybus / totalLegs) * 100)} % ·
                    autobus {Math.round((s.byMode.bus / totalLegs) * 100)} %
                  </p>
                </section>

                <section className="card p-3">
                  <p className="text-sm font-bold">Kdy jezdíš</p>
                  <div
                    className="mt-2 flex h-20 items-end gap-[2px]"
                    aria-label="Cesty podle hodiny dne"
                  >
                    {s.byHour.map((n, h) => (
                      <span
                        key={h}
                        className="flex-1 rounded-t bg-accent/70"
                        style={{
                          height: `${Math.max(n ? 8 : 2, (n / maxHour) * 100)}%`,
                          opacity: n ? 1 : 0.25,
                        }}
                        title={`${h}:00 – ${n}×`}
                      />
                    ))}
                  </div>
                  <div className="mt-1 flex justify-between text-[10px] text-muted">
                    <span>0</span>
                    <span>6</span>
                    <span>12</span>
                    <span>18</span>
                    <span>23</span>
                  </div>
                </section>

                {(s.topRoute || s.longest) && (
                  <section className="card space-y-1.5 p-3 text-sm">
                    {s.topRoute && (
                      <p className="flex items-start gap-2">
                        <Route className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                        <span>
                          Nejčastěji: <b>{s.topRoute.from}</b> →{" "}
                          <b>{s.topRoute.to}</b> ({s.topRoute.n}×)
                        </span>
                      </p>
                    )}
                    {s.longest && (
                      <p className="flex items-start gap-2">
                        <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                        <span>
                          Nejdelší cesta: {fmtNum(s.longest.km, 1)} km (
                          {s.longest.lines.join(" → ")}),{" "}
                          {new Date(s.longest.dep).toLocaleDateString("cs-CZ")}
                        </span>
                      </p>
                    )}
                  </section>
                )}
                <p className="px-1 text-[11px] leading-snug text-muted">
                  Počítají se cesty spuštěné tlačítkem „Jedu tímto“. Kilometry
                  jsou podle zastávek na trase, CO₂ proti jízdě autem (~130 g/km
                  na osobu) a MHD (šalina a trolejbus ~25 g, autobus ~70 g). Vše
                  jen v tomto telefonu.
                </p>
                <button
                  type="button"
                  className="btn-soft min-h-9 w-full text-xs text-muted"
                  onClick={() => {
                    if (window.confirm("Smazat všechny uložené cesty?")) {
                      clearLogs();
                      setLogs([]);
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Smazat historii cest
                </button>
              </>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}
