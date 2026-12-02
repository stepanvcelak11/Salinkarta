/**
 * Laboratoř pohybu vozů: přehrává nahrávku živého streamu poloh, učí se tempo úseků
 * a měří, jak přesně mapa ukazuje vozy mezi hlášeními.
 *
 *   nahrávka:  řádky JSON [přijato ms, ID, linka, VType, lat, lon, LastStopID, FinalStopID, zpoždění, směr, TimeUpdated]
 *   spuštění:  npx tsx scripts/motion-lab.ts <nahrávka.jsonl> [--learn public/map/pohyb.json] [--train 0.6]
 *   (trasy bere z běžícího serveru: MOTION_API=http://localhost:3125)
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { StreamVehicle } from "../src/lib/liveVehicles";
import { BINS, flushTracks, MotionModel, project, segKeyOf, setTrackSource, trackFor, type MotionOptions, type Profiles } from "../src/lib/map/liveMotion";

const API = process.env.MOTION_API ?? "http://localhost:3125";
const file = process.argv[2];
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const trainShare = Number(arg("--train") ?? 0.6);
const learnOut = arg("--learn");

type Row = [number, number, string, number, number, number, number | null, number | null, number, number, number];
const rows = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Row).sort((a, b) => a[0] - b[0]);
const MODES = ["tram", "trolleybus", "bus"] as const;
const toV = (r: Row): StreamVehicle => {
  const n = Number(r[2]);
  let mode: StreamVehicle["mode"] = MODES[r[3]] ?? "bus";
  if (mode === "bus" && n >= 24 && n <= 39) mode = "trolleybus";
  return { id: r[1], line: r[2], mode, lat: r[4], lon: r[5], lastU: r[6], finalU: r[7], delayMin: r[8], bearing: r[9], lowFloor: true, inactive: false, updated: r[10] };
};
const keyOf = (v: StreamVehicle) => (v.lastU !== null && v.finalU !== null ? `${v.line}:${v.lastU}:${v.finalU}` : null);
const t0 = rows[0][0], t1 = rows[rows.length - 1][0];
const split = t0 + (t1 - t0) * trainShare;
console.log(`nahrávka: ${rows.length} hlášení, ${Math.round((t1 - t0) / 60000)} min, ${new Set(rows.map((r) => r[1])).size} vozů; učení do ${Math.round((split - t0) / 60000)}. min`);

setTrackSource(async (keys) => {
  const r = await fetch(`${API}/api/tracks?k=${encodeURIComponent(keys.join(","))}`);
  return ((await r.json()) as { tracks: Record<string, never> }).tracks;
});

// ---- 1) trasy pro všechny klíče ----------------------------------------------------------
async function loadTracks() {
  const keys = new Set<string>();
  for (const r of rows) {
    const k = keyOf(toV(r));
    if (k) keys.add(k);
  }
  const m = new MotionModel();
  // update() si trasy vyžádá; flushTracks je stáhne
  const fake = [...keys].map((k, i) => {
    const [line, a, b] = k.split(":");
    return { id: -1 - i, line, mode: "bus", lat: 0, lon: 0, lastU: Number(a), finalU: Number(b), delayMin: 0, bearing: 0, lowFloor: true, inactive: false, updated: 0 } as StreamVehicle;
  });
  m.update(fake);
  await flushTracks();
  const ok = [...keys].filter((k) => trackFor(k)).length;
  console.log(`trasy: ${ok}/${keys.size}`);
}

// ---- 2) učení tempa úseků -----------------------------------------------------------------
function learn(until: number): Profiles {
  /** pro každý vůz posloupnost odlišných poloh */
  const byVeh = new Map<number, { t: number; v: StreamVehicle; lastSeen: number }[]>();
  for (const r of rows) {
    if (r[0] > until) break;
    const v = toV(r);
    const list = byVeh.get(v.id) ?? [];
    const last = list[list.length - 1];
    if (last && last.v.lat === v.lat && last.v.lon === v.lon && keyOf(last.v) === keyOf(v)) last.lastSeen = r[0];
    else list.push({ t: r[0], v, lastSeen: r[0] });
    byVeh.set(v.id, list);
  }
  // sekundy v dílcích: segKey → dílek → hodnoty (jedna za průjezd)
  const acc = new Map<string, number[][]>();
  for (const list of byVeh.values()) {
    // stejná poloha hlášená ≥ 30 s = vůz opravdu stál (do posledního hlášení − 10 s)
    const obs: { t: number; v: StreamVehicle }[] = [];
    for (const o of list) {
      obs.push(o);
      if (o.lastSeen - o.t >= 30_000) obs.push({ t: o.lastSeen - 10_000, v: o.v });
    }
    let i = 0;
    while (i < obs.length) {
      const key = keyOf(obs[i].v);
      let j = i;
      while (j + 1 < obs.length && keyOf(obs[j + 1].v) === key) j++;
      const tr = key ? trackFor(key) : null;
      if (tr && j > i) {
        const pts = obs.slice(i, j + 1).map((o) => ({ t: o.t, ...project(tr, o.v.lat, o.v.lon) })).filter((p) => p.off < 40);
        // čas strávený v dílcích (lineárně mezi polohami; stání patří tam, kde vůz stál)
        const perBin = new Map<string, { sec: number; from: number; to: number }>();
        for (let q = 1; q < pts.length; q++) {
          const a = pts[q - 1], b = pts[q];
          const dt = (b.t - a.t) / 1000;
          if (dt <= 0 || dt > 90 || b.s < a.s - 5) continue;
          const ds = Math.max(0, b.s - a.s);
          const add = (s0: number, s1: number, sec: number) => {
            for (let k = 0; k < tr.stops.length - 1; k++) {
              const A = tr.stops[k], B = tr.stops[k + 1];
              const len = B.d - A.d;
              if (len < 20) continue;
              for (let bin = 0; bin < BINS; bin++) {
                const lo = A.d + (bin * len) / BINS, hi = A.d + ((bin + 1) * len) / BINS;
                const ov = ds < 3 ? (s0 >= lo && s0 < hi ? 1 : 0) : Math.max(0, Math.min(hi, s1) - Math.max(lo, s0)) / (s1 - s0);
                if (ov <= 0) continue;
                const key2 = `${segKeyOf(A.id, B.id)}#${bin}`;
                const e = perBin.get(key2) ?? { sec: 0, from: Infinity, to: -Infinity };
                e.sec += sec * ov;
                e.from = Math.min(e.from, Math.max(lo, s0));
                e.to = Math.max(e.to, Math.min(hi, ds < 3 ? s0 : s1));
                (e as { lo?: number }).lo = lo;
                (e as { hi?: number }).hi = hi;
                perBin.set(key2, e);
              }
            }
          };
          add(a.s, b.s, dt);
        }
        // jen celé průjezdy dílkem (vjel i vyjel)
        for (const [k2, e] of perBin) {
          const { lo, hi } = e as unknown as { lo: number; hi: number };
          if (e.from > lo + 2 || e.to < hi - 2) continue;
          const [sk, bin] = k2.split("#");
          const arr = acc.get(sk) ?? Array.from({ length: BINS }, () => [] as number[]);
          arr[Number(bin)].push(e.sec);
          acc.set(sk, arr);
        }
      }
      i = j + 1;
    }
  }
  const med = (a: number[]) => {
    const s = [...a].sort((x, y) => x - y);
    return s[s.length >> 1];
  };
  const out: Profiles = {};
  let full = 0;
  for (const [sk, bins] of acc) {
    const have = bins.filter((b) => b.length >= 3).length;
    if (have < BINS / 2) continue;
    // chybějící dílky doplní medián ostatních
    const known = bins.filter((b) => b.length >= 3).map(med);
    const fill = med(known);
    out[sk] = bins.map((b) => Math.round((b.length >= 3 ? med(b) : fill) * 10) / 10);
    full++;
  }
  console.log(`naučené úseky: ${full}`);
  return out;
}

