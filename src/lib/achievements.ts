/** Odznaky a „Projeté Brno“ z historie cest (jen v tomto zařízení). */
import { pragueParts } from "./time";
import type { TripLog } from "./trip";
import type { Mode } from "./types";

export interface Badge {
  id: string;
  emoji: string;
  title: string;
  desc: string;
  /** 0–1 */
  progress: number;
  /** text postupu, např. „7 / 12“ */
  progressText: string;
  done: boolean;
}

const dayKey = (ms: number) => {
  const p = pragueParts(ms);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
};

function longestDayStreak(logs: TripLog[]): number {
  const days = [...new Set(logs.map((l) => dayKey(l.dep)))].sort();
  let best = 0, cur = 0, prev: number | null = null;
  for (const d of days) {
    const t = Date.parse(`${d}T12:00:00Z`);
    cur = prev !== null && Math.round((t - prev) / 86_400_000) === 1 ? cur + 1 : 1;
    best = Math.max(best, cur);
    prev = t;
  }
  return best;
}

function onTimeStreak(logs: TripLog[]): number {
  let best = 0, cur = 0;
  for (const l of [...logs].sort((a, b) => a.dep - b.dep)) {
    cur = l.lateMin <= 1 ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return best;
}

/**
 * @param lineModes linka → druh dopravy (ze seznamu zastávek), pro „všechny šaliny“
 */
export function computeBadges(logs: TripLog[], lineModes: Record<string, Mode>): Badge[] {
  const km = logs.reduce((s, l) => s + l.km, 0);
  const lines = new Set(logs.flatMap((l) => l.lines));
  const linesByMode = (m: Mode) => [...lines].filter((l) => !/^N/i.test(l) && (lineModes[l] ?? null) === m);
  const allTrams = Object.entries(lineModes)
    .filter(([l, m]) => m === "tram" && /^\d+$/.test(l) && Number(l) <= 20)
    .map(([l]) => l);
  const tramsDone = allTrams.filter((l) => lines.has(l)).length;
  const stops = new Set(logs.flatMap((l) => l.stops ?? [l.from]));
  const night = logs.filter((l) => l.lines.some((x) => /^N/i.test(x))).length;
  const early = logs.some((l) => {
    const p = pragueParts(l.dep);
    return p.hour * 60 + p.minute < 5 * 60 + 30 && p.hour >= 3;
  });
  const maxTransfers = Math.max(0, ...logs.map((l) => l.transfers));
  const streak = longestDayStreak(logs);
  const onTime = onTimeStreak(logs);

  const b = (id: string, emoji: string, title: string, desc: string, have: number, need: number, unit = ""): Badge => ({
    id,
    emoji,
    title,
    desc,
    progress: Math.min(1, have / need),
    progressText: `${Math.min(have, need).toLocaleString("cs-CZ", { maximumFractionDigits: 0 })} / ${need.toLocaleString("cs-CZ")}${unit}`,
    done: have >= need,
  });

  return [
    b("first", "🎟️", "První jízda", "Dokonči cestu s „Jedu tímto“", logs.length, 1),
    b("ten", "🚋", "Pravidelný cestující", "10 cest", logs.length, 10),
    b("hundred", "💯", "Stovka", "100 cest", logs.length, 100),
    b("km100", "🛤️", "Sto kilometrů", "Najezdi 100 km", Math.floor(km), 100, " km"),
    b("km1000", "🌍", "Tisícovka", "Najezdi 1 000 km", Math.floor(km), 1000, " km"),
    b("alltrams", "🔴", "Všechny šaliny", "Sveď se všemi linkami šaliny", tramsDone, Math.max(1, allTrams.length)),
    b("trolley", "🟢", "Trolejbusák", "5 různých trolejbusových linek", linesByMode("trolleybus").length, 5),
    b("bus", "🔵", "Autobusák", "10 různých autobusových linek", linesByMode("bus").length, 10),
    b("lines25", "🧭", "Celé Brno", "25 různých linek", lines.size, 25),
    b("stops", "📍", "Objevitel", "Projeď 100 různých zastávek", stops.size, 100),
    b("night", "🦉", "Noční sova", "Jeď nočním rozjezdem", night, 1),
    b("early", "🐦", "Ranní ptáče", "Vyraž před půl šestou ráno", early ? 1 : 0, 1),
    b("transfers", "🔀", "Přestupní mistr", "Cesta se 2 přestupy", maxTransfers, 2),
    b("streak", "🔥", "Týden v kuse", "7 dní po sobě aspoň jedna cesta", streak, 7, " dní"),
    b("ontime", "⏱️", "Dochvilný", "10 cest v řadě včas", onTime, 10),
  ];
}

/** Unikátní projeté úseky mezi zastávkami jako GeoJSON (barva podle druhu dopravy). */
export function riddenGeo(logs: TripLog[]): { geo: GeoJSON.FeatureCollection; segments: number; points: [number, number][] } {
  const seen = new Map<string, { a: [number, number]; b: [number, number]; mode: Mode; n: number }>();
  for (const l of logs) {
    (l.segs ?? []).forEach((pts, i) => {
      const mode = l.modes[i] ?? "bus";
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1], c = pts[k];
        const key = a[0] < c[0] || (a[0] === c[0] && a[1] < c[1]) ? `${a}|${c}` : `${c}|${a}`;
        const x = seen.get(key);
        if (x) x.n++;
        else seen.set(key, { a, b: c, mode, n: 1 });
      }
    });
  }
  const features: GeoJSON.Feature[] = [...seen.values()].map((s) => ({
    type: "Feature",
    properties: { mode: s.mode, n: s.n },
    geometry: { type: "LineString", coordinates: [[s.a[1], s.a[0]], [s.b[1], s.b[0]]] },
  }));
  const points = [...seen.values()].flatMap((s) => [s.a, s.b]);
  return { geo: { type: "FeatureCollection", features }, segments: seen.size, points };
}
