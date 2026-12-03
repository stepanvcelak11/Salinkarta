/**
 * Simulátor řidiče šaliny („autoškola“): jízda po skutečné kolejové síti Brna.
 *
 * • jízdní páka: nahoru jízda (tah), střed výběh, dolů brzda; zvlášť nouzová (kolejnicová) brzda,
 * • dveře jdou otevřít jen ve stání; s otevřenými dveřmi vůz nerozjede (blokování jako ve skutečnosti),
 * • výhybky: před rozvětvením vybereš směr (vlevo / rovně / vpravo), jinak jede rovně nebo k cíli,
 * • rychlost: ve městě 50 km/h, v obloucích podle poloměru, přes výhybku 15 km/h,
 * • hodnocení jako v autoškole: zastavení u označníku, otevření dveří, rychlost, projetá zastávka,
 *   náraz do vozu před tebou (živé polohy šalin), nouzová brzda bez důvodu, vykolejení v oblouku.
 */
import type { StreamVehicle } from "../liveVehicles";
import type { MotionFrame, PreparedTrack } from "../map/liveMotion";
import { at, CITY_MAX, headingAt, KX, LAT0, LON0, route, toLatLon, toXY, turnaround, turnLabel, type Edge, type SimNode, type TrackGraph, type XY } from "./trackGraph";

export const SIM_ID = 990_001;
const SWITCH_MAX = 15 / 3.6;
const VMAX = 65 / 3.6;

export type SimMode = "tram" | "bus" | "trolleybus";

export interface SimVehicle {
  mode: SimMode;
  /** typ pro 3D model (evidenční číslo z řady daného typu) */
  fleet: number;
  name: string;
  length: number;
  lowFloor: boolean;
  /** největší rozjezdové zrychlení (m/s²) */
  acc: number;
}

export const SIM_VEHICLES: SimVehicle[] = [
  { mode: "tram", fleet: 1923, name: "Škoda 13T „Drak“", length: 31.4, lowFloor: true, acc: 1.3 },
  { mode: "tram", fleet: 1760, name: "Škoda 45T ForCity Smart", length: 31, lowFloor: true, acc: 1.3 },
  { mode: "tram", fleet: 1720, name: "Tatra KT8D5", length: 31.2, lowFloor: true, acc: 1.1 },
  { mode: "tram", fleet: 1050, name: "VarioLF2R.E", length: 23.7, lowFloor: true, acc: 1.2 },
  { mode: "tram", fleet: 1810, name: "Škoda 03T Anitra", length: 20.1, lowFloor: true, acc: 1.2 },
  { mode: "tram", fleet: 1560, name: "Tatra T3", length: 15.2, lowFloor: false, acc: 1.0 },
  { mode: "bus", fleet: 7101, name: "Autobus 12 m", length: 12, lowFloor: true, acc: 1.2 },
  { mode: "bus", fleet: 2101, name: "Kloubový autobus 18 m", length: 18, lowFloor: true, acc: 1.0 },
  { mode: "trolleybus", fleet: 3201, name: "Trolejbus 12 m (26Tr)", length: 12, lowFloor: true, acc: 1.3 },
  { mode: "trolleybus", fleet: 3651, name: "Kloubový trolejbus 18 m (27Tr)", length: 18, lowFloor: true, acc: 1.2 },
];

export type SimEventKind = "good" | "bad" | "info";
export interface SimEvent {
  id: number;
  kind: SimEventKind;
  text: string;
  points: number;
  at: number;
}

export interface BranchInfo {
  edgeId: number;
  dir: "vlevo" | "rovně" | "vpravo";
  turn: number;
  to: string;
  recommended: boolean;
  chosen: boolean;
}

export interface SimSnapshot {
  speed: number;
  limit: number;
  /** nejbližší nižší omezení před vozem */
  ahead: { dist: number; limit: number; why: "oblouk" | "výhybka" } | null;
  lever: number;
  emergency: boolean;
  doors: boolean;
  nextStop: { name: string; dist: number } | null;
  /** výhybka před vozem (rozvětvení) */
  junction: { node: string; dist: number; branches: BranchInfo[] } | null;
  gap: number | null;
  score: number;
  events: SimEvent[];
  status: "drive" | "derailed" | "terminus" | "dewired" | "offroad";
  /** jen autobus / trolejbus: natočení volantu (−1…1) a odchylka od osy trasy (m, + vpravo) */
  steer?: number;
  offset?: number;
  passengers: number;
  served: number;
  km: number;
  dest: { name: string; dist: number | null } | null;
  /** vzdálenost čela od označníku zastávky (m, záporně = před ním) */
  atStop: number | null;
  /** zastávka už je obsloužená (dveře se otevřely a zavřely) */
  stopDone: boolean;
}

