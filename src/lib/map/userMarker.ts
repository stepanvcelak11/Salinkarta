/**
 * Moje poloha na mapě: vlastní animovaný vzhled (HTML značka MapLibre).
 * Vzhled se mění v Nastavení → Mapa a hned se projeví ve všech otevřených mapách.
 */
import type { Map as MlMap, Marker } from "maplibre-gl";
import { ME_COLORS, ME_DEFAULTS, ME_SIZES, type MeLook } from "../settings";
import { quietMarker } from "./quietMarker";

export type { MeLook };

let look: MeLook = { ...ME_DEFAULTS.pulse, style: "pulse" };
/** směr pohybu z GPS (° od severu) a kdy přišel */
let gpsHeading: { deg: number; t: number } | null = null;
/** směr podle kompasu telefonu */
let compass: number | null = null;

interface Entry {
  marker: Marker;
  el: HTMLElement;
  hidden: boolean;
}
const entries = new Map<MlMap, Entry>();
/** mapy, kde má být značka schovaná (i když ještě neexistuje) */
const hiddenIn = new WeakSet<MlMap>();

const ICON: Record<MeLook["vehicle"], string> = {
  tram: `<rect x="5" y="5" width="14" height="13" rx="3"/><path d="M5 12h14M9 2h6M12 2v3M8 21l1.5-3M16 21l-1.5-3"/>`,
  trolleybus: `<rect x="4" y="7" width="16" height="11" rx="2.5"/><path d="M4 13h16M9 7 6 2M15 7l-3-5M7 21v-3M17 21v-3"/>`,
  bus: `<rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 21v-3M16 21v-3M9 6.5h6"/>`,
};
const vehicleSvg = (v: MeLook["vehicle"]) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICON[v]}<circle cx="8.5" cy="15" r=".6" fill="currentColor"/><circle cx="15.5" cy="15" r=".6" fill="currentColor"/></svg>`;
const ARROW_SVG = `<svg viewBox="0 0 40 40"><path d="M20 4 L33 33 L20 26 L7 33 Z" fill="var(--c)" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>`;
const HEART_SVG = `<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.7 4.5c2.2 0 3.8 1.3 5.3 3 1.5-1.7 3.1-3 5.3-3 3.7 0 5.8 3.8 4.3 7.2C19.5 16.4 12 21 12 21z" fill="var(--c)" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`;
const STAR_SVG = `<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5-4.9-4.5 6.6-.8z" fill="var(--c)" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>`;

