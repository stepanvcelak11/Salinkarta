"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MlMap } from "maplibre-gl";
import { ArrowLeft, ArrowRight, ArrowUp, Bell, DoorClosed, DoorOpen, Flag, Octagon, RotateCcw, Star, TramFront, Volume2, VolumeX, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PlatformsResponse } from "@/app/api/platforms/route";
import { attachLiveVehicles, type LiveHandle, type RideView } from "@/lib/map/liveLayer";
import { hasWebGL, loadMapLib, mapVariant } from "@/lib/map/runtime";
import { scene3d } from "@/lib/map/buildings3d";
import { buildGraph, toLatLon, toXY, type SimNode, type TrackGraph } from "@/lib/sim/trackGraph";
import { SIM_ID, SIM_VEHICLES, TramSim, type SimSnapshot, type SimVehicle } from "@/lib/sim/tramSim";
import type { LatLon } from "@/lib/types";
import { style3d } from "./Map3D";
import { RideViewSwitch } from "./RideViewSwitch";

// ---- data: kolejová síť (jednou za běh aplikace) ------------------------------------------
let graphP: Promise<TrackGraph> | null = null;
function loadGraph(): Promise<TrackGraph> {
  graphP ??= Promise.all([
    fetch("/api/offline/shapes").then((r) => (r.ok ? (r.json() as Promise<{ pairs: Record<string, [number, number][]> }>) : { pairs: {} })),
    fetch("/api/platforms")
      .then((r) => (r.ok ? (r.json() as Promise<PlatformsResponse>) : null))
      .catch(() => null),
  ]).then(([shapes, pl]) => buildGraph(shapes.pairs, (pl?.platforms ?? []).filter((p) => p.modes.includes("tram"))));
  graphP.catch(() => (graphP = null));
  return graphP;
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
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-extrabold uppercase tracking-wide text-muted">{label}</span>
        <span className="truncate text-sm font-bold">{cur ? `${cur.name} → ${cur.dir}` : allowEmpty}</span>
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
  const simRef = useRef<TramSim | null>(null);
  const liveRef = useRef<LiveHandle | null>(null);
  const audio = useRef(new SimAudio());
  const [snap, setSnap] = useState<SimSnapshot | null>(null);
  const [view, setView] = useState<RideView>("driver");
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [now, setNow] = useState(0);

  if (!simRef.current) simRef.current = new TramSim(g, start, veh, dest);
  const sim = simRef.current;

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
            // ostatní šaliny (živé polohy) – kvůli odstupu a nárazu
            const others = frames
              .filter((f) => f.id !== SIM_ID && f.v.mode === "tram" && (f.track || f.snapped))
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
  const bell = useCallback(() => audio.current.ding(2), []);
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
      else if (k === "arrowleft" || k === "a") cycleBranch(-1);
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
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sim, doors, bell, cycleBranch]);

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
      <div ref={ref} style={{ position: "absolute", inset: 0 }} role="application" aria-label="Simulátor šaliny – pohled z kabiny" />

      {/* rychloměr a omezení */}
      <div className="pointer-events-none absolute top-[max(0.5rem,env(safe-area-inset-top))] z-10 flex items-start gap-2" style={{ left: pad }}>
        <div className="rounded-2xl bg-black/70 px-3 py-1.5 text-white shadow-card">
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-black tabular-nums leading-none">{s ? kmh(s.speed) : 0}</span>
            <span className="text-[10px] font-bold opacity-70">km/h</span>
          </div>
          {s?.ahead && (
            <div className="mt-0.5 text-[10px] font-bold text-amber-300">
              za {Math.round(s.ahead.dist)} m {s.ahead.why} {kmh(s.ahead.limit)}
            </div>
          )}
        </div>
        {s && (
          <div className={`grid h-12 w-12 place-items-center rounded-full border-[5px] border-red-600 bg-white text-lg font-black text-black shadow-card ${s.speed > s.limit + 1.4 ? "animate-pulse" : ""}`}>
            {kmh(s.limit)}
          </div>
        )}
        {s && (
          <div className="max-w-[46vw] rounded-2xl bg-black/70 px-3 py-1.5 text-white shadow-card">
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
      <div className="absolute top-[max(0.5rem,env(safe-area-inset-top))] z-10 flex items-center gap-1.5" style={{ right: "max(0.5rem, env(safe-area-inset-right))" }}>
        {s && (
          <div className="rounded-full bg-black/70 px-3 py-1.5 text-xs font-extrabold text-white shadow-card">
            {s.score} b · {s.served} zast. · {s.km.toFixed(1)} km
          </div>
        )}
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
        <button type="button" className="flex h-9 items-center gap-1 rounded-full bg-black/70 px-3 text-xs font-bold text-white shadow-card" onClick={onExit}>
          <X className="h-4 w-4" /> Konec
        </button>
      </div>

      {/* hlášky autoškoly */}
      <div className="pointer-events-none absolute inset-x-0 top-[calc(max(0.5rem,env(safe-area-inset-top))+4.5rem)] z-10 flex flex-col items-center gap-1 px-20">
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
        {s?.junction && (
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
            <Bell className="h-4 w-4" /> Zvonek
          </button>
          <RideViewSwitch
            className="rounded-full bg-card/95 p-0.5 shadow-card"
            value={view}
            onChange={(v) => {
              setView(v);
              liveRef.current?.setRideView(v);
            }}
            onGyro={(on) => liveRef.current?.setGyro(on)}
          />
        </div>
      </div>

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
            <p className="text-sm font-black">Konečná – dál kolej nevede</p>
            <p className="text-xs text-muted">Vyložíš cestující a projedeš smyčkou na nástupiště v opačném směru.</p>
            <button type="button" className="btn-primary w-full" onClick={() => sim.turnaround()}>
              <RotateCcw className="h-4 w-4" /> Projet smyčkou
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
  const [driving, setDriving] = useState(false);
  const [mount, setMount] = useState<HTMLElement | null>(null);
  useEffect(() => setMount(document.body), []);

  useEffect(() => {
    loadGraph()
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
        best ??= opts.find((n) => n.name === "Česká") ?? opts[0];
        setStart(best?.key ?? null);
      })
      .catch(() => setErr(true));
  }, [user]);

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
    <div className="fixed inset-0 z-[70] bg-bg text-ink" role="dialog" aria-modal="true" aria-label="Simulátor řidiče šaliny">
      {driving && g && start ? (
        <Drive g={g} start={start} dest={dest} veh={veh} onExit={() => setDriving(false)} />
      ) : (
        <div className="mx-auto flex h-full max-w-3xl flex-col gap-3 overflow-y-auto p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-2">
            <TramFront className="h-6 w-6 text-accent" />
            <h2 className="flex-1 text-lg font-black">Autoškola šaliny</h2>
            <button type="button" aria-label="Zavřít" className="grid h-9 w-9 place-items-center rounded-full bg-card-2" onClick={onClose}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-sm text-muted">
            Řídíš vlastní šalinu po skutečných kolejích Brna mezi živými vozy. Pákou se rozjíždíš a brzdíš, v zastávce zastav čelem u označníku, otevři a zavři dveře. Před výhybkou zvol směr. Hlídej rychlost v obloucích – autoškola počítá body.
          </p>
          {err && <p className="text-sm text-warn">Kolejovou síť se nepodařilo načíst. Zkus to znovu s připojením.</p>}
          {!g && !err && <div className="h-40 animate-pulse rounded-2xl bg-card-2" />}
          {g && (
            <div className="grid gap-3 sm:grid-cols-2">
              <StopPicker label="Odkud vyjíždíš" options={options} value={start} onChange={(k) => k && setStart(k)} />
              <StopPicker label="Kam (volitelné)" options={options} value={dest} onChange={setDest} allowEmpty="Volná jízda – výhybky si volíš sám" />
            </div>
          )}
          {g && (
            <div className="space-y-1.5">
              <span className="text-xs font-extrabold uppercase tracking-wide text-muted">Vůz</span>
              <div className="flex flex-wrap gap-1.5">
                {SIM_VEHICLES.map((v) => (
                  <button key={v.fleet} type="button" onClick={() => setVeh(v)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${veh === v ? "bg-accent text-white" : "bg-card-2"}`}>
                    {v.name}
                  </button>
                ))}
              </div>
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
              <li>Tažením po obraze se rozhlížíš, dvěma prsty přiblížíš. Klávesnice: ↑↓ páka, mezerník STOP, D dveře, Z zvonek, ←→ výhybka, V pohled.</li>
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
              <TramFront className="h-4 w-4" /> Vyjet
            </button>
          </div>
        </div>
      )}
    </div>,
    mount,
  );
}
