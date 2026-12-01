"use client";

import { useEffect, useState } from "react";

type Vehicle = "tram" | "trolleybus" | "bus";

const MIN_MS = 1200;
const MAX_MS = 3000;
const LABEL: Record<Vehicle, string> = { tram: "Šalina vyjíždí z vozovny…", trolleybus: "Trolejbus nabírá proud…", bus: "Autobus startuje…" };
const TIPS = ["Hledám nejbližší zastávky…", "Načítám jízdní řády…", "Kontroluju výluky…"];

// Vozy podle oficiálních bokorysů DPMB (dpmb.cz → Náš vozový park), překreslené jako vektor.
// Souřadnice jsou v jednotkách výkresu; spodní hrana viewBoxu = kolejnice / vozovka.
const RED = "#D7262D";
const DARK = "#2a2d31";
const METAL = "#3B4249";

function Glass({ x, y, w, h, r = 6 }: { x: number; y: number; w: number; h: number; r?: number }) {
  return <rect x={x} y={y} width={w} height={h} rx={r} fill="url(#sk-glass)" />;
}

/** Kolo s otáčejícím se diskem (velikost v jednotkách výkresu). */
function Wheel({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill="#16191c" />
      <circle r={r * 0.66} fill="#8d959d" />
      <g className="splash-wheel">
        {Array.from({ length: 8 }, (_, i) => (
          <circle key={i} cx={Math.cos((i * Math.PI) / 4) * r * 0.42} cy={Math.sin((i * Math.PI) / 4) * r * 0.42} r={r * 0.08} fill="#5a626a" />
        ))}
        <circle r={r * 0.2} fill="#4b5259" />
      </g>
    </g>
  );
}

/** Dvoukřídlé dveře: tmavý rám, dvě skleněná křídla. */
function Door({ x0, x1, y0, y1, frame = DARK }: { x0: number; x1: number; y0: number; y1: number; frame?: string }) {
  const w = x1 - x0;
  return (
    <g>
      <rect x={x0} y={y0} width={w} height={y1 - y0} rx="4" fill={frame} />
      <Glass x={x0 + w * 0.08} y={y0 + 12} w={w * 0.38} h={(y1 - y0) * 0.78} r={3} />
      <Glass x={x0 + w * 0.54} y={y0 + 12} w={w * 0.38} h={(y1 - y0) * 0.78} r={3} />
    </g>
  );
}

function Led({ x, y, w, h, text }: { x: number; y: number; w: number; h: number; text: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="3" fill="#0d0f10" />
      <text x={x + w / 2} y={y + h * 0.76} textAnchor="middle" fontSize={h * 0.7} fontWeight="700" fill="#ffae3b" fontFamily="system-ui, sans-serif" textLength={w * 0.86} lengthAdjust="spacingAndGlyphs">
        {text}
      </text>
    </g>
  );
}

function Defs() {
  return (
    <defs>
      <linearGradient id="sk-glass" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#56707f" />
        <stop offset="0.5" stopColor="#2c3a45" />
        <stop offset="1" stopColor="#1b242c" />
      </linearGradient>
      <linearGradient id="sk-white" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="1" stopColor="#eeeeec" />
      </linearGradient>
    </defs>
  );
}

/**
 * Šalina Škoda 13T podle bokorysu DPMB: 5 článků, OBA konce zkosené s čelním sklem,
 * každý článek bílý v červeném rámu, mezi články šedé měchy, malá kola pod 1., 3. a 5. článkem,
 * polopantograf na 5. článku. viewBox: x 0–2000, y −20 (trolej) až 330 (kolejnice).
 */