// ---- 3) přehrávání a měření -----------------------------------------------------------------
function replay(name: string, opts: Partial<MotionOptions>, profiles: Profiles | null, from: number) {
  const model = new MotionModel(opts);
  model.setProfiles(profiles);
  const cur = new Map<number, StreamVehicle>();
  const shown = new Map<number, { lat: number; lon: number }>();
  const errs: number[] = [], naive: number[] = [], signed: number[] = [];
  const dm = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => Math.hypot((a.lon - b.lon) * 72800, (a.lat - b.lat) * 111320);
  let simNow = rows[0][0];
  let lastBatch = simNow;
  const stepTo = (t: number) => {
    while (simNow + 500 <= t) {
      simNow += 500;
      for (const p of model.step(0.5, simNow)) shown.set(p.id, p);
    }
  };
  // dávky (stream posílá všechny vozy najednou): po konci dávky model dostane nová data
  let pendingUpdate = false;
  for (const r of rows) {
    if (pendingUpdate && r[0] - lastBatch > 400) {
      stepTo(lastBatch + 400);
      model.update(cur.values(), lastBatch + 400);
      pendingUpdate = false;
    }
    stepTo(r[0]);
    const v = toV(r);
    const old = cur.get(v.id);
    if (r[0] >= from && old && (old.lat !== v.lat || old.lon !== v.lon)) {
      const s = shown.get(v.id);
      if (s) {
        errs.push(dm(s, v));
        naive.push(dm(old, v));
        const k = keyOf(v);
        const tr = k ? trackFor(k) : null;
        if (tr && keyOf(old) === k) {
          const a = project(tr, s.lat, s.lon), b = project(tr, v.lat, v.lon);
          if (a.off < 40 && b.off < 40) signed.push(a.s - b.s);
        }
      }
    }
    cur.set(v.id, v);
    lastBatch = r[0];
    pendingUpdate = true;
  }
  const st = (a: number[]) => {
    const s = [...a].sort((x, y) => x - y);
    const q = (p: number) => Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]);
    const mean = Math.round(s.reduce((x, y) => x + y, 0) / s.length);
    return `n=${s.length}  průměr ${mean} m  medián ${q(0.5)} m  75 % ${q(0.75)} m  90 % ${q(0.9)} m`;
  };
  const sg = [...signed].sort((x, y) => x - y);
  const ahead = signed.filter((x) => x > 20).length / signed.length, behind = signed.filter((x) => x < -20).length / signed.length;
  console.log(`${name.padEnd(34)} ${st(errs)}  | po trase: medián ${Math.round(sg[sg.length >> 1])} m, napřed ${Math.round(ahead * 100)} %, pozadu ${Math.round(behind * 100)} %`);
  return { errs, naive, st };
}

