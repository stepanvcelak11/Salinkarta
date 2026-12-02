import { ACCENT_RGB, type Settings } from "./settings";

/** Je teď tmavý motiv? (volba v Nastavení, jinak podle systému) */
export function isDark(): boolean {
  if (typeof document === "undefined") return false;
  const t = document.documentElement.dataset.theme;
  if (t === "dark") return true;
  if (t === "light") return false;
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

/** Použije vzhled z nastavení na celou stránku (motiv, barva zvýraznění, velikost písma). */
export function applyAppearance(a: Settings["appearance"]) {
  const root = document.documentElement;
  if (a.theme === "system") delete root.dataset.theme;
  else root.dataset.theme = a.theme;
  const [light, dark] = ACCENT_RGB[a.accent] ?? ACCENT_RGB.red;
  root.style.setProperty("--accent-light", light);
  root.style.setProperty("--accent-dark", dark);
  root.style.fontSize = a.textScale === 1 ? "" : `${Math.round(a.textScale * 100)}%`;
  // vysoký kontrast: z Nastavení, nebo když ho chce systém (Zvýšit kontrast v telefonu)
  if (a.contrast === "high" || window.matchMedia?.("(prefers-contrast: more)").matches) root.dataset.contrast = "high";
  else delete root.dataset.contrast;
  if (a.reduceMotion) root.dataset.motion = "reduce";
  else delete root.dataset.motion;
  // barva lišty prohlížeče podle motivu
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])') ?? (() => {
    const m = document.createElement("meta");
    m.name = "theme-color";
    document.head.appendChild(m);
    return m;
  })();
  meta.content = isDark() ? "#0D0F13" : "#F3F4F7";
}

/** Skript do <head>: vzhled ještě před prvním vykreslením (žádné probliknutí). */
export const APPEARANCE_BOOT = `try{var s=JSON.parse(localStorage.getItem("brnogo.settings.v1")||"{}").appearance||{};var r=document.documentElement;var A=${JSON.stringify(
  Object.fromEntries(Object.entries(ACCENT_RGB).map(([k, v]) => [k, [v[0], v[1]]])),
)};if(s.theme==="light"||s.theme==="dark")r.dataset.theme=s.theme;var c=A[s.accent];if(c){r.style.setProperty("--accent-light",c[0]);r.style.setProperty("--accent-dark",c[1]);}if(s.textScale&&s.textScale!==1)r.style.fontSize=Math.round(s.textScale*100)+"%";if(s.reduceMotion)r.dataset.motion="reduce";if(s.contrast==="high")r.dataset.contrast="high";}catch(e){}`;
