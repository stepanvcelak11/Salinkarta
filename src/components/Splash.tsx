"use client";

import { useEffect, useState } from "react";

type Vehicle = "tram" | "trolleybus" | "bus";

const MIN_MS = 1200;
const MAX_MS = 3000;
const LABEL: Record<Vehicle, string> = { tram: "Šalina vyjíždí z vozovny…", trolleybus: "Trolejbus nabírá proud…", bus: "Autobus startuje…" };
const TIPS = ["Hledám nejbližší zastávky…", "Načítám jízdní řády…", "Kontroluju výluky…"];

// Barvy DPMB: krémová karoserie, červená spodní část a čelo, tónovaná okna.
const CREAM = "#F3EEE3";
const RED = "#D3222A";
const RED_DARK = "#A3161C";
const GLASS = "#22303B";
const METAL = "#3B4249";

/** Kolo s otáčejícím se nábojem. */
function Wheel({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill="#15181b" />
      <circle r={r * 0.62} fill="#7d858d" />
      <g className="splash-wheel">
        <circle r={r * 0.62} fill="#9aa2aa" />
        {[0, 72, 144, 216, 288].map((d) => (
          <circle key={d} cx={Math.cos((d * Math.PI) / 180) * r * 0.36} cy={Math.sin((d * Math.PI) / 180) * r * 0.36} r={r * 0.09} fill="#4b5259" />
        ))}
        <circle r={r * 0.16} fill="#4b5259" />
      </g>
    </g>
  );
}

/** Okenní pás: tónované sklo s krémovými sloupky, dveře vynechané. */
function WindowBand({ x0, x1, y, h, doors, pitch = 22 }: { x0: number; x1: number; y: number; h: number; doors: [number, number][]; pitch?: number }) {
  const parts = [];
  let x = x0;
  while (x < x1) {
    const door = doors.find(([d0, d1]) => x + pitch > d0 && x < d1);
    if (door) {
      x = door[1] + 3;
      continue;
    }
    const w = Math.min(pitch - 3, x1 - x);
    if (w > 4) parts.push(<rect key={x} x={x} y={y} width={w} height={h} rx="2" fill="url(#sk-glass)" />);
    x += pitch;
  }
  return <>{parts}</>;
}

/** Dvoukřídlé dveře se sklem. */
function Door({ x, y0, y1, w = 18 }: { x: number; y0: number; y1: number; w?: number }) {
  return (
    <g>
      <rect x={x} y={y0} width={w} height={y1 - y0} rx="1.5" fill={METAL} />
      <rect x={x + 1.5} y={y0 + 2} width={w / 2 - 2.2} height={(y1 - y0) * 0.62} rx="1" fill="url(#sk-glass)" />
      <rect x={x + w / 2 + 0.7} y={y0 + 2} width={w / 2 - 2.2} height={(y1 - y0) * 0.62} rx="1" fill="url(#sk-glass)" />
      <path d={`M${x + w / 2} ${y0} V${y1}`} stroke="#1b1f23" strokeWidth="0.8" />
    </g>
  );
}

/** LED panel s číslem linky a cílem (oranžové „body“). */
function Led({ x, y, w, text }: { x: number; y: number; w: number; text: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height="6" rx="1" fill="#0d0f10" />
      <text x={x + w / 2} y={y + 4.6} textAnchor="middle" fontSize="4.1" fontWeight="700" fill="#ffae3b" fontFamily="system-ui, sans-serif" textLength={w - 4} lengthAdjust="spacingAndGlyphs">
        {text}
      </text>
    </g>
  );
}

function Defs() {
  return (
    <defs>
      <linearGradient id="sk-glass" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#4a6273" />
        <stop offset="0.45" stopColor={GLASS} />
        <stop offset="1" stopColor="#161e25" />
      </linearGradient>
      <linearGradient id="sk-body" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="1" stopColor={CREAM} />
      </linearGradient>
      <linearGradient id="sk-red" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={RED} />
        <stop offset="1" stopColor={RED_DARK} />
      </linearGradient>
    </defs>
  );
}

/**
 * Šalina – Škoda 13T (brněnská „Elektra“): 5 článků, 31 m, jednosměrná, čelo Porsche Design,
 * 4 dvoukřídlé dveře v nízkopodlažních článcích + 2 jednokřídlé na koncích. Podvozky pod 1., 3.
 * a 5. článkem jsou zakryté – z kol je vidět jen spodní okraj pod zakrytováním.
 * Polopantograf na prostředním článku (trolej v y = −30). Vůz jede doprava (čelo vpravo).
 */