// délky animací se násobí --k (rychlost); .still je vypne
const CSS = `
.bgm{--c:#1E88E5;--k:1;position:relative;width:72px;height:72px;pointer-events:none}
.bgm>*{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}
.bgm .core{width:18px;height:18px;border-radius:50%;background:var(--c);border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.45);box-sizing:border-box}
.bgm .rip{width:18px;height:18px;border-radius:50%;background:var(--c);opacity:0;animation:bgm-rip calc(2.4s*var(--k)) cubic-bezier(.2,.6,.4,1) infinite}
.bgm .rip.b{animation-delay:calc(1.2s*var(--k))}
@keyframes bgm-rip{0%{transform:translate(-50%,-50%) scale(1);opacity:.5}100%{transform:translate(-50%,-50%) scale(3.8);opacity:0}}
.bgm .disk{width:64px;height:64px;border-radius:50%;background:var(--c);opacity:.12;border:1.5px solid var(--c);box-sizing:border-box}
.bgm .sweep{width:64px;height:64px;border-radius:50%;background:conic-gradient(from 0deg,transparent 0deg,transparent 250deg,var(--c) 360deg);opacity:.55;animation:bgm-spin calc(2.2s*var(--k)) linear infinite}
@keyframes bgm-spin{to{transform:translate(-50%,-50%) rotate(360deg)}}
.bgm .cone{width:72px;height:72px;border-radius:50%;background:conic-gradient(from -32deg,var(--c) 0deg,var(--c) 64deg,transparent 64deg);-webkit-mask:radial-gradient(circle,#000 0,#000 20%,transparent 70%);mask:radial-gradient(circle,#000 0,#000 20%,transparent 70%);opacity:.45;animation:bgm-cone calc(2.6s*var(--k)) ease-in-out infinite}
@keyframes bgm-cone{50%{opacity:.25}}
.bgm .glow{width:30px;height:30px;border-radius:50%;background:var(--c);opacity:.25;animation:bgm-breathe calc(2s*var(--k)) ease-in-out infinite}
@keyframes bgm-breathe{50%{transform:translate(-50%,-50%) scale(1.45);opacity:.1}}
.bgm .arrow{width:30px;height:30px;filter:drop-shadow(0 1px 3px rgba(0,0,0,.45))}
.bgm svg{width:100%;height:100%;display:block}
.bgm.nohead .arrow,.bgm.nohead .cone{display:none}
.bgm:not(.nohead) .puck{display:none}
.bgm .ring{width:26px;height:26px;border-radius:50%;background:conic-gradient(var(--c),#fff,var(--c));animation:bgm-spin calc(3s*var(--k)) linear infinite;box-shadow:0 0 14px 3px var(--c)}
.bgm .ring.rb{background:conic-gradient(#ff2d55,#ff9500,#ffcc00,#34c759,#00c7be,#007aff,#af52de,#ff2d55)}
.bgm .ring-in{width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:inset 0 0 0 4px var(--c)}
.bgm .halo{width:26px;height:26px;border-radius:50%;box-shadow:0 0 18px 8px var(--c);opacity:.6;animation:bgm-neon calc(1.6s*var(--k)) ease-in-out infinite}
@keyframes bgm-neon{50%{opacity:.15;transform:translate(-50%,-50%) scale(1.25)}}
.bgm .shadow{width:20px;height:7px;border-radius:50%;background:rgba(0,0,0,.35);filter:blur(1.5px);animation:bgm-shadow calc(1.6s*var(--k)) ease-in-out infinite}
@keyframes bgm-shadow{50%{transform:translate(-50%,-50%) scale(.65);opacity:.5}}
.bgm .pin{top:calc(50% - 26px);width:38px;height:38px;border-radius:50%;display:grid;place-items:center;border:3px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.4);box-sizing:border-box;animation:bgm-bob calc(1.6s*var(--k)) ease-in-out infinite}
.bgm .pin::after{content:"";position:absolute;left:50%;bottom:-8px;transform:translateX(-50%);border:6px solid transparent;border-top:7px solid #fff;border-bottom:0}
@keyframes bgm-bob{50%{transform:translate(-50%,calc(-50% - 6px))}}
.bgm .pin.veh{background:var(--c);color:#fff}
.bgm .pin.veh svg{width:22px;height:22px}
.bgm .pin.emo{background:#fff;border-color:var(--c);font-size:22px;line-height:1;animation:bgm-bob calc(1.6s*var(--k)) ease-in-out infinite,bgm-wig calc(3.2s*var(--k)) ease-in-out infinite}
.bgm .pin.emo::after{border-top-color:var(--c)}
@keyframes bgm-wig{0%,40%,100%{rotate:0deg}45%{rotate:-12deg}55%{rotate:12deg}65%{rotate:-6deg}75%{rotate:0deg}}
.bgm .base{width:12px;height:12px;border-radius:50%;background:var(--c);opacity:0;animation:bgm-rip calc(2.4s*var(--k)) ease-out infinite}
.bgm .heart{width:32px;height:32px;filter:drop-shadow(0 2px 4px rgba(0,0,0,.4));animation:bgm-beat calc(1.2s*var(--k)) ease-in-out infinite}
@keyframes bgm-beat{0%,40%,100%{transform:translate(-50%,-50%) scale(1)}15%{transform:translate(-50%,-50%) scale(1.25)}28%{transform:translate(-50%,-50%) scale(1.08)}}
.bgm .star{width:34px;height:34px;filter:drop-shadow(0 2px 4px rgba(0,0,0,.4));animation:bgm-spin calc(8s*var(--k)) linear infinite}
.bgm .spark{width:7px;height:7px;background:var(--c);clip-path:polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%);animation:bgm-tw calc(1.8s*var(--k)) ease-in-out infinite}
.bgm .spark.s1{left:18%;top:22%}.bgm .spark.s2{left:82%;top:30%;animation-delay:calc(.6s*var(--k))}.bgm .spark.s3{left:70%;top:84%;animation-delay:calc(1.2s*var(--k))}.bgm .spark.s4{left:24%;top:76%;animation-delay:calc(.9s*var(--k))}
@keyframes bgm-tw{0%,100%{opacity:0;transform:translate(-50%,-50%) scale(.3)}50%{opacity:1;transform:translate(-50%,-50%) scale(1.2)}}
.bgm .orb{width:46px;height:46px;border-radius:50%;border:1.5px dashed var(--c);opacity:.9;box-sizing:border-box;animation:bgm-spin calc(3s*var(--k)) linear infinite}
.bgm .orb.o2{width:66px;height:66px;opacity:.5;animation-duration:calc(5.5s*var(--k));animation-direction:reverse}
.bgm .orb i{position:absolute;left:50%;top:-5px;width:9px;height:9px;margin-left:-4.5px;border-radius:50%;background:var(--c);border:2px solid #fff;box-sizing:border-box}
.bgm .orb.o2 i{width:7px;height:7px;margin-left:-3.5px;top:-4px}
.bgm .drop{top:calc(50% - 24px);width:34px;height:34px;border-radius:50% 50% 50% 0;background:var(--c);border:3px solid #fff;box-sizing:border-box;box-shadow:0 3px 8px rgba(0,0,0,.4);transform:translate(-50%,-50%) rotate(-45deg);animation:bgm-drop calc(1.8s*var(--k)) ease-in-out infinite;display:grid;place-items:center}
.bgm .drop b{rotate:45deg;color:#fff;font:900 12px/1 system-ui,-apple-system,sans-serif;letter-spacing:-.02em}
@keyframes bgm-drop{0%,60%,100%{transform:translate(-50%,-50%) rotate(-45deg)}30%{transform:translate(-50%,calc(-50% - 7px)) rotate(-45deg)}}
.bgm.still *{animation:none!important}
:root[data-motion="reduce"] .bgm *{animation:none!important}
@media (prefers-reduced-motion:reduce){.bgm *{animation:none!important}}
`;

