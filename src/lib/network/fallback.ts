import { FALLBACK_LINES, FALLBACK_STOPS, PROFILE_SPEED, SCHEDULE_PROFILES } from "../data/fallback-network";
import { haversine } from "../geo";
import { slugify } from "../slug";
import type { Mode, Platform, Stop } from "../types";
import type { DayType } from "../time";
import { isNightLine, type NetworkData, type Pattern } from "./model";

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function departures(bands: [number, number, number][], phase: number): number[] {
  const out: number[] = [];
  for (const [from, to, every] of bands) {
    const shift = phase % every;
    for (let t = from + shift; t < to; t += every) out.push(t);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Sestaví síť ze záložního modelu (obousměrné vzory, intervalové jízdní řády). */
export function buildFallbackNetwork(): NetworkData {
  const stops: Stop[] = FALLBACK_STOPS.map((s) => ({
    id: slugify(s.name),
    name: s.name,
    lat: s.lat,
    lon: s.lon,
    modes: [],
    lines: [],
  }));
  const indexByName = new Map(FALLBACK_STOPS.map((s, i) => [s.name, i]));
  const patterns: Pattern[] = [];
  const platforms: Platform[] = [];
  const platformKey = new Map<string, number>();

  for (const def of FALLBACK_LINES) {
    const idx = def.stops.map((name) => {
      const i = indexByName.get(name);
      if (i === undefined) throw new Error(`Záložní síť: neznámá zastávka „${name}“ na lince ${def.line}`);
      return i;
    });
    const speed = PROFILE_SPEED[def.profile];
    const bands = SCHEDULE_PROFILES[def.profile];
    const phase = hash(def.line) % 7;

    for (const dir of [0, 1] as const) {
      const seq = dir === 0 ? idx : [...idx].reverse();
      const offsets: number[] = [0];
      for (let i = 1; i < seq.length; i++) {
        const d = haversine(stops[seq[i - 1]], stops[seq[i]]) * 1.2;
        const travel = Math.max(1, Math.round((d / 1000 / speed) * 60 + 0.4));
        offsets.push(offsets[i - 1] + travel);
      }
      const times: Record<DayType, number[]> = {
        wd: departures(bands.wd, phase + dir * 3),
        sat: departures(bands.sat, phase + dir * 3),
        sun: departures(bands.sun, phase + dir * 3),
      };
      const platformIdx = seq.map((s, i) => {
        const pl = approxPlatform(stops, seq, i);
        const key = `${pl.lat.toFixed(5)},${pl.lon.toFixed(5)}`;
        let k = platformKey.get(key);
        if (k === undefined) {
          k = platforms.length;
          platforms.push(pl);
          platformKey.set(key, k);
        }
        return k;
      });
      patterns.push({
        id: `${def.line}-${dir}`,
        line: def.line,
        mode: def.mode,
        night: isNightLine(def.line),
        headsign: stops[seq[seq.length - 1]].name,
        stops: seq,
        offsets,
        platforms: platformIdx,
        times,
      });
    }
  }

  annotateStops(stops, patterns);
  return {
    source: "fallback",
    generatedAt: new Date().toISOString(),
    origin: "Záložní model sítě BrnoGo",
    stops,
    platforms,
    patterns,
  };
}

/**
 * Přibližná poloha nástupiště: 12 m vpravo od osy jízdy (v ČR se jezdí vpravo),
 * takže protisměrná nástupiště leží na opačných stranách ulice.
 */
function approxPlatform(stops: Stop[], seq: number[], i: number): Platform {
  const here = stops[seq[i]];
  const prev = stops[seq[Math.max(0, i - 1)]];
  const next = stops[seq[Math.min(seq.length - 1, i + 1)]];
  const mPerLat = 111_320;
  const mPerLon = 111_320 * Math.cos((here.lat * Math.PI) / 180);
  const dx = (next.lon - prev.lon) * mPerLon;
  const dy = (next.lat - prev.lat) * mPerLat;
  const len = Math.hypot(dx, dy) || 1;
  const rx = dy / len;
  const ry = -dx / len;
  return { code: null, approximate: true, lat: here.lat + (ry * 12) / mPerLat, lon: here.lon + (rx * 12) / mPerLon };
}

const LINE_COLLATOR = new Intl.Collator("cs", { numeric: true });

/** Doplní zastávkám seznam linek a typů dopravy podle vzorů. */
export function annotateStops(stops: Stop[], patterns: Pattern[]): void {
  const modeSets = stops.map(() => new Set<Mode>());
  const lineSets = stops.map(() => new Set<string>());
  for (const p of patterns) {
    for (const s of p.stops) {
      // noční autobusy neovlivňují prioritu zastávky (jezdí jen v noci)
      if (!p.night) modeSets[s].add(p.mode);
      lineSets[s].add(p.line);
    }
  }
  stops.forEach((s, i) => {
    const modes = [...modeSets[i]];
    s.modes = modes.length > 0 ? modes : ["bus"];
    s.lines = [...lineSets[i]].sort(LINE_COLLATOR.compare);
  });
}