function Tram() {
  // články [od, do] – 1 a 5 s podvozkem, 2 a 4 krátké zavěšené, 3 s podvozkem
  const sec: [number, number][] = [[4, 66], [70, 112], [116, 184], [188, 230], [234, 297]];
  const doors: [number, number, boolean][] = [
    [9, 20, false], // jednokřídlé vzadu
    [82, 100, true],
    [120, 138, true],
    [162, 180, true],
    [200, 218, true],
    [262, 273, false], // jednokřídlé za kabinou
  ];
  const bogies = [28, 46, 141, 159, 245, 263];
  return (
    <svg viewBox="0 -30 300 100" className="h-full w-full overflow-visible" aria-hidden>
      <Defs />
      {/* polopantograf na 3. článku */}
      <g stroke={METAL} strokeWidth="1.6" strokeLinecap="round" fill="none">
        <path d="M142 -4 L162 -16 L150 -28" />
        <path d="M141 -29 H159" strokeWidth="2.2" />
        <path d="M138 -4 H156" strokeWidth="2.6" />
      </g>
      <circle cx="150" cy="-29.5" r="2.4" className="splash-spark" fill="#ffe27a" />
      {/* střešní kapotáž (klimatizace, měniče) */}
      <path d="M10 1 Q12 -4 18 -4 H58 Q62 -4 63 1 Z" fill="#dcd6ca" />
      <path d="M120 1 Q122 -5 128 -5 H176 Q181 -5 182 1 Z" fill="#dcd6ca" />
      <path d="M238 1 Q240 -4 246 -4 H268 Q272 -4 273 1 Z" fill="#dcd6ca" />
      {/* kola – jen spodní okraje pod zakrytováním */}
      {bogies.map((x) => (
        <Wheel key={x} x={x} y={64.5} r={5.5} />
      ))}
      {/* skříně článků */}
      {sec.map(([x0, x1], i) =>
        i === 4 ? (
          <path key={i} d={`M${x0} 0 H272 Q284 0 290 8 Q297 20 297.5 34 Q298 46 296 58 L295 66 H${x0} Z`} fill="url(#sk-body)" />
        ) : (
          <path key={i} d={i === 0 ? `M${x0} 6 Q${x0} 0 ${x0 + 6} 0 H${x1} V66 H${x0} Z` : `M${x0} 0 H${x1} V${i % 2 ? 62 : 66} H${x0} Z`} fill="url(#sk-body)" />
        ),
      )}
      {/* měchy mezi články */}
      {[66, 112, 184, 230].map((x) => (
        <g key={x}>
          <rect x={x} y="3" width="4" height="57" fill="#43484e" />
          <path d={`M${x + 1.3} 3v57M${x + 2.7} 3v57`} stroke="#2c3034" strokeWidth="0.5" />
        </g>
      ))}
      {/* červený spodek (u podvozků až ke kolejím – zakrytování) */}
      {sec.map(([x0, x1], i) => (
        <rect key={`r${i}`} x={x0} y="44" width={x1 - x0 - (i === 4 ? 3 : 0)} height={i % 2 ? 18 : 22} fill="url(#sk-red)" />
      ))}
      <rect x="4" y="62" width="292" height="1" fill="#000" opacity="0.18" />
      {/* čelo Porsche Design: červená maska, velké zakřivené čelní sklo */}
      <path d="M276 0 Q285 0 290 8 Q297 20 297.5 34 Q298 46 296 58 L295 66 H282 L280 0 Z" fill="url(#sk-red)" />
      <path d="M278 4 Q286 4 290 11 Q295 21 295.5 34 L280 34 Z" fill="url(#sk-glass)" />
      <path d="M283 7 Q288 10 291 20" stroke="#a9cbe0" strokeWidth="0.9" opacity="0.55" fill="none" />
      {/* okenní pásy (mimo dveře) */}
      {sec.map(([x0, x1], i) => (
        <WindowBand key={`w${i}`} x0={x0 + 3} x1={(i === 4 ? 258 : x1) - 2} y={9} h={24} doors={doors.map(([d0, d1]) => [d0, d1] as [number, number])} pitch={20} />
      ))}
      {doors.map(([d0, d1, dbl]) =>
        dbl ? <Door key={d0} x={d0} y0={6} y1={i62(d0)} w={d1 - d0} /> : (
          <g key={d0}>
            <rect x={d0} y="6" width={d1 - d0} height={i62(d0) - 6} rx="1.5" fill={METAL} />
            <rect x={d0 + 1.5} y="8" width={d1 - d0 - 3} height="30" rx="1" fill="url(#sk-glass)" />
          </g>
        ),
      )}
      <Led x={244} y={1.2} w={30} text="1 Ečerova" />
      {/* světla */}
      <ellipse cx="294" cy="52" rx="2.6" ry="1.5" fill="#fff6d0" />
      <rect x="4" y="50" width="2.4" height="5" rx="1" fill="#ff5a4f" />
    </svg>
  );
}

