/**
 * Probíhající cesta („Jedu tímto“) a historie cest pro statistiky – vše jen v tomto zařízení.
 */
import { haversine } from "./geo";
import type { Connection, LatLon, Mode } from "./types";

export interface ActiveTrip {
  id: string;
  startedAt: number;
  connection: Connection;
  /** `stops` = zastávky uložené u cíle (náhradní spojení pak hledá do všech) */
  target: (LatLon & { name: string; stops?: string[] }) | null;
  /** chůze na nástupní zastávku (min) v okamžiku spuštění, vč. rezervy na cestu z budovy */
  walkMin: number;
  /** chůzi nastavil uživatel ručně (nepřepočítávat podle GPS) */
  walkManual?: boolean;
  /** vůz pro každý úsek, jakmile ho poznáme */
  vehicleIds: (number | null)[];
  /** co už jsme ohlásili (klíče upozornění) */
  told: string[];
  /** uživatel potvrdil nástup do úseku (nebo ho poznala živá poloha) */
  boarded: number[];
}

export interface TripLog {
  at: number;
  dep: number;
  arr: number;
  lines: string[];
  modes: Mode[];
  /** ujeté km ve voze (po zastávkách) */
  km: number;
  /** minut ve voze */
  rideMin: number;
  /** minut čekání na přestupech */
  waitMin: number;
  from: string;
  to: string;
  transfers: number;
  /** zpoždění, se kterým jsme dojeli (min) */
  lateMin: number;
  /** projeté úseky: pro každý úsek body zastávek [lat, lon] (pro mapu „Projeté Brno“) */
  segs?: [number, number][][];
  /** názvy všech projetých zastávek */
  stops?: string[];
}

const TRIP_KEY = "brnogo.trip.v1";
const LOG_KEY = "brnogo.trips.v1";

const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* plné úložiště / soukromý režim */
  }
};

export function loadTrip(): ActiveTrip | null {
  const t = read<ActiveTrip | null>(TRIP_KEY, null);
  return t && t.connection?.legs?.length ? t : null;
}
export const saveTrip = (t: ActiveTrip | null) => write(TRIP_KEY, t);

export function newTrip(connection: Connection, target: ActiveTrip["target"], walkMin: number): ActiveTrip {
  return {
    id: `${connection.id}-${Date.now().toString(36)}`,
    startedAt: Date.now(),
    connection,
    target,
    walkMin,
    vehicleIds: connection.legs.map((l) => l.vehicle?.id ?? null),
    told: [],
    boarded: [],
  };
}

/** Délka úseku po zastávkách v km. */
export function legKm(path: LatLon[] | undefined): number {
  if (!path || path.length < 2) return 0;
  let m = 0;
  for (let i = 1; i < path.length; i++) m += haversine(path[i - 1], path[i]);
  // vůz nejede vzdušnou čarou mezi zastávkami – průměrně ~12 % víc
  return (m * 1.12) / 1000;
}

export function tripToLog(t: ActiveTrip, lateMin: number): TripLog {
  const c = t.connection;
  const legs = c.legs;
  let waitMin = 0;
  for (let i = 1; i < legs.length; i++) waitMin += Math.max(0, (legs[i].departure - legs[i - 1].arrival) / 60_000 - (legs[i].transferWalkMin ?? 0));
  return {
    at: t.startedAt,
    dep: legs[0].departure,
    arr: c.arrival,
    lines: legs.map((l) => l.line),
    modes: legs.map((l) => l.mode),
    km: Math.round(legs.reduce((s, l) => s + legKm(l.path), 0) * 10) / 10,
    rideMin: Math.round(legs.reduce((s, l) => s + (l.arrival - l.departure) / 60_000, 0)),
    waitMin: Math.round(waitMin),
    from: legs[0].fromStopName,
    to: t.target?.name ?? legs[legs.length - 1].toStopName,
    transfers: c.transfers,
    lateMin: Math.max(0, Math.round(lateMin)),
    segs: legs.map((l) => (l.path ?? []).map((p) => [Math.round(p.lat * 1e4) / 1e4, Math.round(p.lon * 1e4) / 1e4] as [number, number])),
    stops: [...new Set(legs.flatMap((l) => (l.path ?? []).map((p) => p.name)))],
  };
}