interface Other {
  x: number;
  y: number;
  heading: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const angle = (a: number) => ((a + 540) % 360) - 180;

export class TramSim {
  readonly g: TrackGraph;
  readonly veh: SimVehicle;
  edge: Edge;
  s: number;
  v = 0;
  lever = 0;
  emergency = false;
  doors = false;
  status: SimSnapshot["status"] = "drive";
  score = 100;
  events: SimEvent[] = [];
  passengers = 0;
  served = 0;
  dist = 0;
  /** projeté hrany za vozem (pro články vozu v oblouku) */
  private back: Edge[] = [];
  /** zvolený směr na rozvětvení: uzel → hrana */
  private choice = new Map<string, number>();
  private destKey: string | null = null;
  private path: string[] | null = null;
  private track: PreparedTrack | null = null;
  private trackKey = "";
  private trackOff = 0;
  /** zastávka, ke které jede (a stav její obsluhy) */
  private stop: { key: string; opened: number | null; served: boolean; doorsAt: number } = { key: "", opened: null, served: false, doorsAt: 0 };
  private cool = new Map<string, number>();
  private speeding = 0;
  private eventId = 0;
  private gapAhead: number | null = null;
  /** čas simulace (s) */
  t = 0;
  private overSwitch = new Set<string>();

  constructor(g: TrackGraph, startKey: string, veh: SimVehicle, destKey: string | null = null) {
    this.g = g;
    this.veh = veh;
    const n = g.nodes.get(startKey);
    if (!n || !n.out.length) throw new Error("Z této zastávky nevede kolej dál");
    // čelo u označníku výchozí zastávky (vůz stojí v zastávce, cestující nastupují)
    this.edge = n.out[0];
    this.s = 0;
    this.back = n.in.length ? [n.in[0]] : [];
    this.stop = { key: n.key, opened: null, served: true, doorsAt: 0 };
    this.passengers = Math.round(rand(4, 20));
    this.setDest(destKey);
    this.edge = this.nextEdge(n) ?? n.out[0];
    this.say("info", `Vyjíždíš ze zastávky ${n.name || "?"}. Zavři dveře a rozjeď se pákou.`, 0);
    this.doors = true;
    this.stop.opened = 0;
  }

  // ---- ovládání ----------------------------------------------------------------------------
  setLever(x: number) {
    this.lever = Math.max(-1, Math.min(1, x));
    if (this.lever > 0.05 && this.emergency && this.v < 0.1) this.emergency = false;
  }
  setEmergency(on: boolean) {
    if (on && !this.emergency && this.v > 2) {
      const justified = this.gapAhead !== null && this.gapAhead < 35;
      if (!justified) this.say("bad", "Nouzová brzda bez důvodu – cestující padají", -3);
    }
    this.emergency = on;
    if (on) this.lever = Math.min(this.lever, 0);
  }
  toggleDoors(): boolean {
    if (!this.doors && this.v > 0.3) {
      this.hint("doorsMoving", "Dveře otevřeš až ve stání");
      return false;
    }
    this.doors = !this.doors;
    if (this.doors) {
      this.lever = Math.min(this.lever, 0);
      const off = this.stopOffset();
      if (off !== null && off > -14 && off < 5) {
        if (this.stop.opened === null) this.stop.opened = this.t;
      } else this.say("bad", "Dveře otevřené mimo zastávku", -5);
    } else if (this.stop.opened !== null && !this.stop.served) {
      const open = this.t - this.stop.opened;
      if (open >= 5) this.serve();
      else this.hint("short", "Moc krátce – cestující nestihli nastoupit");
    }
    return this.doors;
  }
  /** výběr směru na rozvětvení (uzel před vozem) */
  choose(nodeKey: string, edgeId: number) {
    this.choice.set(nodeKey, edgeId);
    // jestli už vůz za nástupištěm stojí na společném začátku větví, přehoď na zvolenou
    const n = this.g.nodes.get(this.edge.from);
    if (n && n.key === nodeKey && edgeId !== this.edge.id) {
      const pre = n.prefix.get(`${this.edge.id}-${edgeId}`) ?? 0;
      const target = n.out.find((e) => e.id === edgeId);
      if (target && pre > this.s + 3) this.edge = target;
    }
  }
  setDest(key: string | null) {
    this.destKey = key;
    this.path = null;
    if (key) this.path = route(this.g, this.edge.from, key);
  }
  /** na konečné: přejeď smyčkou na nástupiště v opačném směru */
  turnaround(): boolean {
    const n = this.g.nodes.get(this.edge.to);
    if (!n) return false;
    const t = turnaround(this.g, n.key, headingAt(this.edge, this.edge.len));
    if (!t) return false;
    this.back = [];
    this.edge = this.nextEdge(t) ?? t.out[0];
    this.s = 0;
    this.v = 0;
    this.status = "drive";
    this.stop = { key: t.key, opened: null, served: false, doorsAt: 0 };
    if (this.destKey) this.setDest(this.destKey);
    this.say("info", `Smyčka – stojíš v zastávce ${t.name || ""}. Otevři dveře.`, 0);
    return true;
  }
  /** po vykolejení zpět na kolej kousek za místem nehody */
  rerail() {
    this.status = "drive";
    this.v = 0;
    this.lever = 0;
    this.emergency = false;
    this.s = Math.max(0, this.s - 15);
  }