/** Spodní hrana dveří: u zavěšených článků (bez podvozku) je skříň kratší. */
function i62(x: number) {
  return (x > 70 && x < 112) || (x > 188 && x < 230) ? 61 : 64;
}

/** Trolejbus (12 m, inspirace Škoda 27Tr): dvě tyče vlečené dozadu na dvě troleje (y = −30 a −24). */
function Trolleybus() {
  // dveře jako u skutečného 12m vozu: přední před přední nápravou, prostřední mezi nápravami, zadní za zadní
  const doors: [number, number][] = [[22, 37], [82, 98], [138, 153]];
  return (
    <svg viewBox="0 -30 170 100" className="h-full w-full overflow-visible" aria-hidden>
      <Defs />
      {/* tyče + lanka lapačů */}
      <g strokeLinecap="round">
        <path d="M120 -4 L48 -29.5" stroke={METAL} strokeWidth="1.8" />
        <path d="M114 -4 L40 -23.5" stroke={METAL} strokeWidth="1.8" />
        <path d="M48 -29.5 Q20 0 6 14 M40 -23.5 Q18 2 6 18" stroke="#6b7177" strokeWidth="0.5" fill="none" />
        <path d="M44 -30 H52 M36 -24 H44" stroke="#2a2e33" strokeWidth="2.4" />
      </g>
      <circle cx="48" cy="-30" r="2.2" className="splash-spark" fill="#ffe27a" />
      <circle cx="40" cy="-24" r="2.2" className="splash-spark splash-spark-2" fill="#ffe27a" />
      {/* střešní kryt elektrovýzbroje */}
      <path d="M70 0 Q72 -6 80 -6 H124 Q130 -6 132 0 Z" fill="#d9d3c6" />
      <rect x="110" y="-6" width="14" height="2.5" rx="1" fill={METAL} />
      {/* skříň */}
      <path d="M4 6 Q4 0 10 0 H148 Q158 0 162 8 L166 30 Q167 40 166 50 L165 58 H4 Z" fill="url(#sk-body)" />
      <path d="M4 40 H166 L165 58 H4 Z" fill="url(#sk-red)" />
      <path d="M152 0 Q158 0 162 8 L166 30 Q167 40 166 46 L152 46 Z" fill="url(#sk-red)" opacity="0.95" />
      {/* podběhy a kola */}
      <circle cx="56" cy="58" r="11" fill="#22262a" />
      <circle cx="120" cy="58" r="11" fill="#22262a" />
      <Wheel x={56} y={60} r={9} />
      <Wheel x={120} y={60} r={9} />
      <WindowBand x0={8} x1={154} y={9} h={22} doors={doors} pitch={20} />
      <path d="M155 6 Q158 6 160 11 L164.5 30 L155 30 Z" fill="url(#sk-glass)" />
      {doors.map(([d0, d1]) => (
        <Door key={d0} x={d0} y0={7} y1={56} w={d1 - d0} />
      ))}
      <Led x={124} y={1.5} w={30} text="25 Barvičova" />
      <ellipse cx="164.5" cy="50" rx="2" ry="1.5" fill="#fff6d0" />
      <rect x="4" y="46" width="2.5" height="4" rx="1" fill="#ff5a4f" />
    </svg>
  );
}

