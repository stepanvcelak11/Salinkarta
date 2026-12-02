"use client";

import { useMemo } from "react";

/**
 * Měsíční motiv úvodní obrazovky – každý měsíc něco jiného z brněnského roku.
 * Kreslí se přes celou obrazovku pod logem (jen dekorace, bez interakce).
 */
type Particle = "snow" | "frost" | "rain" | "petal" | "firework" | "sun" | "star" | "leaf" | "fog" | "grape";

interface Theme {
  name: string;
  /** krátký text pod vozem */
  caption: string;
  particle: Particle;
  /** barvy částic */
  colors: string[];
  count: number;
  /** girlanda světýlek na trolejích */
  lights?: boolean;
}

export const MONTH_THEMES: Theme[] = [
  { name: "Leden", caption: "Zimní provoz – na zastávkách klouže", particle: "snow", colors: ["#ffffff", "#dbe9ff"], count: 46 },
  { name: "Únor", caption: "Mrzne – šalina je teplejší než chodník", particle: "frost", colors: ["#a9d6ff", "#e8f4ff"], count: 30 },
  { name: "Březen", caption: "Jarní přeháňky – deštník s sebou", particle: "rain", colors: ["#7fb0e6"], count: 60 },
  { name: "Duben", caption: "Kvetou sakury na Kraví hoře", particle: "petal", colors: ["#ffc1d9", "#ffd9e8", "#ff9ec4"], count: 34 },
  { name: "Květen", caption: "Ignis Brunensis – ohňostroje nad přehradou", particle: "firework", colors: ["#ffd23f", "#ff5d73", "#5dd6ff", "#9b7bff"], count: 6 },
  { name: "Červen", caption: "Dlouhé večery – noční rozjezd tě doveze", particle: "sun", colors: ["#ffcf3f"], count: 1 },
  { name: "Červenec", caption: "Léto na Prýglu – šalina 1 na Bystrc", particle: "sun", colors: ["#ffb02e"], count: 1 },
  { name: "Srpen", caption: "Perseidy – padají hvězdy nad Brnem", particle: "star", colors: ["#fff6c8", "#ffffff"], count: 40 },
  { name: "Září", caption: "Vinobraní na Zelňáku", particle: "grape", colors: ["#7b3fa0", "#9c5cc4", "#b7d36b"], count: 24 },
  { name: "Říjen", caption: "Padá listí na Lužánkách", particle: "leaf", colors: ["#e0702b", "#c94a2a", "#e9a23b", "#b5542a"], count: 30 },
  { name: "Listopad", caption: "Mlhavá rána – počítej s rezervou", particle: "fog", colors: ["#b8bfca"], count: 4 },
  { name: "Prosinec", caption: "Vánoční trhy na Svoboďáku", particle: "snow", colors: ["#ffffff", "#ffe9a8"], count: 50, lights: true },
];

