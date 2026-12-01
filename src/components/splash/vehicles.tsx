"use client";

import type { ReactNode } from "react";
import { DARK, Defs, Door, Glass, Led, METAL, RED, Wheel } from "./parts";

// Vozy podle oficiálních bokorysů DPMB (dpmb.cz → Náš vozový park), překreslené jako vektor.
// Spodní hrana viewBoxu = kolejnice / vozovka.

/**
 * Šalina Škoda 13T podle bokorysu DPMB: 5 článků, OBA konce zkosené s čelním sklem,
 * každý článek bílý v červeném rámu, mezi články šedé měchy, malá kola pod 1., 3. a 5. článkem,
 * polopantograf na 5. článku. viewBox: x 0–2000, y −20 (trolej) až 330 (kolejnice).
 */
export function Tram13T() {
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
export function Tr32() {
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
export function Urbanway12() {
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

/* ------------------------------------------------------------------ */
/* Společné pomůcky pro generované vozy (jednotky = cm, zem y = GROUND) */

const GROUND = 330;
const LIGHT_DOOR = "#d5d8db";
const GLASS_LIGHT = "#cfe3ef";

/** Rozdělí volný úsek na okna šířky ~maxW s rozestupem gap. */
function windows(a: number, b: number, maxW = 190, gap = 14): [number, number][] {
  const len = b - a;
  if (len < 60) return [];
  const n = Math.max(1, Math.round(len / maxW));
  const w = (len - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => [a + i * (w + gap), a + i * (w + gap) + w] as [number, number]);
}

/** Volné úseky článku [x0,x1] mezi dveřmi (dveře = [a,b]). */
function gaps(x0: number, x1: number, doors: [number, number][], margin = 26): [number, number][] {
  const out: [number, number][] = [];
  let cur = x0 + margin;
  for (const [a, b] of [...doors].sort((p, q) => p[0] - q[0])) {
    if (a - margin > cur) out.push([cur, a - margin]);
    cur = Math.max(cur, b + margin);
  }
  if (x1 - margin > cur) out.push([cur, x1 - margin]);
  return out;
}

function Bellows({ x, w, y0, y1, color = "#8b9096", line = "#5e6369" }: { x: number; w: number; y0: number; y1: number; color?: string; line?: string }) {
  const n = Math.max(3, Math.round(w / 7));
  return (
    <g>
      <rect x={x} y={y0} width={w} height={y1 - y0} rx="4" fill={color} />
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={`M${x + ((i + 0.5) * w) / n} ${y0 + 4} V${y1 - 4}`} stroke={line} strokeWidth="2" />
      ))}
    </g>
  );
}