function Tram() {
  const mids: [number, number][] = [[475, 825], [890, 1095], [1172, 1525]];
  const bellows = [412, 828, 1112, 1527];
  const wheels = [235, 362, 935, 1060, 1635, 1760];
  // zkosený konec: k = −1 vlevo (zadní), +1 vpravo (přední); x0 = krajní bod, xi = vnitřní hrana článku
  const end = (k: 1 | -1) => {
    const X = (d: number) => (k === 1 ? 2000 - d : d);
    const xi = k === 1 ? 1588 : 410;
    return `M${X(22)} 305 L${X(14)} 246 Q${X(16)} 196 ${X(32)} 170 L${X(66)} 114 Q${X(80)} 100 ${X(128)} 98 L${X(160)} 98 L${xi} 108 L${xi} 305 Z`;
  };
  const endRed = (k: 1 | -1) => {
    const X = (d: number) => (k === 1 ? 2000 - d : d);
    const xi = k === 1 ? 1588 : 410;
    const sgn = k === 1 ? 1 : -1;
    // horní pás od skla k měchu, svislý okraj u měchu, spodní pás + červený „spoiler“ pod čelem
    return `M${X(86)} 108 L${xi} 110 L${xi} 305 L${X(40)} 305 L${X(24)} 288 L${xi + sgn * 18} 288 L${xi + sgn * 18} 128 L${X(140)} 126 Q${X(96)} 128 ${X(86)} 108 Z`;
  };
  return (
    <svg viewBox="0 -20 2000 350" className="h-full w-full overflow-visible" aria-hidden>
      <Defs />
      {/* polopantograf (5. článek) */}
      <g stroke={METAL} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M1700 98 L1830 50 L1718 -12" />
        <path d="M1690 -14 H1748" strokeWidth="13" />
        <path d="M1690 98 H1760" strokeWidth="14" />
      </g>
      <circle cx="1718" cy="-16" r="12" className="splash-spark" fill="#ffe27a" />
      {/* podvozky a kola */}
      {[[235, 362], [935, 1060], [1635, 1760]].map(([a, b]) => (
        <rect key={a} x={a - 12} y={298} width={b - a + 24} height={18} rx="6" fill="#3b4045" />
      ))}
      {wheels.map((x) => (
        <Wheel key={x} x={x} y={312} r={18} />
      ))}
      {/* měchy */}
      {bellows.map((x) => (
        <g key={x}>
          <rect x={x} y={104} width={60} height={203} rx="6" fill="#8b9096" />
          {Array.from({ length: 9 }, (_, i) => (
            <path key={i} d={`M${x + 4 + i * 6.5} 108 V303`} stroke="#5e6369" strokeWidth="2.2" />
          ))}
        </g>
      ))}
      {/* koncové články (zkosené) */}
      <path d={end(-1)} fill="url(#sk-white)" />
      <path d={end(1)} fill="url(#sk-white)" />
      <path d={endRed(-1)} fill={RED} />
      <path d={endRed(1)} fill={RED} />
      {/* střední články: bílý panel v červeném rámu */}
      {mids.map(([a, b]) => (
        <g key={a}>
          <rect x={a} y={106} width={b - a} height={199} rx="26" fill={RED} />
          <rect x={a + 15} y={124} width={b - a - 30} height={164} rx="18" fill="url(#sk-white)" />
        </g>
      ))}
      {/* střecha – kryty u měchů */}
      {[[400, 490], [812, 905], [1098, 1186], [1512, 1600]].map(([a, b]) => (
        <path key={a} d={`M${a} 106 Q${a + 6} 96 ${a + 18} 96 H${b - 18} Q${b - 6} 96 ${b} 106 Z`} fill="#dfe1e3" />
      ))}
      {/* okna */}
      {[[205, 295], [305, 390], [905, 995], [1005, 1090], [1608, 1695], [1705, 1795]].map(([a, b]) => (
        <Glass key={a} x={a} y={152} w={b - a} h={74} />
      ))}
      {[[605, 695], [1305, 1395]].map(([a, b]) => (
        <Glass key={a} x={a} y={164} w={b - a} h={76} />
      ))}
      {/* dveře: 2 jednokřídlé na koncích, 4 dvoukřídlé */}
      {[[130, 188], [1812, 1870]].map(([a, b]) => (
        <g key={a}>
          <rect x={a} y={152} width={b - a} height={153} rx="4" fill="#d9dbdd" />
          <Glass x={a + 8} y={164} w={b - a - 16} h={118} r={3} />
        </g>
      ))}
      {[[488, 580], [705, 810], [1190, 1290], [1408, 1510]].map(([a, b]) => (
        <Door key={a} x0={a} x1={b} y0={154} y1={305} frame="#d9dbdd" />
      ))}
      {/* čelní skla (obě strany) */}
      <path d="M50 214 L84 140 Q96 132 120 138 L94 226 Z" fill="url(#sk-glass)" />
      <path d="M1950 214 L1916 140 Q1904 132 1880 138 L1906 226 Z" fill="url(#sk-glass)" />
      <path d="M22 230 L44 160 L58 160 L36 236 Z M1978 230 L1956 160 L1942 160 L1964 236 Z" fill="url(#sk-glass)" opacity="0.85" />
      <Led x={1885} y={112} w={52} h={16} text="1" />
      {/* světla */}
      <rect x="1972" y="246" width="12" height="20" rx="4" fill="#fff6d0" />
      <rect x="16" y="246" width="12" height="20" rx="4" fill="#ff5a4f" />
    </svg>
  );
}