/** Motiv pro dnešek (pro vyzkoušení jde vynutit ?motiv=1…12). */
export function currentTheme(): Theme {
  let m = new Date().getMonth();
  try {
    const q = Number(new URLSearchParams(window.location.search).get("motiv"));
    if (q >= 1 && q <= 12) m = q - 1;
  } catch {
    /* nic */
  }
  return MONTH_THEMES[m];
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Světlé částice (sníh, hvězdy) by na světlém pozadí zmizely – ve světlém režimu ztmavit. */
function forScheme(colors: string[]): string[] {
  let dark = true;
  try {
    dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    /* nic */
  }
  if (dark) return colors;
  return colors.map((c) => (["#ffffff", "#dbe9ff", "#e8f4ff", "#ffe9a8", "#fff6c8"].includes(c.toLowerCase()) ? (c === "#ffe9a8" ? "#e3b341" : "#9fb4cf") : c));
}

export function MonthTheme({ theme }: { theme: Theme }) {
  const items = useMemo(
    () => {
      const colors = forScheme(theme.colors);
      return Array.from({ length: theme.count }, (_, i) => ({
        i,
        left: rnd(0, 100),
        top: rnd(0, 70),
        delay: -rnd(0, 6),
        dur: rnd(0.75, 1.3),
        size: rnd(0.6, 1.4),
        color: colors[i % colors.length],
        rot: rnd(0, 360),
      }));
    },
    [theme],
  );

  return (
    <div className={`month-theme month-${theme.particle} pointer-events-none absolute inset-0 overflow-hidden`} aria-hidden>
      {theme.particle === "sun" && (
        <div className="month-sun absolute -right-16 -top-16 h-56 w-56 rounded-full" style={{ background: `radial-gradient(circle, ${theme.colors[0]}cc 0 28%, ${theme.colors[0]}33 45%, transparent 70%)` }} />
      )}
      {theme.particle === "fog" &&
        items.map((p) => (
          <div
            key={p.i}
            className="month-fog absolute h-24 w-[240%] rounded-full"
            style={{ top: `${12 + p.i * 17}%`, left: "-70%", background: `radial-gradient(ellipse at center, ${p.color}30, transparent 65%)`, animationDelay: `${p.delay}s`, animationDuration: `${9 + p.i * 2}s` }}
          />
        ))}
      {theme.particle === "firework" &&
        items.map((p) => (
          <div key={p.i} className="month-burst absolute" style={{ left: `${8 + ((p.i * 17) % 84)}%`, top: `${6 + ((p.i * 23) % 34)}%`, animationDelay: `${-1.1 - p.i * 0.45}s`, color: p.color, transform: `scale(${p.size})` }}>
            {Array.from({ length: 12 }, (_, k) => (
              <span key={k} className="month-ray" style={{ transform: `rotate(${k * 30}deg)` }} />
            ))}
          </div>
        ))}
      {["snow", "frost", "rain", "petal", "leaf", "grape"].includes(theme.particle) &&
        items.map((p) => (
          <span
            key={p.i}
            className={`month-fall month-${theme.particle}-p absolute`}
            style={{
              left: `${p.left}%`,
              top: "-6%",
              animationDelay: `${p.delay}s`,
              animationDuration: `${(theme.particle === "rain" ? 0.9 : theme.particle === "snow" ? 7 : 5.5) * p.dur}s`,
              ["--s" as string]: p.size,
              ["--r" as string]: `${p.rot}deg`,
              color: p.color,
              background: theme.particle === "frost" ? undefined : p.color,
            }}
          >
            {theme.particle === "frost" ? "❄" : null}
          </span>
        ))}
      {theme.particle === "star" &&
        items.map((p) => (
          <span
            key={p.i}
            className={p.i % 8 === 0 ? "month-shoot absolute" : "month-twinkle absolute rounded-full"}
            style={{ left: `${p.left}%`, top: `${p.top * 0.6}%`, width: 2 * p.size, height: 2 * p.size, background: p.color, animationDelay: `${p.delay}s` }}
          />
        ))}
    </div>
  );
}

/** Girlanda světýlek (prosinec) – zavěšená na trolejích ulice. */
export function Garland({ top }: { top: number }) {
  const bulbs = Array.from({ length: 22 }, (_, i) => i);
  const colors = ["#ff4d4d", "#ffd23f", "#4dd67a", "#5db8ff"];
  return (
    <div className="pointer-events-none absolute inset-x-0" style={{ top }} aria-hidden>
      {bulbs.map((i) => (
        <span
          key={i}
          className="month-bulb absolute h-[5px] w-[5px] rounded-full"
          style={{ left: `${2 + i * 4.5}%`, top: 3 + Math.sin(i * 0.9) * 3, background: colors[i % 4], animationDelay: `${(i % 4) * 0.25}s`, boxShadow: `0 0 6px ${colors[i % 4]}` }}
        />
      ))}
    </div>
  );
}
