"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MlMap } from "maplibre-gl";
import { ArrowLeft, ArrowRight, ArrowUp, Bell, Bus, DoorClosed, DoorOpen, Flag, Octagon, RotateCcw, Smartphone, Star, TramFront, Volume2, VolumeX, X, Zap } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PlatformsResponse } from "@/app/api/platforms/route";
import { attachLiveVehicles, type LiveHandle, type RideView } from "@/lib/map/liveLayer";
import { hasWebGL, loadMapLib, mapVariant } from "@/lib/map/runtime";
import { scene3d } from "@/lib/map/buildings3d";
import { buildGraph, toLatLon, toXY, type SimNode, type TrackGraph } from "@/lib/sim/trackGraph";
import { SIM_ID, SIM_VEHICLES, TramSim, type SimMode, type SimSnapshot, type SimVehicle } from "@/lib/sim/tramSim";
import { RoadSim } from "@/lib/sim/roadSim";
import type { LatLon } from "@/lib/types";
import { style3d } from "./Map3D";
import { RideViewSwitch } from "./RideViewSwitch";

// ---- data: kolejová a silniční síť (jednou za běh aplikace) --------------------------------
let rawP: Promise<[{ pairs: Record<string, [number, number][]> }, PlatformsResponse | null]> | null = null;
const graphs = new Map<SimMode, Promise<TrackGraph>>();
function loadGraph(mode: SimMode): Promise<TrackGraph> {
  rawP ??= Promise.all([
    fetch("/api/offline/shapes").then((r) => (r.ok ? (r.json() as Promise<{ pairs: Record<string, [number, number][]> }>) : { pairs: {} })),
    fetch("/api/platforms")
      .then((r) => (r.ok ? (r.json() as Promise<PlatformsResponse>) : null))
      .catch(() => null),
  ]);
  rawP.catch(() => (rawP = null));
  let p = graphs.get(mode);
  if (!p) {
    p = rawP.then(([shapes, pl]) => {
      const platforms = (pl?.platforms ?? []).filter((x) => (mode === "tram" ? x.modes.includes("tram") : mode === "trolleybus" ? x.modes.includes("trolleybus") : x.modes.includes("bus") || x.modes.includes("trolleybus")));
      // trolejbus jen mezi zastávkami trolejbusů (pod trolejemi)
      return buildGraph(shapes.pairs, platforms, { kind: mode === "tram" ? "tram" : "road", named: mode === "trolleybus" });
    });
    p.catch(() => graphs.delete(mode));
    graphs.set(mode, p);
  }
  return p;
}