/**
 * Trolejbus Škoda 32Tr podle bokorysu DPMB: černý okenní pás, červený spodek a „swoosh“ přes čelo,
 * tři dvoukřídlé dveře, velká kola, tyče z půlky střechy vlečené dozadu na dvě troleje.
 * viewBox: x 0–1465, y −40 (horní trolej) až 380 (vozovka).
 */
function Trolleybus() {
  return (
    <svg viewBox="0 -40 1465 420" className="h-full w-full overflow-visible" aria-hidden>
      <Defs />
      {/* tyče + lanka lapačů */}
      <g strokeLinecap="round">
        <path d="M712 24 L58 -38" stroke={METAL} strokeWidth="10" />
        <path d="M700 34 L40 2" stroke={METAL} strokeWidth="10" />
        <path d="M58 -38 Q60 80 100 200 M40 2 Q50 100 92 210" stroke="#6b7177" strokeWidth="3" fill="none" />
        <path d="M34 -38 H82 M18 2 H64" stroke="#22262a" strokeWidth="13" />
      </g>
      <circle cx="58" cy="-42" r="12" className="splash-spark" fill="#ffe27a" />
      <circle cx="40" cy="-2" r="12" className="splash-spark splash-spark-2" fill="#ffe27a" />
      {/* skříň */}
      <path d="M122 340 L112 286 Q102 196 114 96 Q122 52 160 48 L1228 32 Q1372 40 1416 116 L1432 250 L1426 338 Z" fill="url(#sk-white)" />
      {/* střecha: kryt výzbroje */}
      <path d="M690 34 Q700 20 730 18 H1220 L1226 34 Z" fill="#e6e7e8" stroke="#c9cbcd" strokeWidth="3" />
      <rect x="240" y="40" width="90" height="10" rx="3" fill="#c9cbcd" />
      {/* černý pás (okna, dveře) a zadní čelo */}
      <path d="M160 86 H1392 L1400 252 H400 Q300 252 262 300 L150 300 Q118 200 160 86 Z" fill={DARK} />
      {/* červený spodek + swoosh přes čelo */}
      <path d="M150 300 Q300 255 400 280 H1426 L1426 338 L124 340 Z" fill={RED} />
      <path d="M1226 32 Q1376 40 1416 118 L1432 250 L1428 336 L1404 336 L1408 250 L1394 130 Q1366 66 1226 52 Z" fill={RED} />
      {/* okna */}
      <Glass x={168} y={118} w={62} h={86} r={8} />
      {[[408, 485], [492, 570], [588, 655], [662, 740]].map(([a, b]) => (
        <Glass key={a} x={a} y={122} w={b - a} h={36} r={5} />
      ))}
      {[[408, 570], [588, 740], [912, 1080], [1092, 1188]].map(([a, b]) => (
        <Glass key={`d${a}`} x={a} y={164} w={b - a} h={76} r={5} />
      ))}
      <Glass x={912} y={122} w={276} h={36} r={5} />
      {/* dveře */}
      {[[245, 392], [750, 896], [1226, 1372]].map(([a, b]) => (
        <Door key={a} x0={a} x1={b} y0={118} y1={338} frame="#1d1f22" />
      ))}
      {/* podběhy a kola */}
      <circle cx="485" cy="320" r="70" fill="#111" />
      <circle cx="1125" cy="320" r="70" fill="#111" />
      <Wheel x={485} y={322} r={56} />
      <Wheel x={1125} y={322} r={56} />
      <Led x={900} y={76} w={180} h={30} text="25 Barvičova" />
      {/* zrcátko, světla */}
      <path d="M1356 98 Q1420 92 1446 110 Q1460 130 1450 160" stroke="#1d1f22" strokeWidth="12" fill="none" strokeLinecap="round" />
      <rect x="1418" y="282" width="14" height="22" rx="5" fill="#fff6d0" />
      <rect x="116" y="200" width="12" height="60" rx="5" fill="#ff5a4f" />
    </svg>
  );
}

/**
 * Autobus Iveco Urbanway 12M CNG podle bokorysu DPMB: kryt plynových nádrží na střeše vzadu,
 * klimatizace vpředu, černá okna a dveře, červený spodní pás, tmavá záď.
 * viewBox: x 0–1381, y −10 až 385 (vozovka).
 */