  // ---- krok simulace -----------------------------------------------------------------------
  step(dt: number, others: Other[]) {
    if (dt <= 0) return;
    // pomalé snímkování (slabý telefon): po malých krocích, ať fyzika běží reálným časem
    dt = Math.min(dt, 0.5);
    while (dt > 0.06) {
      this.tick(0.05, others);
      dt -= 0.05;
    }
    this.tick(dt, others);
  }

  private tick(dt: number, others: Other[]) {
    this.t += dt;
    if (this.status === "derailed") {
      this.v = 0;
      return;
    }
    // tah / brzda
    let a = 0;
    const doorsLock = this.doors;
    if (this.emergency) a = -2.8;
    else if (this.lever > 0.05 && !doorsLock) a = this.veh.acc * this.lever * Math.min(1, 8.5 / Math.max(this.v, 0.1));
    else if (this.lever < -0.05) a = 1.6 * this.lever;
    if (doorsLock && this.lever > 0.05) this.hint("doorsLock", "Zavři dveře – s otevřenými se nerozjedeš");
    // valivý a vzdušný odpor
    if (this.v > 0) a -= 0.04 + 0.0006 * this.v * this.v;
    if (doorsLock) a = Math.min(a, -1.5);
    this.v = Math.max(0, Math.min(VMAX, this.v + a * dt));
    if (this.v === 0 && this.emergency && this.lever <= 0) {
      /* stojí na nouzovou brzdu */
    }
    const ds = this.v * dt;
    this.s += ds;
    this.dist += ds;
    // přejezd na další úsek
    while (this.s > this.edge.len) {
      const n = this.g.nodes.get(this.edge.to)!;
      this.passStop(n);
      const nx = this.nextEdge(n);
      if (!nx) {
        // konec koleje v datech = konečná se smyčkou
        this.s = this.edge.len;
        this.v = 0;
        this.status = "terminus";
        break;
      }
      this.s -= this.edge.len;
      this.back = [this.edge, ...this.back].slice(0, 3);
      this.edge = nx;
      this.overSwitch.clear();
      if (this.path && !this.path.includes(nx.to) && this.destKey) this.setDest(this.destKey);
    }
    if (this.status === "terminus" && this.s < this.edge.len - 0.5) this.status = "drive";
    // za označníkem: projetá zastávka?
    if (this.stop.key === this.edge.from && this.s > 6 && !this.stop.served) {
      const n = this.g.nodes.get(this.stop.key);
      this.say("bad", `Projel jsi zastávku ${n?.name ?? ""}`, -10);
      this.stop.served = true;
    }
    if (this.stop.key !== this.edge.to && this.s > 6) this.stop = { key: this.edge.to, opened: null, served: false, doorsAt: 0 };
    this.rules(dt);
    this.collide(others);
  }

  private passStop(n: SimNode) {
    // nástupiště je i na konci úseku – obsluhu řeší stop.key
    void n;
  }