/** iOS chce povolení k senzoru natočení (jen po klepnutí) */
async function askOrientation(): Promise<boolean> {
  const D = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
  if (!D) return false;
  if (typeof D.requestPermission !== "function") return true;
  try {
    return (await D.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

/** Naklonění telefonu jako volant: úhel (°) mezi tíhou a svislou rovinou displeje, + = doprava. */
function tiltOf(e: DeviceOrientationEvent): number | null {
  if (e.beta === null || e.gamma === null) return null;
  const r = Math.PI / 180;
  const cb = Math.cos(e.beta * r), sb = Math.sin(e.beta * r), cg = Math.cos(e.gamma * r), sg = Math.sin(e.gamma * r);
  // směr dolů v souřadnicích telefonu
  const dx = cb * sg, dy = -sb, dz = -cb * cg;
  // natočení obrazu (na šířku 90 / 270)
  const so = (screen as unknown as { orientation?: { angle?: number } }).orientation?.angle;
  const th = ((so ?? ((window as unknown as { orientation?: number }).orientation ?? 0)) * Math.PI) / 180;
  const sx = dx * Math.cos(th) - dy * Math.sin(th);
  const sy = dx * Math.sin(th) + dy * Math.cos(th);
  return Math.atan2(sx, Math.hypot(sy, dz)) / r;
}

/** Volant na obrazovce: tažení do stran, po puštění se vrátí doprostřed. */
function SteerPad({ value, onChange, disabled }: { value: number; onChange: (v: number) => void; disabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (x: number) => {
    const r = ref.current!.getBoundingClientRect();
    onChange(Math.max(-1, Math.min(1, ((x - r.left) / r.width) * 2 - 1)));
  };
  return (
    <div
      ref={ref}
      role="slider"
      aria-label="Volant: táhni doleva nebo doprava"
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      className={`relative h-12 w-[min(46vw,15rem)] touch-none select-none rounded-2xl bg-black/60 shadow-card ${disabled ? "opacity-70" : ""}`}
      onPointerDown={(e) => {
        if (disabled) return;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        set(e.clientX);
      }}
      onPointerMove={(e) => !disabled && e.buttons && set(e.clientX)}
      onPointerUp={() => !disabled && onChange(0)}
      onPointerCancel={() => !disabled && onChange(0)}
    >
      <div className="absolute inset-y-2 left-1/2 w-px bg-white/40" />
      <div
        className="absolute top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-slate-600 text-white shadow-card"
        style={{ left: `${((value + 1) / 2) * 100}%`, transform: `translate(-50%, -50%) rotate(${value * 120}deg)` }}
      >
        <span className="block h-4 w-1 -translate-y-1 rounded bg-white" />
      </div>
    </div>
  );
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

interface NodeOption {
  key: string;
  name: string;
  dir: string;
}
function nodeOptions(g: TrackGraph): NodeOption[] {
  const out: NodeOption[] = [];
  for (const n of g.nodes.values()) {
    if (!n.name || !n.out.length) continue;
    const dirs = [...new Set(n.out.map((e) => g.nodes.get(e.to)?.name).filter(Boolean))];
    out.push({ key: n.key, name: n.name, dir: dirs.join(" / ") });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "cs") || a.dir.localeCompare(b.dir, "cs"));
}

function StopPicker({ label, options, value, onChange, allowEmpty }: { label: string; options: NodeOption[]; value: string | null; onChange: (k: string | null) => void; allowEmpty?: string }) {
  const [q, setQ] = useState("");
  const cur = options.find((o) => o.key === value);
  const list = useMemo(() => {
    const f = fold(q.trim());
    return (f ? options.filter((o) => fold(o.name).includes(f)) : options).slice(0, 40);
  }, [q, options]);
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="shrink-0 text-xs font-extrabold uppercase tracking-wide text-muted">{label}</span>
        <span className="min-w-0 truncate text-sm font-bold">{cur ? `${cur.name} → ${cur.dir}` : allowEmpty}</span>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Hledat zastávku…" className="w-full rounded-xl bg-card-2 px-3 py-2 text-sm font-semibold outline-none" />
      <div className="max-h-40 overflow-y-auto rounded-xl bg-card-2 p-1">
        {allowEmpty && (
          <button type="button" onClick={() => onChange(null)} className={`block w-full rounded-lg px-2 py-1.5 text-left text-sm ${value === null ? "bg-accent text-white" : ""}`}>
            {allowEmpty}
          </button>
        )}
        {list.map((o) => (
          <button key={o.key} type="button" onClick={() => onChange(o.key)} className={`block w-full rounded-lg px-2 py-1.5 text-left text-sm ${value === o.key ? "bg-accent text-white" : ""}`}>
            <span className="font-bold">{o.name}</span> <span className={value === o.key ? "text-white/80" : "text-muted"}>→ {o.dir}</span>
          </button>
        ))}
        {!list.length && <p className="px-2 py-1.5 text-sm text-muted">Nic takového na kolejích není.</p>}
      </div>
    </div>
  );
}

// ---- zvuky (zvonek, motor, dveře) ---------------------------------------------------------
class SimAudio {
  ctx: AudioContext | null = null;
  motor: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  muted = false;
  start() {
    if (this.ctx) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const osc = ctx.createOscillator(), osc2 = ctx.createOscillator();
    osc.type = "sawtooth";
    osc2.type = "square";
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 500;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(ctx.destination);
    osc.start();
    osc2.start();
    this.motor = { osc, osc2, gain, filter };
  }
  update(v: number, power: number) {
    if (!this.ctx || !this.motor) return;
    const t = this.ctx.currentTime;
    // trakční motory: tón roste s rychlostí, hlasitěji při tahu / elektrodynamickém brzdění
    this.motor.osc.frequency.setTargetAtTime(30 + v * 9, t, 0.1);
    this.motor.osc2.frequency.setTargetAtTime(60 + v * 18, t, 0.1);
    const loud = this.muted ? 0 : Math.min(0.06, (v > 0.2 ? 0.012 : 0) + Math.abs(power) * 0.04 * Math.min(1, v / 3 + 0.2));
    this.motor.gain.gain.setTargetAtTime(loud, t, 0.15);
  }
  ding(count = 2) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    for (let k = 0; k < count; k++) {
      const t0 = ctx.currentTime + k * 0.28;
      for (const [f, a] of [[1320, 0.2], [2640, 0.07], [1980, 0.05]] as const) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f;
        g.gain.setValueAtTime(a, t0);
        g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.9);
        o.connect(g).connect(ctx.destination);
        o.start(t0);
        o.stop(t0 + 1);
      }
    }
  }
  horn() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    for (const f of [370, 466]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sawtooth";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.06, t0);
      g.gain.setValueAtTime(0.06, t0 + 0.45);
      g.gain.linearRampToValueAtTime(0, t0 + 0.55);
      o.connect(g).connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.6);
    }
  }
  beep(times = 3) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    for (let k = 0; k < times; k++) {
      const t0 = ctx.currentTime + k * 0.22;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "square";
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.05, t0);
      g.gain.setValueAtTime(0, t0 + 0.12);
      o.connect(g).connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.15);
    }
  }
  close() {
    void this.ctx?.close();
    this.ctx = null;
    this.motor = null;
  }
}

