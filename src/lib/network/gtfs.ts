/**
 * Zpracování GTFS feedu IDS JMK (Kordis) do kompaktní sítě brněnské MHD.
 * Používá se v build skriptu (scripts/build-gtfs.ts) i za běhu serveru.
 */
import { Unzip, UnzipInflate, unzipSync } from "fflate";
import { inBrno } from "../geo";
import { cleanStopName, slugify } from "../slug";
import { dayTypeFor, isCzechHoliday, pragueParts, type DayType } from "../time";
import type { Mode, Platform, Stop } from "../types";
import { annotateStops } from "./fallback";
import { isNightLine, modeFromRouteType, type NetworkData, type Pattern } from "./model";

/** Parser jednoho řádku CSV (RFC 4180, uvozovky). */
export function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

type Row = Record<string, string>;

function parseCsv(text: string): Row[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const header = parseCsvLine(lines[0] ?? "").map((h) => h.trim());
  const rows: Row[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cells = parseCsvLine(line);
    const row: Row = {};
    header.forEach((h, j) => (row[h] = cells[j] ?? ""));
    rows.push(row);
  }
  return rows;
}

/** Streamované čtení velkého souboru ze ZIPu po řádcích (stop_times.txt má stovky MB). */
function streamCsv(zip: Uint8Array, fileName: string, onRow: (cells: string[], header: Map<string, number>) => void): boolean {
  let found = false;
  const decoder = new TextDecoder("utf-8");
  let rest = "";
  let header: Map<string, number> | null = null;
  const handleLine = (line: string) => {
    if (!line) return;
    if (!header) {
      header = new Map(parseCsvLine(line.replace(/^﻿/, "")).map((h, i) => [h.trim(), i]));
      return;
    }
    onRow(parseCsvLine(line), header);
  };
  const unzip = new Unzip((file) => {
    if (file.name.split("/").pop() !== fileName) return;
    found = true;
    file.ondata = (err, chunk, final) => {
      if (err) throw err;
      const text = rest + decoder.decode(chunk, { stream: !final });
      const lines = text.split(/\r?\n/);
      rest = final ? "" : (lines.pop() ?? "");
      for (const line of lines) handleLine(line);
      if (final && rest) handleLine(rest);
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  const CHUNK = 1 << 20;
  for (let i = 0; i < zip.length; i += CHUNK) unzip.push(zip.subarray(i, Math.min(zip.length, i + CHUNK)), i + CHUNK >= zip.length);
  return found;
}

function gtfsTimeToMin(t: string): number | null {
  const m = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(t);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]) + Number(m[3] ?? 0) / 60;
}

const BRNO_LINE = /^(\d{1,2}|N\d{2}|x\d{1,2}|E\d{1,2}|P\d{1,2})$/i;

function ymd(d: Date): string {
  const p = pragueParts(d.getTime());
  return `${p.year}${String(p.month).padStart(2, "0")}${String(p.day).padStart(2, "0")}`;
}

/** Reprezentativní dny pro typ provozu: nejbližší pracovní den (Út–Čt), sobota a neděle. */
export function representativeDates(from: Date, validFrom?: string, validTo?: string): Record<DayType, string> {
  const out: Partial<Record<DayType, string>> = {};
  for (let i = 0; i < 21 && Object.keys(out).length < 3; i++) {
    const d = new Date(from.getTime() + i * 86400_000);
    const key = ymd(d);
    if (validFrom && key < validFrom) continue;
    if (validTo && key > validTo) break;
    const p = pragueParts(d.getTime());
    if (isCzechHoliday(p.year, p.month, p.day)) continue;
    const t = dayTypeFor(d.getTime());
    if (t === "wd" && (p.weekday < 2 || p.weekday > 4)) continue;
    if (!out[t]) out[t] = key;
  }
  // feed bez platnosti v okně – použij první nalezené dny bez omezení
  if (Object.keys(out).length < 3 && (validFrom || validTo)) return representativeDates(validFrom ? parseYmd(validFrom) : from);
  return { wd: out.wd ?? ymd(from), sat: out.sat ?? ymd(from), sun: out.sun ?? ymd(from) };
}

function parseYmd(s: string): Date {
  return new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)), 12));
}

