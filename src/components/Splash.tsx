"use client";

import { useEffect, useState } from "react";
import { currentTheme, Garland, MonthTheme, type MONTH_THEMES } from "./splash/MonthTheme";
import { FlipContext } from "./splash/parts";
import { FLEET, type Mode, type VehicleDef } from "./splash/vehicles";

const MIN_MS = 1200;
const MAX_MS = 3000;
const VERB: Record<Mode, string> = { tram: "vyjíždí z vozovny…", trolleybus: "nabírá proud…", bus: "startuje…" };
const TIPS = ["Hledám nejbližší zastávky…", "Načítám jízdní řády…", "Kontroluju výluky…"];

/** Scéna: zleva, zprava, dva vozy proti sobě, nebo zastavení na zastávce. */
type Scene = "ltr" | "rtl" | "meet" | "stop";
interface Setup {
  scene: Scene;
  front: VehicleDef;
  back: VehicleDef | null;
  /** při zastávce: jede zprava? */
  reverse: boolean;
}

const STREET_H = 112;
const ROAD = 18;
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function heightOf(v: VehicleDef) {
  return (v.w * v.vb[3]) / v.vb[2];
}

function Vehicle({ v, flip, className, style }: { v: VehicleDef; flip: boolean; className: string; style?: React.CSSProperties }) {
  const D = v.Draw;
  return (
    <div className={`absolute ${className}`} style={{ width: v.w, height: heightOf(v), ["--w" as string]: `${v.w}px`, ...style }}>
      {/* zrcadlení musí být na samostatném obalu – animace „splash-bounce“ přepisuje transform svého prvku */}
      <div className="h-full w-full" style={flip ? { transform: "scaleX(-1)" } : undefined}>
        <div className="splash-bounce h-full w-full">
          <FlipContext.Provider value={flip}>
            <D />
          </FlipContext.Provider>
        </div>
      </div>
    </div>
  );
}

/**
 * Úvodní obrazovka: logo + ulicí projede náhodně vybraný vůz z brněnského vozového parku
 * (šaliny, trolejbusy, autobusy) z náhodného směru. Drží se aspoň 1,2 s, nejdéle 3 s.
 */
export function Splash({ ready }: { ready: boolean }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [minDone, setMinDone] = useState(false);
  const [maxDone, setMaxDone] = useState(false);
  const [gone, setGone] = useState(false);
  const [tip, setTip] = useState(0);
  const [theme, setTheme] = useState<(typeof MONTH_THEMES)[number] | null>(null);

  useEffect(() => {
    const front = pick(FLEET);
    const scene = pick<Scene>(["ltr", "ltr", "rtl", "rtl", "meet", "stop"]);
    const back = scene === "meet" ? pick(FLEET.filter((v) => v.id !== front.id)) : null;
    setSetup({ scene, front, back, reverse: Math.random() < 0.5 });
    setTheme(currentTheme());
    const a = window.setTimeout(() => setMinDone(true), MIN_MS);
    const b = window.setTimeout(() => setMaxDone(true), MAX_MS);
    const t = window.setInterval(() => setTip((i) => (i + 1) % TIPS.length), 900);
    return () => (window.clearTimeout(a), window.clearTimeout(b), window.clearInterval(t));
  }, []);

  const leaving = (minDone && ready) || maxDone;
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setGone(true), 380);
    return () => window.clearTimeout(t);
  }, [leaving]);

  if (gone) return null;
  const f = setup?.front;
  const frontFlip = setup ? setup.scene === "rtl" || (setup.scene === "stop" && setup.reverse) : false;
  const frontAnim = !setup ? "" : setup.scene === "stop" ? (setup.reverse ? "splash-stop-rtl" : "splash-stop-ltr") : frontFlip ? "splash-rtl" : "splash-ltr";

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-bg transition-opacity duration-300 ${leaving ? "pointer-events-none opacity-0" : "opacity-100"}`}
      aria-busy={!leaving}
      data-scene={setup?.scene}
      aria-label="Načítám BrnoGo"
      role="status"
    >
      {theme && <MonthTheme theme={theme} />}
      <div className="relative flex flex-col items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon.svg" alt="" width={72} height={72} className="h-[72px] w-[72px] rounded-[22px] shadow-card" />
        <span className="text-3xl font-black tracking-tight text-ink">
          Brno<span className="text-accent">Go</span>
        </span>
      </div>

      {/* ulice: troleje nahoře, vozovka dole (spodek viewBoxu vozu = vozovka) */}
      <div className="relative mt-8 w-full max-w-md overflow-hidden" style={{ height: STREET_H }} aria-hidden>
        {f &&
          f.wires.map((wy) => {
            const scale = f.w / f.vb[2];
            const top = STREET_H - ROAD - f.vb[3] * scale + (wy - f.vb[1]) * scale;
            return <div key={wy} className="absolute inset-x-0 h-px bg-muted/70" style={{ top }} />;
          })}
        {theme?.lights && f && f.wires.length > 0 && <Garland top={STREET_H - ROAD - f.vb[3] * (f.w / f.vb[2]) + (f.wires[0] - f.vb[1]) * (f.w / f.vb[2])} />}
        {theme?.lights && f && f.wires.length === 0 && <Garland top={6} />}
        {/* protisměr: menší a světlejší vůz v zadním pruhu */}
        {setup?.back && (
          <>
            <div className="absolute inset-x-0 h-[2px] rounded bg-line/70" style={{ bottom: ROAD + 12 }} />
            <Vehicle v={setup.back} flip className="splash-rtl splash-far opacity-60" style={{ bottom: ROAD + 14 }} />
          </>
        )}
        {setup?.scene === "stop" && (
          <div className="absolute flex flex-col items-center" style={{ bottom: ROAD - 2, left: setup.reverse ? "calc(21% - 14px)" : "calc(78% + 6px)" }}>
            <span className="rounded-[3px] bg-ink px-1 text-[9px] font-black leading-[14px] text-bg">Z</span>
            <span className="h-7 w-[2px] bg-muted" />
          </div>
        )}
        <div className="absolute inset-x-0 h-[3px] rounded bg-line" style={{ bottom: ROAD - 3 }} />
        {f?.mode === "tram" && <div className="absolute inset-x-0 h-[2px] bg-line/70" style={{ bottom: ROAD - 7 }} />}
        <div className={`absolute inset-x-0 bottom-[5px] h-[2px] ${setup?.scene === "stop" ? "splash-dashes-static" : frontFlip ? "splash-dashes splash-dashes-rev" : "splash-dashes"}`} />
        {f && <Vehicle v={f} flip={frontFlip} className={frontAnim} style={{ bottom: ROAD }} />}
      </div>

      <p className="relative mt-4 h-5 text-sm font-semibold text-muted">{f ? (tip === 0 ? `${f.name} ${VERB[f.mode]}` : TIPS[tip]) : " "}</p>
      {theme && <p className="relative mt-1 text-xs font-semibold text-muted/80">{theme.name} · {theme.caption}</p>}
    </div>
  );
}