// ---- jízdní páka ---------------------------------------------------------------------------
function Lever({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (y: number) => {
    const r = ref.current!.getBoundingClientRect();
    let v = 1 - ((y - r.top) / r.height) * 2;
    v = Math.max(-1, Math.min(1, v));
    if (Math.abs(v) < 0.08) v = 0;
    onChange(v);
  };
  const pct = ((1 - value) / 2) * 100;
  return (
    <div className="flex flex-col items-center gap-1 select-none">
      <span className="text-[10px] font-extrabold uppercase text-ok">Jízda</span>
      <div
        ref={ref}
        role="slider"
        aria-label="Jízdní páka: nahoru jízda, dolů brzda"
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        tabIndex={0}
        className="relative h-[min(40vh,260px)] w-14 touch-none rounded-2xl bg-card/90 shadow-card"
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          set(e.clientY);
        }}
        onPointerMove={(e) => e.buttons && set(e.clientY)}
      >
        {/* tah nahoře zeleně, brzda dole červeně */}
        <div className="absolute inset-x-2 top-2 bottom-1/2 rounded-t-xl bg-ok/15" />
        <div className="absolute inset-x-2 bottom-2 top-1/2 rounded-b-xl bg-accent/15" />
        <div className="absolute inset-x-1 top-1/2 h-px bg-muted/60" />
        <div
          className={`absolute left-1/2 h-8 w-16 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-white shadow-card ${value > 0 ? "bg-ok" : value < 0 ? "bg-accent" : "bg-slate-500"}`}
          style={{ top: `${pct}%` }}
        />
      </div>
      <span className="text-[10px] font-extrabold uppercase text-accent">Brzda</span>
    </div>
  );
}

const kmh = (v: number) => Math.round(v * 3.6);
const dirIcon = (d: string) => (d === "vlevo" ? <ArrowLeft className="h-4 w-4" /> : d === "vpravo" ? <ArrowRight className="h-4 w-4" /> : <ArrowUp className="h-4 w-4" />);