export const loadLogs = (): TripLog[] => {
  const l = read<TripLog[]>(LOG_KEY, []);
  return Array.isArray(l) ? l : [];
};
export function addLog(log: TripLog) {
  const list = loadLogs();
  // stejná cesta dvakrát (např. dvě záložky) se nepočítá
  if (list.some((x) => x.dep === log.dep && x.lines.join() === log.lines.join())) return;
  list.push(log);
  write(LOG_KEY, list.slice(-2000));
}
export const clearLogs = () => write(LOG_KEY, null);

// ---- statistiky ---------------------------------------------------------------------------
/** g CO₂ na osobokilometr: auto s 1,3 osobami ~ 130 g (průměr ČR), MHD Brno ~ 35 g (šaliny a trolejbusy na elektřinu) */
const CAR_G = 130;
const MODE_G: Record<Mode, number> = { tram: 25, trolleybus: 25, bus: 70 };

export interface Stats {
  trips: number;
  km: number;
  rideMin: number;
  waitMin: number;
  co2SavedKg: number;
  topLines: { line: string; mode: Mode; n: number }[];
  byMode: Record<Mode, number>;
  days: number;
  longest: TripLog | null;
  avgLate: number;
  onTimeShare: number;
  topRoute: { from: string; to: string; n: number } | null;
  /** jízdy podle hodiny dne */
  byHour: number[];
}

export function computeStats(logs: TripLog[]): Stats {
  const lines = new Map<string, { mode: Mode; n: number }>();
  const routes = new Map<string, number>();
  const byMode: Record<Mode, number> = { tram: 0, trolleybus: 0, bus: 0 };
  const byHour = Array(24).fill(0) as number[];
  const days = new Set<string>();
  let km = 0, rideMin = 0, waitMin = 0, co2 = 0, late = 0, onTime = 0;
  let longest: TripLog | null = null;
  for (const l of logs) {
    km += l.km;
    rideMin += l.rideMin;
    waitMin += l.waitMin;
    late += l.lateMin;
    if (l.lateMin <= 1) onTime++;
    const kmPerLeg = l.lines.length ? l.km / l.lines.length : 0;
    l.lines.forEach((ln, i) => {
      const mode = l.modes[i] ?? "bus";
      const x = lines.get(ln) ?? { mode, n: 0 };
      x.n++;
      lines.set(ln, x);
      byMode[mode]++;
      co2 += (kmPerLeg * (CAR_G - MODE_G[mode])) / 1000;
    });
    const rk = `${l.from}→${l.to}`;
    routes.set(rk, (routes.get(rk) ?? 0) + 1);
    const d = new Date(l.dep);
    days.add(d.toDateString());
    byHour[d.getHours()]++;
    if (!longest || l.km > longest.km) longest = l;
  }
  const top = [...routes.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    trips: logs.length,
    km: Math.round(km * 10) / 10,
    rideMin,
    waitMin,
    co2SavedKg: Math.round(co2 * 10) / 10,
    topLines: [...lines.entries()].map(([line, v]) => ({ line, mode: v.mode, n: v.n })).sort((a, b) => b.n - a.n).slice(0, 5),
    byMode,
    days: days.size,
    longest,
    avgLate: logs.length ? Math.round((late / logs.length) * 10) / 10 : 0,
    onTimeShare: logs.length ? onTime / logs.length : 0,
    topRoute: top ? { from: top[0].split("→")[0], to: top[0].split("→")[1], n: top[1] } : null,
    byHour,
  };
}
