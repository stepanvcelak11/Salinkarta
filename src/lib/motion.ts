/**
 * Jsem už na cestě? Z posledních poloh GPS pozná, že se hýbeš (jdeš / jedeš), a ne sedíš doma.
 * Pak nemá smysl psát „Vyraz“ – spíš „stíháš, rezerva 4 min“ nebo „přidej do kroku“.
 */
interface Fix {
  lat: number;
  lon: number;
  t: number;
}

const fixes: Fix[] = [];
const subs = new Set<() => void>();
let moving = false;

const distM = (a: Fix, b: Fix) => Math.hypot((a.lon - b.lon) * 72_900, (a.lat - b.lat) * 111_320);

/** okno, ze kterého se počítá pohyb */
const WINDOW_MS = 90_000;
/** aspoň tolik metrů za okno (GPS ve městě kolísá o desítky metrů i na místě) */
const MIN_MOVE_M = 45;
/** a aspoň takovou rychlostí (~2,2 km/h) */
const MIN_SPEED = 0.6;

/** Vyhodnocení z posloupnosti poloh (čistá funkce – testovatelná). */
export function movingFrom(list: Fix[], now: number): boolean {
  const recent = list.filter((f) => now - f.t <= WINDOW_MS);
  if (recent.length < 3) return false;
  const last = recent[recent.length - 1];
  if (now - last.t > 30_000) return false; // poloha dlouho nepřišla
  const first = recent[0];
  const dt = (last.t - first.t) / 1000;
  if (dt < 20) return false;
  const d = distM(first, last);
  // přímá vzdálenost, ne součet skoků – šum GPS na místě se tak nesčítá
  return d >= MIN_MOVE_M && d / dt >= MIN_SPEED;
}

/** Nová poloha z GPS (jen přesnější než ~60 m, jinak je to šum). */
export function recordFix(lat: number, lon: number, t: number, accuracyM: number) {
  if (accuracyM > 60) return;
  fixes.push({ lat, lon, t });
  while (fixes.length && t - fixes[0].t > WINDOW_MS) fixes.shift();
  const m = movingFrom(fixes, t);
  if (m !== moving) {
    moving = m;
    subs.forEach((f) => f());
  }
}

/** Hýbu se teď? (poloha stará víc než 30 s = nevím → ne) */
export function isMoving(now = Date.now()): boolean {
  return moving && movingFrom(fixes, now);
}

export function subscribeMoving(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

/** Zastávka, u které podle hlavní obrazovky právě stojíš (pro texty hlídané cesty). */
let hereStop: { id: string; name: string } | null = null;
export const setHereStop = (s: { id: string; name: string } | null) => {
  hereStop = s;
};
export const getHereStop = () => hereStop;