(async () => {
  await loadTracks();
  const profiles = learn(split);
  if (learnOut) {
    // pro aplikaci se učí ze všech dat
    const all = learn(t1);
    writeFileSync(learnOut, JSON.stringify({ bins: BINS, generatedAt: new Date().toISOString(), minutes: Math.round((t1 - t0) / 60000), segments: all }));
    console.log(`zapsáno ${learnOut}: ${Object.keys(all).length} úseků`);
  }
  console.log(`\nměření na posledních ${Math.round((t1 - split) / 60000)} min (data, ze kterých se neučilo):`);
  const base = replay("jízdní řád (dosavadní)", { useProfiles: false, segmentLearning: false, useSchedule: false, latency: 0 }, null, split);
  console.log(`${"jen poslední hlášení (bez animace)".padEnd(34)} ${base.st(base.naive)}`);
  replay("+ učení za jízdy z jiných vozů", { useProfiles: false, segmentLearning: true, useSchedule: false, latency: 0 }, null, split);
  replay("+ naučené tempo úseků", { useProfiles: true, segmentLearning: false, useSchedule: false, latency: 0 }, profiles, split);
  replay("naučené tempo + učení za jízdy", { useProfiles: true, segmentLearning: true, useSchedule: false, latency: 0 }, profiles, split);
  replay("+ jízdní řád spoje (nečeká/čeká)", { useProfiles: true, segmentLearning: true, useSchedule: true, latency: 0 }, profiles, split);
  for (const pull of [0.3, 0.6, 1]) replay(`+ dojezd podle řádu, síla ${pull}`, { useProfiles: true, segmentLearning: true, useSchedule: true, schedulePull: pull, latency: 0 }, profiles, split);
  if (process.argv.includes("--variants")) {
    for (const latency of [3, 6, 10]) replay(`  předstih ${latency} s`, { latency }, profiles, split);
    for (const maxAhead of [25, 70]) replay(`  max. dopředu ${maxAhead} s`, { latency: 0, maxAhead }, profiles, split);
  }
  process.exit(0);
})();