  private serve() {
    const n = this.g.nodes.get(this.stop.key);
    this.stop.served = true;
    this.served++;
    const off = this.stopOffset() ?? 0;
    const out = Math.min(this.passengers, Math.round(rand(0, this.passengers * 0.4)));
    const h = new Date().getHours();
    const peak = (h >= 6 && h <= 9) || (h >= 14 && h <= 18);
    const inn = Math.round(rand(0, peak ? 14 : 6));
    this.passengers = Math.min(180, this.passengers - out + inn);
    const precise = Math.abs(off) < 2.5;
    this.say("good", `${n?.name ?? "Zastávka"}: vystoupilo ${out}, nastoupilo ${inn}${precise ? " · přesně u označníku" : ""}`, precise ? 4 : 2);
    if (this.destKey && this.stop.key === this.destKey) this.say("good", "Jsi v cíli – výborně!", 10);
  }

  /** vzdálenost čela od označníku zastávky, ke které vůz jede / u které stojí (m, + = za ním) */
  private stopOffset(): number | null {
    if (this.stop.key === this.edge.to) return this.s - this.edge.len;
    if (this.stop.key === this.edge.from) return this.s;
    return null;
  }

  private nextEdge(n: SimNode): Edge | null {
    if (!n.out.length) return null;
    if (n.out.length === 1) return n.out[0];
    const c = this.choice.get(n.key);
    const chosen = c !== undefined ? n.out.find((e) => e.id === c) : undefined;
    return chosen ?? this.recommended(n) ?? n.branches.reduce((p, q) => (Math.abs(q.turn) < Math.abs(p.turn) ? q : p)).edge;
  }
  private recommended(n: SimNode): Edge | undefined {
    if (!this.path) return undefined;
    const i = this.path.indexOf(n.key);
    if (i < 0 || i === this.path.length - 1) return undefined;
    return n.out.find((e) => e.to === this.path![i + 1]);
  }

  /** nejvyšší dovolená rychlost v místě s (m/s) a důvod omezení */
  private limitAt(e: Edge, s: number, from: SimNode | undefined): { v: number; why: "oblouk" | "výhybka" | "" } {
    let v = CITY_MAX, why: "oblouk" | "výhybka" | "" = "";
    // celý vůz musí obloukem projet: od čela po konec vozu
    for (let i = 0; i < e.xy.length; i++) {
      const c = e.cum[i];
      if (c < s - this.veh.length || c > s + 2) continue;
      if (e.curve[i] < v) (v = e.curve[i]), (why = "oblouk");
    }
    const br = from?.branches.find((b) => b.edge === e);
    if (br) for (const w of br.switches) if (s > w - 3 && s < w + this.veh.length) if (SWITCH_MAX < v) (v = SWITCH_MAX), (why = "výhybka");
    return { v, why };
  }

  private rules(dt: number) {
    const from = this.g.nodes.get(this.edge.from);
    const lim = this.limitAt(this.edge, this.s, from).v;
    // rychlost: tolerance 5 km/h
    if (this.v > lim + 5 / 3.6) {
      this.speeding += dt;
      if (this.speeding > 1) {
        this.speeding = 0;
        this.score = Math.max(0, this.score - 1);
        this.hint("speed", `Moc rychle: ${Math.round(this.v * 3.6)} km/h, dovoleno ${Math.round(lim * 3.6)}`, 6000, "bad");
      }
    } else this.speeding = 0;
    // vykolejení v oblouku / na výhybce
    if (lim < 35 / 3.6 && this.v > Math.max(lim * 1.7, lim + 16 / 3.6)) {
      this.status = "derailed";
      this.v = 0;
      this.say("bad", "Vykolejení! Do oblouku a přes výhybku jezdi pomalu.", -30);
    }
    // výhybka projetá rychle
    const br = from?.branches.find((b) => b.edge === this.edge);
    if (br)
      for (const w of br.switches) {
        const k = `${from!.key}|${w}`;
        if (this.s > w && !this.overSwitch.has(k)) {
          this.overSwitch.add(k);
          if (this.v > SWITCH_MAX + 5 / 3.6) this.say("bad", `Výhybku jsi projel ${Math.round(this.v * 3.6)} km/h (max 15)`, -3);
        }
      }
  }

