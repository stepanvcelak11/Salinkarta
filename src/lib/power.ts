/**
 * Úsporný režim: méně animací, řidší překreslování vozů, méně přesná (a úspornější) GPS,
 * mapa v nižším rozlišení. „auto“ = zapne se sám, když baterie klesne pod 20 % a nenabíjí se
 * (kde prohlížeč stav baterie prozradí – Chrome/Android), nebo když systém chce omezit pohyb.
 */
export type EcoPref = "auto" | "on" | "off";

let pref: EcoPref = "auto";
let lowBattery = false;
let eco = false;
const listeners = new Set<(on: boolean) => void>();
let batteryHooked = false;

function recompute() {
  const next = pref === "on" || (pref === "auto" && lowBattery);
  if (next === eco) return;
  eco = next;
  if (typeof document !== "undefined") {
    if (eco) document.documentElement.dataset.eco = "1";
    else delete document.documentElement.dataset.eco;
  }
  listeners.forEach((l) => l(eco));
}

interface BatteryLike extends EventTarget {
  level: number;
  charging: boolean;
}

function hookBattery() {
  if (batteryHooked || typeof navigator === "undefined") return;
  batteryHooked = true;
  const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryLike> };
  nav
    .getBattery?.()
    .then((b) => {
      const upd = () => {
        lowBattery = !b.charging && b.level <= 0.2;
        recompute();
      };
      b.addEventListener("levelchange", upd);
      b.addEventListener("chargingchange", upd);
      upd();
    })
    .catch(() => {});
}

export function setEcoPref(p: EcoPref) {
  pref = p;
  if (p === "auto") hookBattery();
  recompute();
}

export const isEco = () => eco;
export const ecoBecauseBattery = () => pref === "auto" && lowBattery;

export function subscribeEco(fn: (on: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
