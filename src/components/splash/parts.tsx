"use client";

import { createContext, useContext } from "react";

// Vozy podle oficiálních bokorysů DPMB (dpmb.cz → Náš vozový park), překreslené jako vektor.
// Souřadnice jsou v jednotkách výkresu; spodní hrana viewBoxu = kolejnice / vozovka.
/** true = vůz je zrcadlený (jede zprava doleva) – nápisy se otočí zpět, aby byly čitelné */
export const FlipContext = createContext(false);

export const RED = "#D7262D";
export const DARK = "#2a2d31";
export const METAL = "#3B4249";

export function Glass({ x, y, w, h, r = 6 }: { x: number; y: number; w: number; h: number; r?: number }) {
  return <rect x={x} y={y} width={w} height={h} rx={r} fill="url(#sk-glass)" />;
}

/** Kolo s otáčejícím se diskem (velikost v jednotkách výkresu). */
export function Wheel({ x, y, r }: { x: number; y: number; r: number }) {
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
export function Door({ x0, x1, y0, y1, frame = DARK }: { x0: number; x1: number; y0: number; y1: number; frame?: string }) {
  const w = x1 - x0;
  return (
    <g>
      <rect x={x0} y={y0} width={w} height={y1 - y0} rx="4" fill={frame} />
      <Glass x={x0 + w * 0.08} y={y0 + 12} w={w * 0.38} h={(y1 - y0) * 0.78} r={3} />
      <Glass x={x0 + w * 0.54} y={y0 + 12} w={w * 0.38} h={(y1 - y0) * 0.78} r={3} />
    </g>
  );
}

export function Led({ x, y, w, h, text }: { x: number; y: number; w: number; h: number; text: string }) {
  const flip = useContext(FlipContext);
  return (
    <g transform={flip ? `translate(${2 * x + w} 0) scale(-1 1)` : undefined}>
      <rect x={x} y={y} width={w} height={h} rx="3" fill="#0d0f10" />
      <text x={x + w / 2} y={y + h * 0.76} textAnchor="middle" fontSize={h * 0.7} fontWeight="700" fill="#ffae3b" fontFamily="system-ui, sans-serif" textLength={w * 0.86} lengthAdjust="spacingAndGlyphs">
        {text}
      </text>
    </g>
  );
}

export function Defs() {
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