/** Kosodélníkový sběrač (klasické brněnské „žluté“ tramvaje). */
function DiamondPanto({ x, roof }: { x: number; roof: number }) {
  return (
    <g>
      <rect x={x - 46} y={roof - 8} width={92} height={10} rx="3" fill="#6b7177" />
      <path d={`M${x} ${roof - 6} L${x - 58} 16 L${x} -16 L${x + 58} 16 Z`} stroke="#e8c21b" strokeWidth="6" strokeLinejoin="round" fill="none" />
      <path d={`M${x - 62} -18 H${x + 62}`} stroke="#e8c21b" strokeWidth="9" strokeLinecap="round" />
      <circle cx={x} cy={-24} r="9" className="splash-spark" fill="#ffe27a" />
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Klasické tramvaje Tatra (T3, K2, KT8D5): šedá střecha, bílá skříň, červený pás, světlé dveře */

interface ClassicCfg {
  sections: number[];
  /** dveře jako zlomky celkové délky [střed, šířka v cm] */
  doors: [number, number][];
  bogies: number[];
  panto: number;
  doubleEnded?: boolean;
  route?: string;
}

function TatraClassic({ sections, doors, bogies, panto, doubleEnded, route }: ClassicCfg) {
  const J = 34;
  const total = sections.reduce((a, b) => a + b, 0) + J * (sections.length - 1);
  const roof = 52;
  const bottom = 288;
  const spans: [number, number][] = [];
  let x = 0;
  for (const l of sections) {
    spans.push([x, x + l]);
    x += l + J;
  }
  const doorRects: [number, number][] = doors.map(([c, w]) => [c * total - w / 2, c * total + w / 2]);
  return (
    <svg viewBox={`0 -30 ${total} ${GROUND + 30}`} className="h-full w-full overflow-visible" aria-hidden>
      <Defs />
      <DiamondPanto x={panto * total} roof={roof} />
      {bogies.map((c) => {
        const bx = c * total;
        return (
          <g key={c}>
            <rect x={bx - 95} y={bottom - 4} width={190} height={22} rx="6" fill="#585e64" />
            <Wheel x={bx - 55} y={GROUND - 16} r={16} />
            <Wheel x={bx + 55} y={GROUND - 16} r={16} />
          </g>
        );
      })}
      {spans.slice(1).map(([a]) => (
        <Bellows key={a} x={a - J} w={J} y0={roof + 14} y1={bottom - 6} />
      ))}
      {spans.map(([a, b], i) => {
        const front = i === spans.length - 1;
        const rear = i === 0;
        const rl = rear ? 34 : 10;
        const rr = front ? 34 : 10;
        const doorsIn = doorRects.filter(([d0, d1]) => d0 >= a - 1 && d1 <= b + 1);
        return (
          <g key={a}>
            {/* skříň */}
            <path
              d={`M${a + rl} ${roof} H${b - rr} Q${b} ${roof} ${b} ${roof + rr} V${bottom} H${a} V${roof + rl} Q${a} ${roof} ${a + rl} ${roof} Z`}
              fill="url(#sk-white)"
            />
            {/* šedá střecha */}
            <path d={`M${a + rl} ${roof} H${b - rr} Q${b - 4} ${roof} ${b - 8} ${roof + 22} H${a + 8} Q${a + 4} ${roof} ${a + rl} ${roof} Z`} fill="#9aa0a6" />
            {/* červený pás pod okny + linka dole */}
            <rect x={a} y={182} width={b - a} height={46} fill={RED} />
            <rect x={a} y={268} width={b - a} height={10} fill={RED} />
            {/* okna */}
            {gaps(a, b, doorsIn, 22).flatMap(([g0, g1]) =>
              windows(g0 + (front && g1 > b - 80 ? 0 : 0), g1 - (front && g1 > b - 60 ? 50 : 0) , 170, 12).map(([w0, w1]) => (
                <rect key={w0} x={w0} y={100} width={w1 - w0} height={66} rx="4" fill={GLASS_LIGHT} stroke="#7d8790" strokeWidth="3" />
              )),
            )}
            {/* dveře */}
            {doorsIn.map(([d0, d1]) => (
              <g key={d0}>
                <rect x={d0} y={88} width={d1 - d0} height={bottom - 88} fill={LIGHT_DOOR} stroke="#8a9097" strokeWidth="3" />
                {[0.12, 0.36, 0.56, 0.8].map((f) => (
                  <rect key={f} x={d0 + (d1 - d0) * f - 8} y={100} width={16} height={bottom - 120} rx="3" fill={GLASS_LIGHT} />
                ))}
                <path d={`M${(d0 + d1) / 2} 92 V${bottom - 4}`} stroke="#8a9097" strokeWidth="3" />
              </g>
            ))}
          </g>
        );
      })}
      {/* čelo (vpravo) a případně zadní stanoviště */}
      <path d={`M${total - 52} 96 H${total - 8} Q${total} 112 ${total - 2} 176 H${total - 52} Z`} fill="url(#sk-glass)" />
      {doubleEnded && <path d="M52 96 H8 Q0 112 2 176 H52 Z" fill="url(#sk-glass)" />}
      <Led x={total - 230} y={66} w={150} h={22} text={route ?? "1"} />
      <rect x={total - 14} y={238} width={12} height={18} rx="4" fill="#fff6d0" />
      <rect x={2} y={238} width={12} height={18} rx="4" fill="#ff5a4f" />
    </svg>
  );
}

export const T3 = () => <TatraClassic sections={[1510]} doors={[[0.15, 120], [0.5, 120], [0.85, 120]]} bogies={[0.27, 0.73]} panto={0.5} route="4" />;
export const K2 = () => (
  <TatraClassic sections={[1060, 1060]} doors={[[0.07, 112], [0.37, 112], [0.63, 112], [0.93, 112]]} bogies={[0.18, 0.5, 0.82]} panto={0.75} route="6" />
);
export const KT8D5 = () => (
  <TatraClassic
    sections={[1150, 760, 1150]}
    doors={[[0.04, 70], [0.24, 112], [0.5, 112], [0.76, 112], [0.96, 70]]}
    bogies={[0.13, 0.37, 0.63, 0.87]}
    panto={0.86}
    doubleEnded
    route="9"
  />
);

/* ------------------------------------------------------------------ */
/* Moderní nízkopodlažní tramvaje (EVO2 Drak, Škoda 45T): červený horní pás a sukně, tmavé dveře */

function ModernTram({ sections, doors, panto, doubleEnded, route, skirts }: { sections: number[]; doors: [number, number][]; panto: number; doubleEnded?: boolean; route: string; skirts: number[] }) {
  const J = 40;
  const total = sections.reduce((a, b) => a + b, 0) + J * (sections.length - 1);
  const roof = 46;
  const bottom = 300;
  const spans: [number, number][] = [];
  let x = 0;
  for (const l of sections) {
    spans.push([x, x + l]);
    x += l + J;
  }
  const doorRects: [number, number][] = doors.map(([c, w]) => [c * total - w / 2, c * total + w / 2]);
  const px = panto * total;
  return (
    <svg viewBox={`0 -30 ${total} ${GROUND + 30}`} className="h-full w-full overflow-visible" aria-hidden>
      <Defs />
      {/* polopantograf */}
      <g stroke="#e8c21b" strokeWidth="7" strokeLinecap="round" fill="none">
        <path d={`M${px - 60} ${roof} L${px + 50} ${roof - 26} L${px - 30} -14`} />
        <path d={`M${px - 66} -16 H${px + 6}`} strokeWidth="9" />
      </g>
      <circle cx={px - 30} cy={-22} r="9" className="splash-spark" fill="#ffe27a" />
      {/* střešní kryty */}
      {spans.map(([a, b]) => (
        <rect key={`r${a}`} x={a + (b - a) * 0.25} y={roof - 14} width={(b - a) * 0.4} height={16} rx="4" fill="#c4c8cc" />
      ))}
      {spans.slice(1).map(([a]) => (
        <Bellows key={a} x={a - J} w={J} y0={roof + 10} y1={bottom - 4} />
      ))}
      {skirts.map((c) => (
        <g key={c}>
          <rect x={c * total - 80} y={bottom - 16} width={160} height={30} rx="8" fill="#3b4045" />
          <Wheel x={c * total - 40} y={GROUND - 14} r={14} />
          <Wheel x={c * total + 40} y={GROUND - 14} r={14} />
        </g>
      ))}
      {spans.map(([a, b], i) => {
        const front = i === spans.length - 1;
        const rear = i === 0;
        const nose = 46;
        const d = [
          `M${rear ? a + (doubleEnded ? nose : 18) : a} ${roof}`,
          `H${front ? b - nose : b}`,
          front ? `Q${b - 8} ${roof} ${b} ${roof + 120} L${b + 8} ${bottom - 30} Q${b + 8} ${bottom} ${b - 20} ${bottom}` : `V${bottom}`,
          `H${rear ? a + 20 : a}`,
          rear ? (doubleEnded ? `Q${a - 8} ${bottom} ${a - 8} ${bottom - 30} L${a} ${roof + 120} Q${a + 8} ${roof} ${a + nose} ${roof}` : `Q${a} ${bottom} ${a} ${bottom - 20} V${roof + 18} Q${a} ${roof} ${a + 18} ${roof}`) : `V${roof}`,
          "Z",
        ].join(" ");
        const doorsIn = doorRects.filter(([d0, d1]) => d0 >= a - 1 && d1 <= b + 1);
        return (
          <g key={a}>
            <path d={d} fill="url(#sk-white)" />
            {/* červený horní pás */}
            <path d={`M${a + (rear ? 30 : 0)} ${roof + 2} H${b - (front ? 40 : 0)} V${roof + 26} H${a + (rear ? 18 : 0)} Z`} fill={RED} />
            {/* červená sukně s výřezy nad podvozky */}
            <rect x={a + (rear ? 10 : 0)} y={bottom - 44} width={b - a - (rear ? 10 : 0) - (front ? 12 : 0)} height={34} fill={RED} />
            {gaps(a, b, doorsIn, 22).flatMap(([g0, g1]) =>
              windows(g0 + (rear && doubleEnded ? 40 : 0), g1 - (front ? 50 : 0), 150, 10).map(([w0, w1]) => <Glass key={w0} x={w0} y={96} w={w1 - w0} h={112} r={4} />),
            )}
            {doorsIn.map(([d0, d1]) => (
              <Door key={d0} x0={d0} x1={d1} y0={86} y1={bottom - 8} frame="#1d1f22" />
            ))}
          </g>
        );
      })}
      {/* čelní sklo */}
      <path d={`M${total - 44} 74 Q${total - 6} 80 ${total} 196 L${total - 40} 196 Z`} fill="url(#sk-glass)" />
      {doubleEnded && <path d="M44 74 Q6 80 0 196 L40 196 Z" fill="url(#sk-glass)" />}
      <Led x={total - 260} y={60} w={140} h={22} text={route} />
      <rect x={total - 10} y={250} width={12} height={16} rx="4" fill="#fff6d0" />
      <rect x={-2} y={250} width={12} height={16} rx="4" fill="#ff5a4f" />
    </svg>
  );
}

export const EVO2 = () => <ModernTram sections={[1150, 1150]} doors={[[0.12, 120], [0.4, 130], [0.62, 130], [0.9, 120]]} skirts={[0.2, 0.8]} panto={0.65} route="10" />;
export const T45 = () => (
  <ModernTram sections={[1180, 660, 1180]} doors={[[0.1, 120], [0.3, 130], [0.5, 130], [0.7, 130], [0.9, 120]]} skirts={[0.2, 0.5, 0.8]} panto={0.82} doubleEnded route="12" />
);

/* ------------------------------------------------------------------ */
/* Kloubové a sólo autobusy / trolejbusy (Solaris Urbino 18, Škoda 31Tr, SOR NS 12) */

interface BusCfg {
  sections: number[];
  doors: [number, number][];
  wheels: number[];
  poles?: boolean;
  route?: string;
  roofBoxes?: [number, number][];
  frontSwoosh?: boolean;
}

function CityBus({ sections, doors, wheels, poles, route, roofBoxes = [], frontSwoosh }: BusCfg) {
  const J = 46;
  const G = 345;
  const total = sections.reduce((a, b) => a + b, 0) + J * (sections.length - 1);
  const roof = 40;
  const bottom = 328;
  const spans: [number, number][] = [];
  let x = 0;
  for (const l of sections) {
    spans.push([x, x + l]);
    x += l + J;
  }
  const doorRects: [number, number][] = doors.map(([c, w]) => [c * total - w / 2, c * total + w / 2]);
  const top = poles ? -70 : -6;
  return (
    <svg viewBox={`0 ${top} ${total} ${G - top}`} className="h-full w-full overflow-visible" aria-hidden>
      <Defs />
      {poles && (
        <g strokeLinecap="round">
          <path d={`M${total * 0.42} ${roof - 10} L60 -64`} stroke={METAL} strokeWidth="10" />
          <path d={`M${total * 0.42 - 12} ${roof - 2} L40 -24`} stroke={METAL} strokeWidth="10" />
          <path d="M36 -64 H84 M16 -24 H64" stroke="#22262a" strokeWidth="13" />
          <circle cx="60" cy="-68" r="11" className="splash-spark" fill="#ffe27a" />
          <circle cx="40" cy="-28" r="11" className="splash-spark splash-spark-2" fill="#ffe27a" />
        </g>
      )}
      {!poles && (
        <g className="splash-puff">
          <circle cx="-18" cy="322" r="24" fill="#b8bec5" />
          <circle cx="-60" cy="300" r="32" fill="#cfd4d9" />
        </g>
      )}
      {roofBoxes.map(([a, b]) => (
        <path key={a} d={`M${a * total} ${roof + 4} Q${a * total + 6} ${roof - 26} ${a * total + 40} ${roof - 28} H${b * total - 30} Q${b * total} ${roof - 26} ${b * total} ${roof + 4} Z`} fill="#f2f2f2" stroke="#c9cbcd" strokeWidth="3" />
      ))}
      {spans.slice(1).map(([a]) => (
        <Bellows key={a} x={a - J} w={J} y0={roof + 6} y1={bottom - 10} color="#9a9fa5" line="#6b7076" />
      ))}
      {spans.map(([a, b], i) => {
        const front = i === spans.length - 1;
        const rear = i === 0;
        const doorsIn = doorRects.filter(([d0, d1]) => d0 >= a - 1 && d1 <= b + 1);
        const d = `M${rear ? a + 30 : a} ${roof} H${front ? b - 60 : b} ${front ? `Q${b - 4} ${roof} ${b + 6} ${roof + 70} L${b + 14} ${bottom}` : `V${bottom}`} H${rear ? a + 6 : a} ${rear ? `L${a} ${roof + 36} Q${a + 2} ${roof} ${a + 30} ${roof}` : `V${roof}`} Z`;
        return (
          <g key={a}>
            <path d={d} fill="url(#sk-white)" />
            {/* černý okenní pás */}
            <rect x={a + (rear ? 8 : 0)} y={88} width={b - a - (rear ? 8 : 0) + (front ? 8 : 0)} height={168} fill={DARK} />
            {/* červený spodek */}
            <rect x={a + (rear ? 6 : 0)} y={262} width={b - a - (rear ? 6 : 0) + (front ? 12 : 0)} height={bottom - 262} fill={RED} />
            {gaps(a, b, doorsIn, 14).flatMap(([g0, g1]) =>
              windows(g0, g1 - (front ? 20 : 0), 200, 12).map(([w0, w1]) => <Glass key={w0} x={w0} y={100} w={w1 - w0} h={144} r={4} />),
            )}
            {doorsIn.map(([d0, d1]) => (
              <Door key={d0} x0={d0} x1={d1} y0={92} y1={bottom - 2} frame="#1d1f22" />
            ))}
          </g>
        );
      })}
      {frontSwoosh && <path d={`M${total - 160} ${roof} Q${total} ${roof - 2} ${total + 8} ${roof + 70} L${total + 14} ${bottom} H${total - 8} L${total - 14} ${roof + 76} Q${total - 30} ${roof + 22} ${total - 160} ${roof + 22} Z`} fill={RED} />}
      {/* čelní sklo, zrcátko */}
      <path d={`M${total - 6} ${roof + 60} L${total + 6} ${roof + 60} L${total + 12} 250 H${total} Z`} fill={DARK} />
      <path d={`M${total - 20} ${roof + 20} Q${total + 40} ${roof + 12} ${total + 48} ${roof + 44} L${total + 44} ${roof + 84}`} stroke="#1d1f22" strokeWidth="11" fill="none" strokeLinecap="round" />
      {wheels.map((c) => (
        <g key={c}>
          <circle cx={c * total} cy={G - 52} r={64} fill="#111" />
          <Wheel x={c * total} y={G - 50} r={50} />
        </g>
      ))}
      {route && <Led x={total - 300} y={56} w={190} h={26} text={route} />}
      <rect x={total - 2} y={282} width={14} height={18} rx="5" fill="#fff6d0" />
      <rect x={4} y={150} width={10} height={60} rx="4" fill="#ff5a4f" />
    </svg>
  );
}

export const Urbino18 = () => (
  <CityBus sections={[740, 1010]} doors={[[0.12, 140], [0.32, 140], [0.62, 140], [0.9, 140]]} wheels={[0.22, 0.55, 0.81]} route="44 Kamenný vrch" roofBoxes={[[0.05, 0.2]]} />
);
export const Tr31 = () => (
  <CityBus
    sections={[800, 1030]}
    doors={[[0.08, 140], [0.3, 140], [0.62, 140], [0.9, 140]]}
    wheels={[0.21, 0.56, 0.84]}
    poles
    route="36 Komín"
    roofBoxes={[[0.48, 0.62], [0.7, 0.84]]}
  />
);
export const SorNS12 = () => <CityBus sections={[1200]} doors={[[0.12, 140], [0.5, 150], [0.88, 140]]} wheels={[0.3, 0.74]} route="67 Bystrc" frontSwoosh roofBoxes={[[0.62, 0.8]]} />;

/* ------------------------------------------------------------------ */

export type Mode = "tram" | "trolleybus" | "bus";

export interface VehicleDef {
  id: string;
  name: string;
  mode: Mode;
  /** šířka na obrazovce v px */
  w: number;
  /** viewBox [x, y, šířka, výška] – spodní hrana = vozovka/kolejnice */
  vb: [number, number, number, number];
  /** y trolejí ve výkresu */
  wires: number[];
  Draw: () => ReactNode;
}

const TRAM_PX = 0.125; // px na cm (šaliny)
const BUS_PX = 0.18; // px na cm (autobusy a trolejbusy – jinak by byly maličké)

const tramDef = (id: string, name: string, len: number, Draw: () => ReactNode): VehicleDef => {
  const total = len;
  return { id, name, mode: "tram", w: Math.round(total * TRAM_PX), vb: [0, -30, total, GROUND + 30], wires: [-22], Draw };
};
const busDef = (id: string, name: string, mode: Mode, sections: number[], Draw: () => ReactNode): VehicleDef => {
  const total = sections.reduce((a, b) => a + b, 0) + 46 * (sections.length - 1);
  const top = mode === "trolleybus" ? -70 : -6;
  return { id, name, mode, w: Math.round(total * BUS_PX), vb: [0, top, total, 345 - top], wires: mode === "trolleybus" ? [-68, -28] : [], Draw };
};

export const FLEET: VehicleDef[] = [
  { id: "13t", name: "Škoda 13T", mode: "tram", w: 380, vb: [0, -20, 2000, 350], wires: [-16], Draw: Tram13T },
  tramDef("t3", "Tatra T3", 1510, T3),
  tramDef("k2", "Tatra K2", 1060 * 2 + 34, K2),
  tramDef("kt8", "Tatra KT8D5", 1150 * 2 + 760 + 68, KT8D5),
  tramDef("evo2", "EVO2 Drak", 1150 * 2 + 40, EVO2),
  tramDef("45t", "Škoda 45T", 1180 * 2 + 660 + 80, T45),
  { id: "32tr", name: "Škoda 32Tr", mode: "trolleybus", w: 236, vb: [0, -40, 1465, 420], wires: [-42, -2], Draw: Tr32 },
  busDef("31tr", "Škoda 31Tr", "trolleybus", [800, 1030], Tr31),
  { id: "urbanway", name: "Iveco Urbanway", mode: "bus", w: 236, vb: [0, -10, 1381, 395], wires: [], Draw: Urbanway12 },
  busDef("urbino18", "Solaris Urbino 18", "bus", [740, 1010], Urbino18),
  busDef("sorns", "SOR NS 12", "bus", [1200], SorNS12),
];