function Bus() {
  return (
    <svg viewBox="0 -10 1381 395" className="h-full w-full overflow-visible" aria-hidden>
      <Defs />
      <g className="splash-puff">
        <circle cx="-18" cy="322" r="26" fill="#b8bec5" />
        <circle cx="-62" cy="300" r="34" fill="#cfd4d9" />
        <circle cx="-116" cy="272" r="42" fill="#e2e5e8" />
      </g>
      {/* střecha: CNG nádrže a klimatizace */}
      <path d="M186 56 Q192 12 300 6 H664 Q702 8 704 56 Z" fill="#f4f4f4" stroke="#c9cbcd" strokeWidth="3" />
      <path d="M1188 56 Q1192 22 1216 20 H1286 Q1300 24 1302 56 Z" fill="#f4f4f4" stroke="#c9cbcd" strokeWidth="3" />
      {/* skříň */}
      <path d="M14 336 L6 70 Q8 30 46 26 H1300 Q1330 30 1336 74 L1346 334 Z" fill="url(#sk-white)" />
      {/* tmavá záď */}
      <path d="M8 70 Q10 32 46 28 H100 V292 H8 Z" fill={DARK} />
      {/* černý pás nad okny + červený spodek */}
      <rect x="100" y="66" width="1222" height="30" fill={DARK} />
      <path d="M6 288 H1340 L1346 334 L14 336 Z" fill={RED} />
      {/* okna */}
      {[[288, 440], [448, 522], [716, 792], [972, 1122]].map(([a, b]) => (
        <Glass key={a} x={a} y={96} w={b - a} h={128} r={4} />
      ))}
      <Glass x={800} y={96} w={164} h={36} r={4} />
      <Glass x={800} y={136} w={164} h={88} r={4} />
      {/* dveře */}
      {[[104, 270], [530, 700], [1140, 1312]].map(([a, b]) => (
        <Door key={a} x0={a} x1={b} y0={92} y1={334} frame="#1d1f22" />
      ))}
      {/* čelní sklo a zrcátko */}
      <path d="M1322 66 H1334 Q1342 150 1344 290 H1322 Z" fill={DARK} />
      <path d="M1320 80 Q1366 74 1376 100 L1372 140" stroke="#1d1f22" strokeWidth="11" fill="none" strokeLinecap="round" />
      {/* podběhy a kola */}
      <circle cx="350" cy="330" r="68" fill="#111" />
      <circle cx="1050" cy="330" r="68" fill="#111" />
      <Wheel x={350} y={332} r={54} />
      <Wheel x={1050} y={332} r={54} />
      <rect x="1326" y="296" width="14" height="18" rx="5" fill="#fff6d0" />
      <rect x="10" y="150" width="10" height="60" rx="4" fill="#ff5a4f" />
    </svg>
  );
}

/** Rozměry vozů na obrazovce: šířka v px, viewBox a troleje (y ve výkresu). */
const VEHICLE: Record<Vehicle, { w: number; vb: [number, number, number, number]; wires: number[] }> = {
  tram: { w: 380, vb: [0, -20, 2000, 350], wires: [-16] },
  trolleybus: { w: 236, vb: [0, -40, 1465, 420], wires: [-42, -2] },
  bus: { w: 236, vb: [0, -10, 1381, 395], wires: [] },
};
const STREET_H = 104;
const ROAD = 18;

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

      {/* ulice: troleje nahoře, vozovka dole, vůz projíždí zleva doprava (spodek viewBoxu = vozovka) */}
      <div className="relative mt-8 w-full max-w-md overflow-hidden" style={{ height: STREET_H }} aria-hidden>
        {vehicle &&
          VEHICLE[vehicle].wires.map((wy) => {
            const v = VEHICLE[vehicle];
            const scale = v.w / v.vb[2];
            const top = STREET_H - ROAD - v.vb[3] * scale + (wy - v.vb[1]) * scale;
            return <div key={wy} className="absolute inset-x-0 h-px bg-muted/70" style={{ top }} />;
          })}
        <div className="absolute inset-x-0 h-[3px] rounded bg-line" style={{ bottom: ROAD - 3 }} />
        {vehicle === "tram" && <div className="absolute inset-x-0 h-[2px] bg-line/70" style={{ bottom: ROAD - 7 }} />}
        <div className="splash-dashes absolute inset-x-0 bottom-[5px] h-[2px]" />
        {vehicle && (
          <div className="splash-drive absolute" style={{ bottom: ROAD, width: VEHICLE[vehicle].w, height: (VEHICLE[vehicle].w * VEHICLE[vehicle].vb[3]) / VEHICLE[vehicle].vb[2] }}>
            <div className="splash-bounce h-full w-full">{vehicle === "tram" ? <Tram /> : vehicle === "trolleybus" ? <Trolleybus /> : <Bus />}</div>
          </div>
        )}
      </div>

      <p className="mt-4 h-5 text-sm font-semibold text-muted">{vehicle ? (tip === 0 ? LABEL[vehicle] : TIPS[tip]) : " "}</p>
    </div>
  );
}