  /** úseky před vozem (aktuální od čela + další podle výhybek), do vzdálenosti max */
  private aheadPath(max: number): { e: Edge; from: number; to: number; base: number }[] {
    const out: { e: Edge; from: number; to: number; base: number }[] = [];
    let e: Edge | null = this.edge, s0 = this.s, base = 0;
    while (e && base < max) {
      const to = Math.min(e.len, s0 + (max - base));
      out.push({ e, from: s0, to, base: base - s0 });
      base += e.len - s0;
      const n = this.g.nodes.get(e.to);
      e = n ? this.nextEdge(n) : null;
      s0 = 0;
    }
    return out;
  }

  private collide(others: Other[]) {
    // vzorky koleje před vozem
    const pts: { x: number; y: number; d: number; h: number }[] = [];
    for (const p of this.aheadPath(220))
      for (let s = p.from; s <= p.to; s += 2) {
        const [x, y] = at(p.e, s);
        pts.push({ x, y, d: p.base + s, h: headingAt(p.e, s) });
      }
    let gap: number | null = null;
    const [fx, fy] = at(this.edge, this.s);
    for (const o of others) {
      if (Math.hypot(o.x - fx, o.y - fy) > 260) continue;
      const br = (o.heading * Math.PI) / 180;
      // zadní konec vozu před tebou (~30 m za jeho čelem)
      for (const k of [0, 15, 30]) {
        const x = o.x - Math.sin(br) * k, y = o.y - Math.cos(br) * k;
        for (const p of pts) {
          if (Math.abs(p.x - x) > 2.5 || Math.abs(p.y - y) > 2.5) continue;
          if (Math.hypot(p.x - x, p.y - y) > 2.4 || Math.abs(angle(p.h - o.heading)) > 50) continue;
          if (p.d > 0.5 && (gap === null || p.d < gap)) gap = p.d;
          break;
        }
      }
    }
    this.gapAhead = gap;
    if (gap !== null && gap < 1.5 && this.v > 0.5) {
      const hit = this.v;
      this.v = 0;
      this.lever = Math.min(this.lever, 0);
      this.say("bad", `Náraz do vozu před tebou (${Math.round(hit * 3.6)} km/h)!`, hit > 3 ? -30 : -15);
    }
  }

  // ---- hlášky ------------------------------------------------------------------------------
  private say(kind: SimEventKind, text: string, points: number) {
    this.score = Math.max(0, Math.min(999, this.score + points));
    this.events.push({ id: ++this.eventId, kind, text, points, at: this.t });
    if (this.events.length > 30) this.events.shift();
  }
  private hint(key: string, text: string, every = 4000, kind: SimEventKind = "info") {
    const last = this.cool.get(key) ?? -1e9;
    if (this.t * 1000 - last < every) return;
    this.cool.set(key, this.t * 1000);
    this.say(kind, text, 0);
  }