// ---- jízda ---------------------------------------------------------------------------------
function Drive({ g, start, dest, veh, onExit }: { g: TrackGraph; start: string; dest: string | null; veh: SimVehicle; onExit: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const simRef = useRef<TramSim | RoadSim | null>(null);
  const liveRef = useRef<LiveHandle | null>(null);
  const audio = useRef(new SimAudio());
  const [snap, setSnap] = useState<SimSnapshot | null>(null);
  const [view, setView] = useState<RideView>("driver");
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [now, setNow] = useState(0);

  if (!simRef.current) simRef.current = veh.mode === "tram" ? new TramSim(g, start, veh, dest) : new RoadSim(g, start, veh, dest);
  const sim = simRef.current;
  const road = sim instanceof RoadSim ? sim : null;
  const [tilt, setTilt] = useState(false);
  const [tiltNote, setTiltNote] = useState<string | null>(null);
  const keySteer = useRef(0);

  useEffect(() => {
    if (!hasWebGL()) {
      setFailed(true);
      return;
    }
    let disposed = false;
    let map: MlMap | null = null;
    const variant = mapVariant();
    const n = g.nodes.get(start)!;
    const c = toLatLon(n.x, n.y);
    loadMapLib()
      .then((lib) => {
        if (disposed || !ref.current) return;
        map = new lib.Map({
          container: ref.current,
          style: style3d(variant, true),
          // simulátor kreslí každý snímek – ve 3× rozlišení by telefon zbytečně hřál
          pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
          center: [c.lon, c.lat],
          zoom: 17.5,
          pitch: 60,
          maxPitch: 78,
          attributionControl: { compact: true },
          canvasContextAttributes: { antialias: true },
        });
        if (window.location.search.includes("mapdebug")) Object.assign(window, { __map: map, __sim: sim });
        map.on("style.load", () => {
          if (disposed || !map) return;
          scene3d(map, true, variant);
          const h = attachLiveVehicles(map, { minzoom: 12 });
          liveRef.current = h;
          h.set3d(true, variant);
          let last = 0;
          h.setSim((dt, frames) => {
            // ostatní vozy (živé polohy) – kvůli odstupu a nárazu
            const others = frames
              .filter((f) => f.id !== SIM_ID && (veh.mode === "tram" ? f.v.mode === "tram" : f.v.mode !== "tram") && (f.track || f.snapped))
              .map((f) => {
                const [x, y] = toXY(f.lat, f.lon);
                return { x, y, heading: f.bearing };
              });
            sim.step(dt, others);
            const t = performance.now();
            if (t - last > 120) {
              last = t;
              audio.current.update(sim.v, sim.doors ? 0 : sim.emergency ? -1 : sim.lever);
            }
            return sim.frame("AŠ");
          });
          h.follow(SIM_ID);
          h.setRideView("driver");
        });
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
      liveRef.current?.setSim(null);
      liveRef.current?.();
      liveRef.current = null;
      map?.remove();
      audio.current.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // zvuk jde v prohlížeči spustit jen po doteku / klávese
  useEffect(() => {
    const go = () => audio.current.start();
    window.addEventListener("pointerdown", go, { once: true });
    window.addEventListener("keydown", go, { once: true });
    return () => {
      window.removeEventListener("pointerdown", go);
      window.removeEventListener("keydown", go);
    };
  }, []);

  // stav pro HUD ~10× za sekundu
  useEffect(() => {
    const id = window.setInterval(() => {
      setSnap(sim.snapshot());
      setNow(Date.now());
    }, 100);
    return () => window.clearInterval(id);
  }, [sim]);

  const doors = useCallback(() => {
    const was = sim.doors;
    const ok = sim.toggleDoors();
    if (ok && was) audio.current.beep(3);
    setSnap(sim.snapshot());
  }, [sim]);
  const bell = useCallback(() => (veh.mode === "tram" ? audio.current.ding(2) : audio.current.horn()), [veh.mode]);

  // volant nakláněním telefonu: střed = jak telefon držíš při zapnutí
  useEffect(() => {
    if (!tilt || !road) return;
    let zero: number | null = null;
    const on = (e: DeviceOrientationEvent) => {
      const a = tiltOf(e);
      if (a === null) return;
      zero ??= a;
      const d = ((a - zero + 540) % 360) - 180;
      // plný rejd při naklonění o 30°, malá mrtvá zóna uprostřed
      const v = Math.abs(d) < 2 ? 0 : (d - Math.sign(d) * 2) / 28;
      road.setSteer(v);
    };
    window.addEventListener("deviceorientation", on);
    return () => {
      window.removeEventListener("deviceorientation", on);
      road.setSteer(0);
    };
  }, [tilt, road]);
  const toggleTilt = async () => {
    if (tilt) return setTilt(false);
    if (!(await askOrientation())) {
      setTiltNote("Telefon nepovolil senzor natočení.");
      return;
    }
    setTiltNote(null);
    // rozhlížení telefonem a volant telefonem najednou nejde
    liveRef.current?.setGyro(false);
    setTilt(true);
  };
  const cycleBranch = useCallback(
    (d: number) => {
      const j = sim.snapshot().junction;
      if (!j) return;
      const i = j.branches.findIndex((b) => b.chosen);
      const nb = j.branches[Math.max(0, Math.min(j.branches.length - 1, i + d))];
      sim.choose(j.node, nb.edgeId);
    },
    [sim],
  );

  // klávesnice: ↑/↓ páka, mezerník nouzová brzda, D dveře, Z zvonek, ←/→ výhybka, V pohled
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = e.key.toLowerCase();
      if (k === "arrowup" || k === "w") sim.setLever(Math.round((sim.lever + 0.1) * 10) / 10);
      else if (k === "arrowdown" || k === "s") sim.setLever(Math.round((sim.lever - 0.1) * 10) / 10);
      else if (k === "0" || k === "n") sim.setLever(0);
      else if (k === " ") sim.setEmergency(!sim.emergency);
      else if (k === "d") doors();
      else if (k === "z" || k === "b") bell();
      else if (road && (k === "arrowleft" || k === "arrowright")) {
        keySteer.current = k === "arrowleft" ? -1 : 1;
        road.setSteer(keySteer.current);
      } else if (k === "arrowleft" || k === "a") cycleBranch(-1);
      else if (k === "arrowright") cycleBranch(1);
      else if (k === "v") {
        const order: RideView[] = ["driver", "third", "inside"];
        setView((cur) => {
          const nv = order[(order.indexOf(cur) + 1) % 3];
          liveRef.current?.setRideView(nv);
          return nv;
        });
      } else return;
      e.preventDefault();
    };
    // volant z klávesnice se po puštění šipky vrátí rovně
    const onUp = (e: KeyboardEvent) => {
      if (road && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        keySteer.current = 0;
        road.setSteer(0);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
    };
  }, [sim, road, doors, bell, cycleBranch]);

  if (failed) {
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <div className="space-y-3">
          <p className="text-sm text-muted">Simulátor potřebuje 3D grafiku (WebGL) a připojení k mapě.</p>
          <button type="button" className="btn-soft px-4" onClick={onExit}>
            Zpět
          </button>
        </div>
      </div>
    );
  }

  const s = snap;
  const recent = s?.events.filter((e) => e.at > sim.t - 5) ?? [];
  const atStopZone = s && s.atStop !== null && s.atStop > -14 && s.atStop < 5 && s.speed < 0.3 && !s.stopDone;
  const pad = "max(0.5rem, env(safe-area-inset-left))";
  void now;
  return (
    <div className="relative h-full w-full overflow-hidden bg-card-2">
      <div ref={ref} style={{ position: "absolute", inset: 0 }} role="application" aria-label="Simulátor MHD – pohled z kabiny" />

      {/* rychloměr a omezení */}
      {/* na výšku se příští zastávka zalomí pod rychloměr, ať nic nepřekrývá tlačítka vpravo */}
      <div className="pointer-events-none absolute top-[max(0.5rem,env(safe-area-inset-top))] z-10 flex max-w-[calc(100%-10.5rem)] flex-wrap items-start gap-2" style={{ left: pad }}>
        <div className="rounded-2xl bg-black/70 px-3 py-1.5 text-white shadow-card">
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-black tabular-nums leading-none">{s ? kmh(s.speed) : 0}</span>
            <span className="text-[10px] font-bold opacity-70">km/h</span>
          </div>
          {s?.ahead && (
            <div className="mt-0.5 text-[10px] font-bold text-amber-300">
              za {Math.round(s.ahead.dist)} m {road ? "zatáčka" : s.ahead.why} {kmh(s.ahead.limit)}
            </div>
          )}
          {road && s?.offset !== undefined && (
            // poloha v pruhu: zelená zóna = pravý pruh (u trolejbusu dosah sběračů)
            <div className="relative mt-1 h-2 w-24 rounded-full bg-white/20" aria-label="Poloha v pruhu">
              <div className={`absolute inset-y-0 rounded-full ${road.trolley ? "bg-sky-400/60" : "bg-emerald-400/60"}`} style={{ left: road.trolley ? "8%" : "38%", right: road.trolley ? "8%" : "20%" }} />
              <div className="absolute -top-0.5 h-3 w-1.5 -translate-x-1/2 rounded bg-white" style={{ left: `${Math.max(0, Math.min(100, 50 + ((s.offset - 1.8) / 6) * 50))}%` }} />
            </div>
          )}
        </div>
        {s && (
          <div className={`grid h-12 w-12 place-items-center rounded-full border-[5px] border-red-600 bg-white text-lg font-black text-black shadow-card ${s.speed > s.limit + 1.4 ? "animate-pulse" : ""}`}>
            {kmh(s.limit)}
          </div>
        )}
        {s && (
          <div className="min-w-0 max-w-[min(46vw,100%)] rounded-2xl bg-black/70 px-3 py-1.5 text-white shadow-card">
            <div className="truncate text-[10px] font-bold uppercase opacity-70">{s.stopDone && s.atStop !== null && s.atStop > -14 ? "Obslouženo ✓" : "Příští zastávka"}</div>
            <div className="truncate text-sm font-extrabold">
              {s.nextStop?.name} · {Math.round(s.nextStop?.dist ?? 0)} m
            </div>
            {s.dest && (
              <div className="truncate text-[10px] font-semibold opacity-80">
                <Flag className="mr-1 inline h-3 w-3" />
                {s.dest.name}
                {s.dest.dist !== null ? ` · ${(s.dest.dist / 1000).toFixed(1)} km` : ""}
              </div>
            )}
            {s.gap !== null && s.gap < 80 && <div className="text-[10px] font-bold text-amber-300">Vůz před tebou {Math.round(s.gap)} m</div>}
          </div>
        )}
      </div>

      {/* body a konec */}
      <div className="absolute top-[max(0.5rem,env(safe-area-inset-top))] z-10 flex flex-row-reverse flex-wrap items-center justify-start gap-1.5 [@media(orientation:portrait)]:w-[9.5rem]" style={{ right: "max(0.5rem, env(safe-area-inset-right))" }}>
        <button type="button" className="flex h-9 items-center gap-1 rounded-full bg-black/70 px-3 text-xs font-bold text-white shadow-card" onClick={onExit}>
          <X className="h-4 w-4" /> Konec
        </button>
        <button
          type="button"
          aria-label={muted ? "Zapnout zvuk" : "Vypnout zvuk"}
          className="grid h-9 w-9 place-items-center rounded-full bg-black/70 text-white shadow-card"
          onClick={() => {
            audio.current.muted = !muted;
            setMuted(!muted);
          }}
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
        {s && (
          <div className="whitespace-nowrap rounded-full bg-black/70 px-2.5 py-1.5 text-[11px] font-extrabold text-white shadow-card">
            {s.score} b · {s.served} zast. · {s.km.toFixed(1)} km
          </div>
        )}
      </div>

      {/* hlášky autoškoly */}
      <div className="pointer-events-none absolute inset-x-0 top-[calc(max(0.5rem,env(safe-area-inset-top))+4.5rem)] z-10 flex flex-col items-center gap-1 px-20 [@media(orientation:portrait)]:top-[calc(max(0.5rem,env(safe-area-inset-top))+8.5rem)] [@media(orientation:portrait)]:px-4">
        {recent.slice(-2).map((e) => (
          <div key={e.id} className={`max-w-sm rounded-full px-3 py-1 text-center text-xs font-bold text-white shadow-card ${e.kind === "bad" ? "bg-red-600/90" : e.kind === "good" ? "bg-emerald-600/90" : "bg-black/70"}`}>
            {e.text}
            {e.points ? ` (${e.points > 0 ? "+" : ""}${e.points})` : ""}
          </div>
        ))}
      </div>

      {/* páka a nouzová brzda */}
      <div className="absolute top-[calc(50%+1.75rem)] z-10 flex -translate-y-1/2 flex-col items-center gap-2" style={{ right: "max(0.5rem, env(safe-area-inset-right))" }}>
        <Lever value={s?.lever ?? 0} onChange={(v) => sim.setLever(v)} />
        <button
          type="button"
          onClick={() => sim.setEmergency(!sim.emergency)}
          aria-pressed={s?.emergency}
          className={`grid h-12 w-14 place-items-center rounded-xl text-[10px] font-black text-white shadow-card ${s?.emergency ? "bg-red-700 ring-4 ring-red-300" : "bg-red-600"}`}
        >
          <Octagon className="h-4 w-4" />
          STOP
        </button>
      </div>

      {/* dole: dveře, zvonek, výhybka, pohled */}
      <div className="absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-10 flex max-w-[calc(100%-6rem)] flex-col items-start gap-1.5" style={{ left: pad }}>
        {s?.junction && road && (
          <div className="rounded-2xl bg-black/75 p-2 text-white shadow-card">
            <div className="mb-1 text-[10px] font-bold uppercase opacity-80">Křižovatka za {Math.round(s.junction.dist)} m – zatoč volantem</div>
            <div className="flex flex-wrap gap-1">
              {s.junction.branches.map((b) => (
                <div key={b.edgeId} className={`flex max-w-[11rem] items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-bold ${b.chosen ? "bg-amber-400 text-black" : b.recommended ? "bg-emerald-600" : "bg-white/15"}`}>
                  {dirIcon(b.dir)}
                  <span className="min-w-0">
                    <span className="block">{b.dir}</span>
                    <span className="block truncate text-[10px] font-semibold opacity-80">→ {b.to}</span>
                  </span>
                  {b.recommended && <Star className="h-3 w-3 shrink-0 fill-current" aria-label="k cíli" />}
                </div>
              ))}
            </div>
          </div>
        )}
        {s?.junction && !road && (
          <div className="rounded-2xl bg-black/75 p-2 text-white shadow-card">
            <div className="mb-1 text-[10px] font-bold uppercase opacity-80">Výhybka za {Math.round(s.junction.dist)} m – kam pojedeš?</div>
            <div className="flex flex-wrap gap-1">
              {s.junction.branches.map((b) => (
                <button
                  key={b.edgeId}
                  type="button"
                  onClick={() => sim.choose(s.junction!.node, b.edgeId)}
                  className={`flex max-w-[11rem] items-center gap-1 rounded-xl px-2 py-1.5 text-left text-xs font-bold ${b.chosen ? "bg-amber-400 text-black" : "bg-white/15"}`}
                >
                  {dirIcon(b.dir)}
                  <span className="min-w-0">
                    <span className="block">{b.dir}</span>
                    <span className="block truncate text-[10px] font-semibold opacity-80">→ {b.to}</span>
                  </span>
                  {b.recommended && <Star className="h-3 w-3 shrink-0 fill-current" aria-label="k cíli" />}
                </button>
              ))}
            </div>
          </div>
        )}
        {road && (
          <div className="flex items-center gap-1.5">
            <SteerPad value={s?.steer ?? 0} onChange={(v) => road.setSteer(v)} disabled={tilt} />
            <button
              type="button"
              onClick={() => void toggleTilt()}
              aria-pressed={tilt}
              title="Zatáčej nakláněním telefonu jako volantem (střed = jak ho držíš při zapnutí)"
              className={`flex h-12 items-center gap-1 rounded-2xl px-2.5 text-[11px] font-extrabold shadow-card ${tilt ? "bg-amber-400 text-black" : "bg-black/60 text-white"}`}
            >
              <Smartphone className="h-4 w-4" /> {tilt ? "Naklánění zap." : "Naklánět"}
            </button>
            {tiltNote && <span className="text-[10px] font-semibold text-amber-300">{tiltNote}</span>}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={doors}
            className={`flex h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold shadow-card ${s?.doors ? "bg-amber-400 text-black" : "bg-black/70 text-white"} ${atStopZone ? "animate-pulse ring-4 ring-amber-300" : ""}`}
          >
            {s?.doors ? <DoorOpen className="h-4 w-4" /> : <DoorClosed className="h-4 w-4" />}
            {s?.doors ? "Zavřít dveře" : "Otevřít dveře"}
          </button>
          <button type="button" onClick={bell} className="flex h-11 items-center gap-1.5 rounded-xl bg-black/70 px-3 text-xs font-extrabold text-white shadow-card">
            <Bell className="h-4 w-4" /> {veh.mode === "tram" ? "Zvonek" : "Klakson"}
          </button>
          <RideViewSwitch
            className="rounded-full bg-card/95 p-0.5 shadow-card"
            value={view}
            onChange={(v) => {
              setView(v);
              liveRef.current?.setRideView(v);
            }}
            onGyro={tilt ? undefined : (on) => liveRef.current?.setGyro(on)}
          />
        </div>
      </div>

      {s?.status === "dewired" && (
        <div className="absolute inset-x-0 top-1/3 z-20 flex justify-center px-6">
          <div className="max-w-xs space-y-2 rounded-2xl bg-card/95 p-3 text-center shadow-card">
            <p className="text-sm font-black text-accent">Sběrače spadly z trolejí!</p>
            <p className="text-xs text-muted">Trolejbus dosáhne jen pár metrů do strany od trolejí. Zastav a nasaď sběrače zpět.</p>
            <button type="button" className="btn-primary w-full" disabled={(s?.speed ?? 0) > 0.3} onClick={() => sim.rerail()}>
              <Zap className="h-4 w-4" /> {(s?.speed ?? 0) > 0.3 ? "Nejdřív zastav" : "Nasadit sběrače"}
            </button>
          </div>
        </div>
      )}
      {s?.status === "offroad" && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black/50 p-6">
          <div className="max-w-xs space-y-3 rounded-2xl bg-card p-4 text-center shadow-card">
            <p className="text-lg font-black text-accent">Mimo trasu linky</p>
            <p className="text-sm text-muted">Na křižovatce zatoč tam, kam vede trasa (šipky dole), a drž se v pravém pruhu.</p>
            <button type="button" className="btn-primary w-full" onClick={() => sim.rerail()}>
              <RotateCcw className="h-4 w-4" /> Zpět do pruhu
            </button>
          </div>
        </div>
      )}

      {/* vykolejení / konečná */}
      {s?.status === "derailed" && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black/50 p-6">
          <div className="max-w-xs space-y-3 rounded-2xl bg-card p-4 text-center shadow-card">
            <p className="text-lg font-black text-accent">Vykolejení!</p>
            <p className="text-sm text-muted">Do oblouku a přes výhybku jezdi podle omezení na značce. Autoškola strhla 30 bodů.</p>
            <button type="button" className="btn-primary w-full" onClick={() => sim.rerail()}>
              <RotateCcw className="h-4 w-4" /> Zpět na koleje
            </button>
          </div>
        </div>
      )}
      {s?.status === "terminus" && (
        <div className="absolute inset-x-0 top-1/3 z-20 flex justify-center px-6">
          <div className="max-w-xs space-y-2 rounded-2xl bg-card/95 p-3 text-center shadow-card">
            <p className="text-sm font-black">{road ? "Konečná – dál trasa nevede" : "Konečná – dál kolej nevede"}</p>
            <p className="text-xs text-muted">Vyložíš cestující a {road ? "otočíš se na zastávku" : "projedeš smyčkou na nástupiště"} v opačném směru.</p>
            <button type="button" className="btn-primary w-full" onClick={() => sim.turnaround()}>
              <RotateCcw className="h-4 w-4" /> {road ? "Otočit" : "Projet smyčkou"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- úvod: odkud, kam, jakým vozem -----------------------------------------------------------
export function TramSimulator({ user, onClose }: { user: LatLon | null; onClose: () => void }) {
  const [g, setG] = useState<TrackGraph | null>(null);
  const [err, setErr] = useState(false);
  const [start, setStart] = useState<string | null>(null);
  const [dest, setDest] = useState<string | null>(null);
  const [veh, setVeh] = useState<SimVehicle>(SIM_VEHICLES[0]);
  const mode = veh.mode;
  const [driving, setDriving] = useState(false);
  const [mount, setMount] = useState<HTMLElement | null>(null);
  useEffect(() => setMount(document.body), []);
  // poloha jen pro výchozí zastávku – GPS chodí každou sekundu a nesmí simulátor resetovat
  // (dřív se při každé poloze znovu načetla síť a během jízdy i celá 3D mapa → blikání a pád)
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    const user = userRef.current;
    setG(null);
    setErr(false);
    setDest(null);
    loadGraph(mode)
      .then((graph) => {
        setG(graph);
        // výchozí: nejbližší nástupiště šaliny k poloze uživatele (jinak Česká)
        const opts = [...graph.nodes.values()].filter((n) => n.name && n.out.length);
        let best: SimNode | undefined;
        if (user) {
          const [x, y] = toXY(user.lat, user.lon);
          let bd = 5000;
          for (const n of opts) {
            const d = Math.hypot(n.x - x, n.y - y);
            if (d < bd) (bd = d), (best = n);
          }
        }
        best ??= opts.find((n) => n.name === "Česká" || n.name === "Hlavní nádraží") ?? opts[0];
        setStart(best?.key ?? null);
      })
      .catch(() => setErr(true));
  }, [mode]);

  // Esc zavře (při jízdě až po potvrzení tlačítkem Konec)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !driving && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [driving, onClose]);

  const options = useMemo(() => (g ? nodeOptions(g) : []), [g]);

  if (!mount) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] bg-bg text-ink" role="dialog" aria-modal="true" aria-label="Simulátor řidiče MHD">
      {driving && g && start ? (
        <Drive g={g} start={start} dest={dest} veh={veh} onExit={() => setDriving(false)} />
      ) : (
        <div className="mx-auto flex h-full max-w-3xl flex-col gap-3 overflow-y-auto p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-2">
            {mode === "tram" ? <TramFront className="h-6 w-6 text-accent" /> : <Bus className={`h-6 w-6 ${mode === "bus" ? "text-bus" : "text-trolley"}`} />}
            <h2 className="flex-1 text-lg font-black">Autoškola MHD</h2>
            <button type="button" aria-label="Zavřít" className="grid h-9 w-9 place-items-center rounded-full bg-card-2" onClick={onClose}>
              <X className="h-4 w-4" />
            </button>
          </div>
          {g && (
            <div className="space-y-1.5">
              <span className="text-xs font-extrabold uppercase tracking-wide text-muted">Vůz</span>
              <div className="flex flex-wrap gap-1.5">
                {SIM_VEHICLES.map((v) => (
                  <button
                    key={v.fleet}
                    type="button"
                    onClick={() => setVeh(v)}
                    className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${veh === v ? "bg-accent text-white" : "bg-card-2"}`}
                  >
                    {v.mode === "tram" ? <TramFront className="h-3.5 w-3.5" /> : v.mode === "bus" ? <Bus className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />}
                    {v.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="text-sm text-muted">
            {mode === "tram"
              ? "Řídíš vlastní šalinu po skutečných kolejích Brna mezi živými vozy. Pákou se rozjíždíš a brzdíš, v zastávce zastav čelem u označníku, otevři a zavři dveře. Před výhybkou zvol směr. Hlídej rychlost v obloucích – autoškola počítá body."
              : mode === "bus"
                ? "Řídíš autobus po trasách linek. Pákou plyn a brzda, zatáčíš volantem – na obrazovce nebo nakláněním telefonu. Drž se v pravém pruhu, na křižovatce zatoč tam, kam chceš jet, a zastav u nástupiště."
                : "Řídíš trolejbus po trasách pod trolejemi. Zatáčíš volantem nebo nakláněním telefonu – ale sběrače dosáhnou jen pár metrů do strany. Když vybočíš, spadnou z trolejí a musíš je znovu nasadit."}
          </p>
          {err && <p className="text-sm text-warn">Síť tras se nepodařilo načíst. Zkus to znovu s připojením.</p>}
          {!g && !err && <div className="h-40 animate-pulse rounded-2xl bg-card-2" />}
          {g && (
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <StopPicker label="Odkud vyjíždíš" options={options} value={start} onChange={(k) => k && setStart(k)} />
              <StopPicker label="Kam (volitelné)" options={options} value={dest} onChange={setDest} allowEmpty={mode === "tram" ? "Volná jízda – výhybky si volíš sám" : "Volná jízda – kam zatočíš, tam jedeš"} />
            </div>
          )}
          <details className="rounded-2xl bg-card-2 p-3 text-xs text-muted">
            <summary className="cursor-pointer font-bold text-ink">Ovládání a pravidla</summary>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>Páka vpravo: nahoru jízda, střed výběh, dolů brzda. STOP = nouzová brzda (jen v nouzi, jinak srážka bodů).</li>
              <li>Dveře otevřeš jen ve stání. S otevřenými dveřmi se vůz nerozjede. V zastávce nech dveře otevřené aspoň 5 s.</li>
              <li>Zastav čelem u označníku: přesné zastavení (±2,5 m) dá body navíc, projetá zastávka −10.</li>
              <li>Rychlost: ve městě 50 km/h, v obloucích podle značky, přes výhybku 15 km/h. Rychle do oblouku = vykolejení.</li>
              <li>Výhybku stavíš z vozu: před rozvětvením vyber směr. S cílem je doporučený směr označený hvězdou.</li>
              <li>Ostatní šaliny jezdí podle živých poloh – drž odstup, náraz stojí hodně bodů.</li>
              <li>Autobus a trolejbus: zatáčíš volantem dole vlevo (táhni do strany) nebo tlačítkem „Naklánět“ – telefon pak drž jako volant. Ukazatel pod rychlostí hlídá pruh (u trolejbusu dosah sběračů).</li>
              <li>Tažením po obraze se rozhlížíš, dvěma prsty přiblížíš. Klávesnice: ↑↓ páka, mezerník STOP, D dveře, Z zvonek/klakson, ←→ výhybka nebo volant, V pohled.</li>
            </ul>
          </details>
          <div className="sticky bottom-0 mt-auto flex gap-2 bg-bg pt-2">
            <button
              type="button"
              disabled={!g || !start}
              className="btn-primary flex-1 disabled:opacity-50"
              onClick={() => {
                // zvuk v prohlížeči jde spustit jen po klepnutí
                setDriving(true);
              }}
            >
              {mode === "tram" ? <TramFront className="h-4 w-4" /> : <Bus className="h-4 w-4" />} Vyjet
            </button>
          </div>
        </div>
      )}
    </div>,
    mount,
  );
}