function ensureCss() {
  if (typeof document === "undefined" || document.getElementById("bgm-css")) return;
  const s = document.createElement("style");
  s.id = "bgm-css";
  s.textContent = CSS;
  document.head.appendChild(s);
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Vnitřek značky (HTML). */
function inner(l: MeLook): string {
  switch (l.style) {
    case "radar":
      return `<div class="disk"></div><div class="sweep"></div><div class="core"></div>`;
    case "arrow":
      return `${l.cone ? `<div class="cone"></div>` : ""}<div class="glow"></div><div class="arrow">${ARROW_SVG}</div><div class="rip puck"></div><div class="core puck"></div>`;
    case "neon":
      return `<div class="halo"></div><div class="ring${l.rainbow ? " rb" : ""}"></div><div class="ring-in"></div>`;
    case "vehicle":
      return `<div class="base"></div><div class="shadow"></div><div class="pin veh">${vehicleSvg(l.vehicle)}</div>`;
    case "avatar":
      return `<div class="base"></div><div class="shadow"></div><div class="pin emo">${esc(l.emoji)}</div>`;
    case "heart":
      return `<div class="rip"></div><div class="rip b"></div><div class="heart">${HEART_SVG}</div>`;
    case "star":
      return `<div class="glow"></div><div class="spark s1"></div><div class="spark s2"></div><div class="spark s3"></div><div class="spark s4"></div><div class="star">${STAR_SVG}</div>`;
    case "orbit":
      return `<div class="orb o2"><i></i></div><div class="orb"><i></i></div><div class="core"></div>`;
    case "pin":
      return `<div class="base"></div><div class="shadow"></div><div class="drop"><b>${esc(l.initials.trim().toUpperCase() || "•")}</b></div>`;
    default:
      return `<div class="rip"></div><div class="rip b"></div><div class="core"></div>`;
  }
}

/** Špendlíky mají špičku v místě polohy a kreslí se nad ním (pro náhledy). */
export const isPinStyle = (s: MeLook["style"]) => s === "vehicle" || s === "avatar" || s === "pin";

function paint(el: HTMLElement, l: MeLook) {
  ensureCss();
  const k = l.speed === "slow" ? 1.7 : l.speed === "fast" ? 0.55 : 1;
  el.innerHTML = `<div class="bgm${l.speed === "off" ? " still" : ""}" style="--c:${ME_COLORS[l.color] ?? ME_COLORS.blue};--k:${k};scale:${ME_SIZES[l.size] ?? 1}">${inner(l)}</div>`;
  el.setAttribute("aria-hidden", "true");
}

/** Prvek značky pro náhled v nastavení. */
export function meElement(l: MeLook): HTMLElement {
  const el = document.createElement("div");
  paint(el, l);
  return el;
}

function currentHeading(): number | null {
  // za chůze/jízdy je směr z GPS spolehlivější, na místě kompas
  if (gpsHeading && Date.now() - gpsHeading.t < 8000) return gpsHeading.deg;
  return compass;
}

function applyHeading(e: Entry) {
  if (look.style !== "arrow") {
    e.marker.setRotation(0);
    return;
  }
  const h = currentHeading();
  e.el.firstElementChild?.classList.toggle("nohead", h === null);
  e.marker.setRotation(h ?? 0);
}

// —— kompas (Android: deviceorientationabsolute; iOS: webkitCompassHeading, pokud je povolený pohybový senzor)
let compassOn = false;
const onAbs = (ev: DeviceOrientationEvent) => {
  const ios = (ev as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
  let deg: number | null = null;
  if (typeof ios === "number" && !Number.isNaN(ios)) deg = ios;
  else if (ev.absolute && ev.alpha !== null) deg = (360 - ev.alpha) % 360;
  if (deg === null) return;
  // kompas skáče – vyhladit (přes 0/360)
  compass = compass === null ? deg : (compass + ((((deg - compass) % 360) + 540) % 360 - 180) * 0.25 + 360) % 360;
  entries.forEach(applyHeading);
};
function syncCompass() {
  if (typeof window === "undefined") return;
  const want = look.style === "arrow" && entries.size > 0;
  if (want === compassOn) return;
  compassOn = want;
  if (want) {
    window.addEventListener("deviceorientationabsolute", onAbs as EventListener);
    window.addEventListener("deviceorientation", onAbs);
  } else {
    window.removeEventListener("deviceorientationabsolute", onAbs as EventListener);
    window.removeEventListener("deviceorientation", onAbs);
    compass = null;
  }
}

/** Změna vzhledu z nastavení – překreslí všechny otevřené mapy. */
export function setMeLook(l: MeLook) {
  if (JSON.stringify(l) === JSON.stringify(look)) return;
  look = { ...l };
  entries.forEach((e) => {
    paint(e.el, look);
    e.marker.setRotationAlignment(look.style === "arrow" ? "map" : "viewport");
    applyHeading(e);
  });
  syncCompass();
}

/** Směr pohybu z GPS. */
export function setMeHeading(deg: number | null) {
  if (deg === null || !Number.isFinite(deg)) return;
  gpsHeading = { deg, t: Date.now() };
  entries.forEach(applyHeading);
}

/** Přidá, posune nebo (p = null) schová značku mé polohy v dané mapě. */
export function placeMe(lib: { Marker: typeof Marker }, map: MlMap, p: { lat: number; lon: number } | null) {
  let e = entries.get(map);
  if (!p) {
    if (e) {
      e.marker.remove();
      entries.delete(map);
      syncCompass();
    }
    return;
  }
  if (!e) {
    const el = document.createElement("div");
    paint(el, look);
    const marker = quietMarker(new lib.Marker({ element: el, anchor: "center", rotationAlignment: look.style === "arrow" ? "map" : "viewport", pitchAlignment: "viewport" })).setLngLat([p.lon, p.lat]).addTo(map);
    e = { marker, el, hidden: hiddenIn.has(map) };
    if (e.hidden) el.style.display = "none";
    entries.set(map, e);
    map.once("remove", () => {
      entries.delete(map);
      syncCompass();
    });
    applyHeading(e);
    syncCompass();
    return;
  }
  e.marker.setLngLat([p.lon, p.lat]);
}

/** Schovat značku (např. při jízdě z pohledu řidiče). */
export function hideMe(map: MlMap, hidden: boolean) {
  if (hidden) hiddenIn.add(map);
  else hiddenIn.delete(map);
  const e = entries.get(map);
  if (!e) return;
  e.hidden = hidden;
  e.el.style.display = hidden ? "none" : "";
}