  // ---- výstupy ------------------------------------------------------------------------------
  snapshot(): SimSnapshot {
    const from = this.g.nodes.get(this.edge.from);
    const lim = this.limitAt(this.edge, this.s, from);
    // nejbližší nižší omezení do 250 m (podle toho, jak prudce by se muselo brzdit)
    let ahead: SimSnapshot["ahead"] = null, worst = 0;
    for (const p of this.aheadPath(250)) {
      const fn = this.g.nodes.get(p.e.from);
      for (let s = Math.max(p.from + 4, 0); s <= p.to; s += 4) {
        const l = this.limitAt(p.e, s, fn);
        const d = p.base + s;
        if (l.v >= lim.v - 0.3 || !l.why) continue;
        const need = (this.v * this.v - l.v * l.v) / (2 * Math.max(d, 1));
        const score = Math.max(need, 0.001 / d);
        if (score > worst) {
          worst = score;
          ahead = { dist: d, limit: l.v, why: l.why };
        }
      }
    }
    // další zastávka
    const toNode = this.g.nodes.get(this.edge.to);
    const nextStop = toNode ? { name: toNode.name || "zastávka", dist: this.edge.len - this.s } : null;
    // rozvětvení před vozem: za nástupištěm, ke kterému jede, nebo za tím, které právě opustil
    let junction: SimSnapshot["junction"] = null;
    const mk = (n: SimNode, dist: number, sNow: number | null): SimSnapshot["junction"] => {
      const cur = sNow === null ? this.nextEdge(n) : this.edge;
      const rec = this.recommended(n);
      const branches = n.branches
        .filter((b) => sNow === null || b.edge === this.edge || (n.prefix.get(`${this.edge.id}-${b.edge.id}`) ?? 0) > sNow + 3)
        .map((b) => ({ edgeId: b.edge.id, dir: turnLabel(b.turn), turn: b.turn, to: this.g.nodes.get(b.edge.to)?.name || "?", recommended: rec?.id === b.edge.id, chosen: cur?.id === b.edge.id }));
      // stejný název (jiná nástupiště téže zastávky) – doplň, kam kolej vede dál
      for (const b of branches)
        if (branches.filter((o) => o.to === b.to).length > 1) {
          const e = this.g.edges[b.edgeId];
          const after = [...new Set((this.g.nodes.get(e.to)?.out ?? []).map((x) => this.g.nodes.get(x.to)?.name).filter(Boolean))];
          if (after.length) b.to += ` → ${after.slice(0, 2).join(" / ")}`;
        }
      return branches.length > 1 ? { node: n.key, dist, branches } : null;
    };
    if (from && from.branches.length && this.s < from.decide + 2) junction = mk(from, Math.max(0, from.decide - this.s), this.s);
    if (!junction && toNode && toNode.branches.length && this.edge.len - this.s < 300) junction = mk(toNode, this.edge.len - this.s + toNode.decide, null);
    let destDist: number | null = null;
    if (this.path && this.destKey) {
      const i = this.path.indexOf(this.edge.to);
      if (i >= 0) {
        destDist = this.edge.len - this.s;
        for (let k = i; k < this.path.length - 1; k++) {
          const e = this.g.nodes.get(this.path[k])?.out.find((x) => x.to === this.path![k + 1]);
          destDist += e ? e.len : 300;
        }
      }
    }
    return {
      speed: this.v,
      limit: lim.v,
      ahead,
      lever: this.lever,
      emergency: this.emergency,
      doors: this.doors,
      nextStop,
      junction,
      gap: this.gapAhead,
      score: Math.round(this.score),
      events: this.events.slice(-6),
      status: this.status,
      passengers: this.passengers,
      served: this.served,
      km: this.dist / 1000,
      dest: this.destKey ? { name: this.g.nodes.get(this.destKey)?.name ?? "", dist: destDist } : null,
      atStop: this.stopOffset(),
      stopDone: this.stop.served,
    };
  }

  /** snímek pro 3D model vozu (stejný tvar jako živé vozy) */
  frame(line: string): MotionFrame {
    const nxtNode = this.g.nodes.get(this.edge.to);
    const nxt = nxtNode ? this.nextEdge(nxtNode) : null;
    const parts = [...this.back].reverse().concat([this.edge], nxt ? [nxt] : []);
    const key = parts.map((e) => e.id).join(",");
    if (key !== this.trackKey) {
      this.trackKey = key;
      const xy: XY[] = [];
      const cum: number[] = [];
      const stops: PreparedTrack["stops"] = [];
      let off = 0;
      for (const e of parts) {
        if (e === this.edge) this.trackOff = off;
        const start = xy.length ? 1 : 0;
        if (!xy.length) stops.push({ d: 0, t: 0, id: e.from });
        for (let i = start; i < e.xy.length; i++) {
          xy.push(e.xy[i]);
          cum.push(off + e.cum[i]);
        }
        off += e.len;
        stops.push({ d: off, t: 0, id: e.to });
      }
      this.track = { at0: [], xy, cum, stops, lat0: LAT0, lon0: LON0, kx: KX };
    }
    const [x, y] = at(this.edge, this.s);
    const p = toLatLon(x, y);
    const bearing = headingAt(this.edge, this.s);
    const v: StreamVehicle = {
      id: SIM_ID,
      line,
      mode: "tram",
      lat: p.lat,
      lon: p.lon,
      bearing,
      delayMin: 0,
      lastU: null,
      finalU: null,
      lowFloor: this.veh.lowFloor,
      inactive: false,
      updated: Date.now(),
      fleet: this.veh.fleet,
    };
    return { id: SIM_ID, v, lat: p.lat, lon: p.lon, bearing, track: this.track, s: this.trackOff + this.s, sim: { doors: this.doors, v: this.v } };
  }

  /** čelo vozu v místních souřadnicích */
  position(): XY {
    return at(this.edge, this.s);
  }
}

export { toXY };