/** Autobus (12 m, nízkopodlažní): klimatizace na střeše, motor vzadu, obláček z výfuku. */
function Bus() {
  // dveře jako u skutečného 12m vozu: přední před přední nápravou, prostřední mezi nápravami, zadní za zadní
  const doors: [number, number][] = [[22, 37], [82, 98], [138, 153]];
  return (
    <svg viewBox="0 -30 170 100" className="h-full w-full overflow-visible" aria-hidden>
      <Defs />
      <g className="splash-puff">
        <circle cx="-2" cy="58" r="3.5" fill="#b8bec5" />
        <circle cx="-9" cy="55" r="4.5" fill="#cfd4d9" />
        <circle cx="-17" cy="51" r="5.5" fill="#e2e5e8" />
      </g>
      {/* klimatizace */}
      <path d="M86 0 Q88 -5 94 -5 H126 Q131 -5 133 0 Z" fill="#d9d3c6" />
      <path d="M8 0 Q9 -3 14 -3 H34 Q38 -3 38 0 Z" fill="#d9d3c6" />
      <path d="M4 6 Q4 0 10 0 H148 Q158 0 162 8 L166 30 Q167 40 166 50 L165 58 H4 Z" fill="url(#sk-body)" />
      <path d="M4 40 H166 L165 58 H4 Z" fill="url(#sk-red)" />
      <path d="M152 0 Q158 0 162 8 L166 30 Q167 40 166 46 L152 46 Z" fill="url(#sk-red)" opacity="0.95" />
      {/* mřížka motoru vzadu */}
      <path d="M6 44 h12 M6 47 h12 M6 50 h12" stroke={RED_DARK} strokeWidth="0.9" />
      <circle cx="56" cy="58" r="11" fill="#22262a" />
      <circle cx="120" cy="58" r="11" fill="#22262a" />
      <Wheel x={56} y={60} r={9} />
      <Wheel x={120} y={60} r={9} />
      <WindowBand x0={8} x1={154} y={9} h={22} doors={doors} pitch={20} />
      <path d="M155 6 Q158 6 160 11 L164.5 30 L155 30 Z" fill="url(#sk-glass)" />
      {doors.map(([d0, d1]) => (
        <Door key={d0} x={d0} y0={7} y1={56} w={d1 - d0} />
      ))}
      <Led x={124} y={1.5} w={30} text="44 BrnoGo" />
      <ellipse cx="164.5" cy="50" rx="2" ry="1.5" fill="#fff6d0" />
      <rect x="4" y="38" width="2.5" height="4" rx="1" fill="#ff5a4f" />
    </svg>
  );
}

/**
 * Úvodní obrazovka: logo + ulicí projede šalina, trolejbus nebo autobus (náhodně).
 * Drží se aspoň 1,2 s, déle jen dokud se aplikace nenačte, nejdéle 3 s.
 */
export function Splash({ ready }: { ready: boolean }) {
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [minDone, setMinDone] = useState(false);
  const [maxDone, setMaxDone] = useState(false);
  const [gone, setGone] = useState(false);
  const [tip, setTip] = useState(0);

  useEffect(() => {
    const v: Vehicle[] = ["tram", "trolleybus", "bus"];
    setVehicle(v[Math.floor(Math.random() * v.length)]);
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
  const wires = vehicle === "tram" ? 1 : vehicle === "trolleybus" ? 2 : 0;

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-bg transition-opacity duration-300 ${leaving ? "pointer-events-none opacity-0" : "opacity-100"}`}
      aria-busy={!leaving}
      aria-label="Načítám BrnoGo"
      role="status"
    >
      <div className="flex flex-col items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon.svg" alt="" width={72} height={72} className="h-[72px] w-[72px] rounded-[22px] shadow-card" />
        <span className="text-3xl font-black tracking-tight text-ink">
          Brno<span className="text-accent">Go</span>
        </span>
      </div>

      {/* ulice: troleje nahoře, vozovka dole, vůz projíždí zleva doprava.
          SVG vozů mají y od −30 (trolej) do 70 (silnice) → výška 96 px = měřítko 0,96 */}
      <div className="relative mt-8 h-32 w-full max-w-md overflow-hidden" aria-hidden>
        {wires >= 1 && <div className="absolute inset-x-0 top-[14px] h-px bg-muted/70" />}
        {wires === 2 && <div className="absolute inset-x-0 top-[20px] h-px bg-muted/70" />}
        <div className="absolute inset-x-0 bottom-[15px] h-[3px] rounded bg-line" />
        {vehicle === "tram" && <div className="absolute inset-x-0 bottom-[11px] h-[2px] bg-line/70" />}
        <div className="splash-dashes absolute inset-x-0 bottom-[5px] h-[2px]" />
        {vehicle && (
          <div className={`splash-drive absolute bottom-[18px] h-[96px] ${vehicle === "tram" ? "w-[288px]" : "w-[163px]"}`}>
            <div className="splash-bounce h-full w-full">{vehicle === "tram" ? <Tram /> : vehicle === "trolleybus" ? <Trolleybus /> : <Bus />}</div>
          </div>
        )}
      </div>

      <p className="mt-4 h-5 text-sm font-semibold text-muted">{vehicle ? (tip === 0 ? LABEL[vehicle] : TIPS[tip]) : " "}</p>
    </div>
  );
}