const WEEKDAY_COLS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export interface GtfsBuildOptions {
  origin: string;
  today?: Date;
}

export function buildNetworkFromGtfs(zip: Uint8Array, opts: GtfsBuildOptions): NetworkData {
  const small = unzipSync(zip, {
    filter: (f) => ["stops.txt", "routes.txt", "trips.txt", "calendar.txt", "calendar_dates.txt", "transfers.txt"].includes(f.name.split("/").pop() ?? ""),
  });
  const read = (name: string): Row[] => {
    const entry = Object.entries(small).find(([k]) => k.split("/").pop() === name);
    return entry ? parseCsv(new TextDecoder("utf-8").decode(entry[1])) : [];
  };

  // linky
  const routes = new Map<string, { line: string; mode: Mode }>();
  for (const r of read("routes.txt")) {
    const line = (r.route_short_name || "").trim();
    if (!BRNO_LINE.test(line)) continue;
    const mode = modeFromRouteType(Number(r.route_type), line);
    if (!mode) continue;
    routes.set(r.route_id, { line: line.toUpperCase(), mode });
  }
  if (routes.size === 0) throw new Error("GTFS neobsahuje žádné linky brněnské MHD");

  // kalendář
  const calendar = read("calendar.txt");
  const calendarDates = read("calendar_dates.txt");
  let validFrom: string | undefined;
  let validTo: string | undefined;
  for (const c of calendar) {
    if (!validFrom || c.start_date < validFrom) validFrom = c.start_date;
    if (!validTo || c.end_date > validTo) validTo = c.end_date;
  }
  const dates = representativeDates(opts.today ?? new Date(), validFrom, validTo);
  // přesný kalendář na DATED_DAYS dní od dneška (pražské datum)
  const DATED_DAYS = 30;
  const todayP = pragueParts((opts.today ?? new Date()).getTime());
  const datedStartUtc = Date.UTC(todayP.year, todayP.month - 1, todayP.day, 12);
  const datedKeys: string[] = [];
  for (let i = 0; i < DATED_DAYS; i++) {
    const d = new Date(datedStartUtc + i * 86400_000);
    datedKeys.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`);
  }
  const exceptions = new Map<string, Map<string, string>>();
  for (const cd of calendarDates) {
    const m = exceptions.get(cd.service_id) ?? new Map<string, string>();
    m.set(cd.date, cd.exception_type);
    exceptions.set(cd.service_id, m);
  }
  const calById = new Map(calendar.map((c) => [c.service_id, c]));
  const serviceActive = (serviceId: string, date: string): boolean => {
    const ex = exceptions.get(serviceId)?.get(date);
    if (ex === "1") return true;
    if (ex === "2") return false;
    const c = calById.get(serviceId);
    if (!c) return false;
    if (date < c.start_date || date > c.end_date) return false;
    const wd = parseYmd(date).getUTCDay();
    return c[WEEKDAY_COLS[wd]] === "1";
  };

  // spoje
  interface TripInfo {
    route: string;
    days: DayType[];
    mask: number;
    headsign: string;
    stops: { seq: number; stop: string; dep: number }[];
  }
  const trips = new Map<string, TripInfo>();
  for (const t of read("trips.txt")) {
    if (!routes.has(t.route_id)) continue;
    const days = (Object.keys(dates) as DayType[]).filter((d) => serviceActive(t.service_id, dates[d]));
    let mask = 0;
    datedKeys.forEach((k, i) => {
      if (serviceActive(t.service_id, k)) mask |= 1 << i;
    });
    if (days.length === 0 && mask === 0) continue;
    trips.set(t.trip_id, { route: t.route_id, days, mask, headsign: t.trip_headsign || "", stops: [] });
  }

  // zastávky
  const stopRows = read("stops.txt");
  const stopById = new Map<string, { name: string; lat: number; lon: number; parent: string; code: string }>();
  for (const s of stopRows) {
    const lat = Number(s.stop_lat);
    const lon = Number(s.stop_lon);
    stopById.set(s.stop_id, { name: cleanStopName(s.stop_name), lat, lon, parent: s.parent_station || "", code: (s.platform_code || "").trim() });
  }

  const found = streamCsv(zip, "stop_times.txt", (cells, h) => {
    const trip = trips.get(cells[h.get("trip_id") ?? -1]);
    if (!trip) return;
    const dep = gtfsTimeToMin(cells[h.get("departure_time") ?? -1] || cells[h.get("arrival_time") ?? -1] || "");
    if (dep === null) return;
    trip.stops.push({ seq: Number(cells[h.get("stop_sequence") ?? -1]), stop: cells[h.get("stop_id") ?? -1], dep });
  });
  if (!found) throw new Error("GTFS neobsahuje stop_times.txt");

  // stanice = zastávky sloučené podle názvu
  const stations = new Map<string, { name: string; lat: number; lon: number; n: number; index: number; u: Set<number> }>();
  const stationOf = (stopId: string): string | null => {
    const s = stopById.get(stopId);
    if (!s || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) return null;
    const parent = s.parent ? stopById.get(s.parent) : undefined;
    const name = parent?.name || s.name;
    const key = slugify(name);
    // číslo zastávky KORDIS (U1256Z1 → 1256) – podle něj se párují živé polohy vozů
    const u = Number(/^U(\d+)/.exec(stopId)?.[1]);
    const st = stations.get(key);
    if (st) {
      st.lat += s.lat;
      st.lon += s.lon;
      st.n += 1;
      if (u) st.u.add(u);
    } else stations.set(key, { name, lat: s.lat, lon: s.lon, n: 1, index: -1, u: new Set(u ? [u] : []) });
    return key;
  };

  const patternMap = new Map<string, { route: string; headsign: string; stations: string[]; stopIds: string[]; offsets: number[]; times: Record<DayType, number[]>; dated: Map<number, number[]> }>();
  const counted = new Set<string>();
  for (const trip of trips.values()) {
    if (trip.stops.length < 2) continue;
    trip.stops.sort((a, b) => a.seq - b.seq);
    const seq: string[] = [];
    const ids: string[] = [];
    const offs: number[] = [];
    const start = trip.stops[0].dep;
    for (const st of trip.stops) {
      const stationKey = stops2station(st.stop);
      if (!stationKey) continue;
      if (seq[seq.length - 1] === stationKey) continue;
      seq.push(stationKey);
      ids.push(st.stop);
      offs.push(Math.round(st.dep - start));
    }
    if (seq.length < 2) continue;
    const key = `${trip.route}|${ids.join(">")}|${offs.join(",")}`;
    let pat = patternMap.get(key);
    if (!pat) {
      pat = { route: trip.route, headsign: trip.headsign, stations: seq, stopIds: ids, offsets: offs, times: { wd: [], sat: [], sun: [] }, dated: new Map<number, number[]>() };
      patternMap.set(key, pat);
    }
    for (const d of trip.days) pat.times[d].push(Math.round(start));
    if (trip.mask) {
      const list = pat.dated.get(trip.mask) ?? [];
      list.push(Math.round(start));
      pat.dated.set(trip.mask, list);
    }
  }

  function stops2station(stopId: string): string | null {
    // souřadnice stanice počítáme jen jednou za stanoviště
    if (!counted.has(stopId)) {
      counted.add(stopId);
      return stationOf(stopId);
    }
    const s = stopById.get(stopId);
    if (!s) return null;
    const parent = s.parent ? stopById.get(s.parent) : undefined;
    return slugify(parent?.name || s.name);
  }

  // jen stanice v Brně a okolí
  const stops: Stop[] = [];
  for (const [key, st] of stations) {
    const lat = st.lat / st.n;
    const lon = st.lon / st.n;
    if (!inBrno({ lat, lon })) continue;
    st.index = stops.length;
    stops.push({ id: key, name: st.name, lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), modes: [], lines: [], ...(st.u.size ? { u: [...st.u].sort((a, b) => a - b) } : {}) });
  }

  const patterns: Pattern[] = [];
  const platforms: Platform[] = [];
  const platformIndex = new Map<string, number>();
  const platformOf = (stopId: string): number => {
    const known = platformIndex.get(stopId);
    if (known !== undefined) return known;
    const s = stopById.get(stopId);
    if (!s || !Number.isFinite(s.lat)) return -1;
    // Kordis kóduje stanoviště v ID (např. U123Z2) – použij platform_code, jinak číslo za „Z“
    const code = s.code || /Z(\d+)[A-Z]?$/i.exec(stopId)?.[1] || null;
    const i = platforms.length;
    platforms.push({ code, approximate: false, lat: Number(s.lat.toFixed(6)), lon: Number(s.lon.toFixed(6)) });
    platformIndex.set(stopId, i);
    return i;
  };
  let n = 0;
  for (const pat of patternMap.values()) {
    const route = routes.get(pat.route);
    if (!route) continue;
    const idxs: number[] = [];
    const offs: number[] = [];
    const plats: number[] = [];
    pat.stations.forEach((key, i) => {
      const st = stations.get(key);
      if (st && st.index >= 0) {
        idxs.push(st.index);
        offs.push(pat.offsets[i]);
        plats.push(platformOf(pat.stopIds[i]));
      }
    });
    if (idxs.length < 2) continue;
    const base = offs[0];
    const uniqSorted = (a: number[]) => [...new Set(a.map((t) => t + base))].sort((x, y) => x - y);
    patterns.push({
      id: `${route.line}-${n++}`,
      line: route.line,
      mode: route.mode,
      night: isNightLine(route.line),
      headsign: pat.headsign ? cleanStopName(pat.headsign) : stops[idxs[idxs.length - 1]].name,
      stops: idxs,
      offsets: offs.map((o) => o - base),
      platforms: plats,
      times: { wd: uniqSorted(pat.times.wd), sat: uniqSorted(pat.times.sat), sun: uniqSorted(pat.times.sun) },
      dated: [...pat.dated.entries()].map(([m, t]) => [m >>> 0, uniqSorted(t)] as [number, number[]]),
    });
  }

  // oficiální minimální časy přestupu mezi nástupišti (bez vazeb na konkrétní spoje)
  const transfers: number[] = [];
  for (const t of read("transfers.txt")) {
    if (t.from_trip_id || t.to_trip_id || t.from_route_id || t.to_route_id) continue;
    if (t.transfer_type !== "2") continue;
    const a = platformIndex.get(t.from_stop_id);
    const b = platformIndex.get(t.to_stop_id);
    if (a === undefined || b === undefined || a === b) continue;
    const sec = Number(t.min_transfer_time);
    if (!Number.isFinite(sec) || sec < 0 || sec > 1800) continue;
    transfers.push(a, b, Math.round((sec / 60) * 10) / 10);
  }

  // odstraníme zastávky bez obsluhy
  const used = new Set(patterns.flatMap((p) => p.stops));
  const remap = new Map<number, number>();
  const finalStops: Stop[] = [];
  stops.forEach((s, i) => {
    if (!used.has(i)) return;
    remap.set(i, finalStops.length);
    finalStops.push(s);
  });
  for (const p of patterns) p.stops = p.stops.map((i) => remap.get(i)!);
  annotateStops(finalStops, patterns);

  const ds = new Date(datedStartUtc);
  const datedStart = `${ds.getUTCFullYear()}-${String(ds.getUTCMonth() + 1).padStart(2, "0")}-${String(ds.getUTCDate()).padStart(2, "0")}`;
  return { source: "gtfs", generatedAt: new Date().toISOString(), origin: opts.origin, stops: finalStops, platforms, patterns, transfers, datedStart, datedDays: DATED_DAYS };
}
