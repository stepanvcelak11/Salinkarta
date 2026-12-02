"use client";

import { Link2, Maximize, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { formatClock } from "@/lib/time";
import type { DeparturesResponse, Stop } from "@/lib/types";
import { LineBadge } from "./LineBadge";

/**
 * Odjezdová tabule přes celou obrazovku – třeba na starý tablet na zeď v předsíni.
 * Displej nezhasne, data se obnovují samy, odkaz ?tabule=… otevře rovnou tabuli.
 */
export function DepartureBoard({ stop, onClose }: { stop: Stop; onClose: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const { data, error } = useApi<DeparturesResponse>(`/api/departures?stop=${encodeURIComponent(stop.id)}&limit=40&horizon=120`, 30_000);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    // displej nezhasne, dokud je tabule otevřená
    let lock: WakeLockSentinel | null = null;
    const grab = () => {
      if (document.visibilityState === "visible" && "wakeLock" in navigator) navigator.wakeLock.request("screen").then((l) => (lock = l)).catch(() => {});
    };
    grab();
    document.addEventListener("visibilitychange", grab);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.clearInterval(t);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", grab);
      void lock?.release().catch(() => {});
      document.body.style.overflow = prev;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, [onClose]);

  const items = (data?.departures ?? []).filter((d) => d.departure >= now - 30_000).slice(0, 16);
  const clock = new Date(now).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Prague" });

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-[#0b0d12] text-white" role="dialog" aria-modal="true" aria-label={`Odjezdová tabule ${stop.name}`}>
      <header className="flex items-center gap-3 border-b border-white/10 px-4 pb-3 pt-safe sm:px-8">
        <div className="min-w-0 flex-1 pt-3">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-white/50">Odjezdy</p>
          <h1 className="truncate text-2xl font-extrabold sm:text-4xl">{stop.name}</h1>
        </div>
        <p className="pt-3 text-3xl font-extrabold tabular-nums text-[#FFD400] sm:text-5xl" aria-label={`Je ${clock}`}>
          {clock}
        </p>
        <div className="flex gap-1.5 pt-3">
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10"
            aria-label="Zkopírovat odkaz na tabuli"
            onClick={() => {
              const url = `${location.origin}/?tabule=${encodeURIComponent(stop.id)}`;
              void navigator.clipboard?.writeText(url).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            <Link2 className="h-5 w-5" />
          </button>
          {typeof document !== "undefined" && document.fullscreenEnabled && (
            <button type="button" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10" aria-label="Celá obrazovka" onClick={() => void document.documentElement.requestFullscreen().catch(() => {})}>
              <Maximize className="h-5 w-5" />
            </button>
          )}
          <button type="button" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10" aria-label="Zavřít tabuli" onClick={onClose}>
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>
      {copied && <p className="bg-[#FFD400] px-4 py-1.5 text-center text-sm font-bold text-black">Odkaz zkopírován – otevři ho na tabletu a tabule naběhne sama.</p>}
      <ul className="grid flex-1 auto-rows-min content-start gap-x-8 overflow-hidden px-4 py-2 sm:px-8 lg:grid-cols-2">
        {items.map((d) => {
          const min = Math.max(0, Math.round((d.departure - now) / 60_000));
          return (
            <li key={d.id} className="flex items-center gap-4 border-b border-white/10 py-3">
              <LineBadge line={d.line} mode={d.mode} night={d.night} size="lg" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xl font-bold sm:text-2xl">{d.headsign}</span>
                <span className="block text-sm text-white/50">
                  {formatClock(d.departure)}
                  {d.platform?.code ? ` · nástupiště ${d.platform.code}` : ""}
                </span>
              </span>
              <span className={`shrink-0 text-right text-3xl font-extrabold tabular-nums sm:text-4xl ${min <= 1 ? "animate-pulse text-[#FFD400]" : ""}`}>
                {min <= 0 ? "teď" : <>{min}<span className="ml-0.5 text-base font-bold text-white/50">min</span></>}
              </span>
            </li>
          );
        })}
        {data && items.length === 0 && <li className="py-10 text-center text-xl text-white/60">V nejbližších 2 hodinách odsud nic nejede.</li>}
        {!data && !error && <li className="py-10 text-center text-xl text-white/60">Načítám odjezdy…</li>}
        {error && !data && <li className="py-10 text-center text-xl text-white/60">{error}</li>}
      </ul>
      <p className="px-4 pb-safe pt-1 text-center text-[11px] text-white/40 sm:px-8">Podle jízdního řádu IDS JMK · obnovuje se samo · displej nezhasne</p>
    </div>
  );
}
