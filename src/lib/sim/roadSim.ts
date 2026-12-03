/**
 * Simulátor řidiče autobusu a trolejbusu: vůz se řídí volantem (posuvník, klávesy nebo
 * naklánění telefonu), jede volně po rovině – trasa linky (tvar úseku mezi zastávkami po silnici)
 * slouží jako osa jízdního pruhu, podle ní se hlídá, jestli držíš pruh, a podle toho, kam
 * na křižovatce zatočíš, se vybere další úsek.
 *
 * • autobus: drž se vpravo od osy (v pruhu), daleko mimo trasu = „mimo trasu“ a návrat,
 * • trolejbus: sběrače dosáhnou jen ~4,5 m od trolejí – dál spadnou a musí se znovu nasadit,
 * • zastávky, dveře, rychlost, odstup a hodnocení jako u šaliny.
 */
import type { StreamVehicle } from "../liveVehicles";
import type { MotionFrame, PreparedTrack } from "../map/liveMotion";
import { at, CITY_MAX, headingAt, KX, LAT0, LON0, route, toLatLon, turnaround, turnLabel, type Edge, type SimNode, type TrackGraph, type XY } from "./trackGraph";
import { SIM_ID, type SimEvent, type SimEventKind, type SimSnapshot, type SimVehicle } from "./tramSim";

const VMAX = 70 / 3.6;
/** rozvor (m) a největší natočení kol (rad) */
const WHEELBASE = 6;
const MAX_WHEEL = 0.62;
/** kde je střed pravého jízdního pruhu od osy trasy (m, + vpravo) */
const LANE = 1.8;
/** trolejbus: dosah sběračů od trolejí (troleje jsou nad pruhem) */
const WIRE_REACH = 4.5;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const angle = (a: number) => ((a + 540) % 360) - 180;

interface Other {
  x: number;
  y: number;
  heading: number;
}

/** průmět bodu na hranu: poloha (m), odchylka (m, + vpravo od směru jízdy) */
function project(e: Edge, x: number, y: number, near?: number): { s: number; off: number; d: number } {
  let best = { s: 0, off: 0, d: Infinity };
  for (let i = 1; i < e.xy.length; i++) {
    if (near !== undefined && (e.cum[i] < near - 60 || e.cum[i - 1] > near + 60)) continue;
    const [ax, ay] = e.xy[i - 1], [bx, by] = e.xy[i];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const px = ax + u * dx, py = ay + u * dy;
    const d = Math.hypot(x - px, y - py);
    if (d < best.d) {
      const l = Math.sqrt(l2) || 1;
      // vpravo od směru (dx, dy) je (dy, −dx)
      const side = ((x - px) * dy - (y - py) * dx) / l;
      best = { s: e.cum[i - 1] + u * l, off: side, d };
    }
  }
  return best;
}

export class RoadSim {
  readonly g: TrackGraph;
  readonly veh: SimVehicle;
  readonly trolley: boolean;
  /** čelo vozu (m) a směr (° od severu) */
  x = 0;
  y = 0;
  heading = 0;
  v = 0;
  lever = 0;
  steer = 0;
  /** požadované natočení volantu (posuvník / klávesy / telefon) – volant se k němu natáčí plynule */
  private steerWant = 0;
  emergency = false;
  doors = false;
  status: SimSnapshot["status"] = "drive";
  score = 100;
  events: SimEvent[] = [];
  passengers = 0;
  served = 0;
  dist = 0;
  t = 0;
  edge: Edge;
  s = 0;
  off = 0;
  private destKey: string | null = null;
  private path: string[] | null = null;
  private stop: { key: string; opened: number | null; served: boolean } = { key: "", opened: null, served: false };
  /** stopa čela vozu (pro články kloubového vozu) */
  private trail: XY[] = [];
  private cool = new Map<string, number>();
  private eventId = 0;
  private gapAhead: number | null = null;
  private laneTime = 0;
  private curveTime = 0;

  constructor(g: TrackGraph, startKey: string, veh: SimVehicle, destKey: string | null = null) {
    this.g = g;
    this.veh = veh;
    this.trolley = veh.mode === "trolleybus";
    const n = g.nodes.get(startKey);
    if (!n || !n.out.length) throw new Error("Z této zastávky nevede trasa dál");
    this.destKey = destKey;
    this.path = destKey ? route(g, startKey, destKey) : null;
    this.edge = this.pick(n);
    this.place(this.edge, 0, LANE);
    this.stop = { key: n.key, opened: 0, served: true };
    this.doors = true;
    this.passengers = Math.round(rand(4, 25));
    this.say("info", `Stojíš v zastávce ${n.name || "?"}. Zavři dveře, rozjeď se a zatáčej volantem.`, 0);
  }

  /** postav vůz na hranu do místa s, odsazený o off (m vpravo) a natočený po směru */
  private place(e: Edge, s: number, off: number) {
    const [x, y] = at(e, s);
    const h = headingAt(e, s);
    const r = (h * Math.PI) / 180;
    // vpravo od směru jízdy (sever = 0°): (cos h, −sin h)
    this.x = x + Math.cos(r) * off;
    this.y = y - Math.sin(r) * off;
    this.heading = h;
    this.edge = e;
    this.s = s;
    this.off = off;
    // stopa za vozem rovně dozadu (kloubový vůz stojí rovně)
    this.trail = [];
    for (let k = 40; k > 0; k -= 1) this.trail.push([this.x - Math.sin(r) * k, this.y - Math.cos(r) * k]);
    this.trail.push([this.x, this.y]);
  }

  private pick(n: SimNode): Edge {
    if (n.out.length === 1) return n.out[0];
    if (this.path) {
      const i = this.path.indexOf(n.key);
      const e = i >= 0 ? n.out.find((x) => x.to === this.path![i + 1]) : undefined;
      if (e) return e;
    }
    return n.branches.length ? n.branches.reduce((p, q) => (Math.abs(q.turn) < Math.abs(p.turn) ? q : p)).edge : n.out[0];
  }
  private recommended(n: SimNode): Edge | undefined {
    if (!this.path) return undefined;
    const i = this.path.indexOf(n.key);
    return i >= 0 ? n.out.find((e) => e.to === this.path![i + 1]) : undefined;
  }

  // ---- ovládání ----------------------------------------------------------------------------
  setLever(x: number) {
    this.lever = Math.max(-1, Math.min(1, x));
    if (this.lever > 0.05 && this.emergency && this.v < 0.1) this.emergency = false;
  }
  /** volant −1 (doleva) … 1 (doprava) */
  setSteer(x: number) {
    this.steerWant = Math.max(-1, Math.min(1, x));
  }
  setEmergency(on: boolean) {
    if (on && !this.emergency && this.v > 2 && !(this.gapAhead !== null && this.gapAhead < 30)) this.say("bad", "Prudké brzdění bez důvodu – cestující padají", -3);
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
      const o = this.stopOffset();
      if (o !== null && o > -16 && o < 6) {
        if (this.stop.opened === null) this.stop.opened = this.t;
      } else this.say("bad", "Dveře otevřené mimo zastávku", -5);
    } else if (this.stop.opened !== null && !this.stop.served) {
      if (this.t - this.stop.opened >= 5) this.serve();
      else this.hint("short", "Moc krátce – cestující nestihli nastoupit");
    }
    return this.doors;
  }
  /** u autobusu se směr volí volantem – tlačítko jen připomene doporučení */
  choose(_node: string, _edge: number) {
    void _node;
    void _edge;
  }
  /** konečná: otočit (přejet na zastávku v opačném směru) */
  turnaround(): boolean {
    const n = this.g.nodes.get(this.edge.to);
    if (!n) return false;
    const t = turnaround(this.g, n.key, headingAt(this.edge, this.edge.len));
    if (!t) return false;
    this.place(this.pick(t), 0, LANE);
    this.v = 0;
    this.status = "drive";
    this.stop = { key: t.key, opened: null, served: false };
    if (this.destKey) this.path = route(this.g, t.key, this.destKey);
    this.say("info", `Otočil ses – stojíš v zastávce ${t.name || ""}. Otevři dveře.`, 0);
    return true;
  }
  /** zpět do pruhu (po vyjetí z trasy) / nasadit sběrače (trolejbus) */
  rerail() {
    if (this.status === "dewired") this.say("info", "Sběrače nasazené zpět na troleje", 0);
    this.place(this.edge, Math.max(0, this.s), LANE);
    this.v = 0;
    this.lever = 0;
    this.steer = this.steerWant = 0;
    this.status = "drive";
  }

  // ---- krok ---------------------------------------------------------------------------------
  step(dt: number, others: Other[]) {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.5);
    while (dt > 0.06) {
      this.tick(0.05, others);
      dt -= 0.05;
    }
    this.tick(dt, others);
  }

  private tick(dt: number, others: Other[]) {
    this.t += dt;
    // volant se natáčí plynule (posilovač řízení)
    this.steer += Math.max(-dt * 2.2, Math.min(dt * 2.2, this.steerWant - this.steer));
    if (this.status === "offroad") {
      this.v = 0;
      return;
    }
    let a = 0;
    // trolejbus se spadlými sběrači nemá proud – jen dobrzdí
    const power = this.status !== "dewired" && !this.doors;
    if (this.emergency) a = -3.5;
    else if (this.lever > 0.05 && power) a = this.veh.acc * this.lever * Math.min(1, 7 / Math.max(this.v, 0.1));
    else if (this.lever < -0.05) a = 2 * this.lever;
    if (this.doors && this.lever > 0.05) this.hint("doorsLock", "Zavři dveře – s otevřenými se nerozjedeš");
    if (this.status === "dewired" && this.lever > 0.05) this.hint("wires", "Bez sběračů na trolejích nejede proud");
    if (this.v > 0) a -= 0.06 + 0.0007 * this.v * this.v;
    if (this.doors) a = Math.min(a, -2);
    this.v = Math.max(0, Math.min(VMAX, this.v + a * dt));
    // jízdní model kola: natočení kol → zakřivení dráhy
    const wheel = this.steer * MAX_WHEEL * (1 - Math.min(0.5, this.v / 30));
    const yawRate = (this.v / WHEELBASE) * Math.tan(wheel);
    this.heading = (this.heading + (yawRate * dt * 180) / Math.PI + 360) % 360;
    const r = (this.heading * Math.PI) / 180;
    const ds = this.v * dt;
    this.x += Math.sin(r) * ds;
    this.y += Math.cos(r) * ds;
    this.dist += ds;
    const last = this.trail[this.trail.length - 1];
    if (Math.hypot(this.x - last[0], this.y - last[1]) > 0.5) {
      this.trail.push([this.x, this.y]);
      if (this.trail.length > 160) this.trail.splice(0, this.trail.length - 160);
    } else this.trail[this.trail.length - 1] = [this.x, this.y];
    this.follow();
    this.rules(dt, Math.abs(yawRate) * this.v);
    this.collide(others);
  }

  /** podle polohy vozu: kde na trase je, a na rozvětvení – kterou větví jede */
  private follow() {
    let p = project(this.edge, this.x, this.y, this.s);
    if (p.s >= this.edge.len - 0.5 && this.v > 0) {
      const n = this.g.nodes.get(this.edge.to)!;
      if (!n.out.length) {
        if (this.status === "drive") this.status = "terminus";
      } else {
        this.passStop();
        // nejbližší pokračování (u rozvětvení rozhodne, kam vůz opravdu zatáčí)
        let best = n.out[0], bp = project(best, this.x, this.y, 0);
        for (const e of n.out.slice(1)) {
          const q = project(e, this.x, this.y, 0);
          if (q.d < bp.d) (best = e), (bp = q);
        }
        this.edge = best;
        p = bp;
      }
    }
    // na společném začátku větví: přepni na tu, ke které má vůz blíž
    const from = this.g.nodes.get(this.edge.from);
    if (from && from.out.length > 1 && p.s < from.decide + 60) {
      for (const e of from.out) {
        if (e === this.edge) continue;
        const q = project(e, this.x, this.y, p.s);
        if (q.d + 1.2 < p.d) {
          this.edge = e;
          p = q;
        }
      }
    }
    this.s = p.s;
    this.off = p.off;
    if (this.status === "terminus" && this.s < this.edge.len - 2) this.status = "drive";
    // projetá zastávka / další zastávka
    if (this.stop.key === this.edge.from && this.s > 8 && !this.stop.served) {
      this.say("bad", `Projel jsi zastávku ${this.g.nodes.get(this.stop.key)?.name ?? ""}`, -10);
      this.stop.served = true;
    }
    if (this.stop.key !== this.edge.to && this.s > 8) this.stop = { key: this.edge.to, opened: null, served: false };
    if (this.destKey && this.path && !this.path.includes(this.edge.to)) this.path = route(this.g, this.edge.from, this.destKey);
  }

  private passStop() {
    /* obsluhu zastávky řeší stop.key */
  }

  private serve() {
    const n = this.g.nodes.get(this.stop.key);
    this.stop.served = true;
    this.served++;
    const o = this.stopOffset() ?? 0;
    const out = Math.min(this.passengers, Math.round(rand(0, this.passengers * 0.4)));
    const h = new Date().getHours();
    const inn = Math.round(rand(0, (h >= 6 && h <= 9) || (h >= 14 && h <= 18) ? 12 : 5));
    this.passengers = Math.min(140, this.passengers - out + inn);
    const precise = Math.abs(o) < 3 && Math.abs(this.off - LANE) < 1.6;
    this.say("good", `${n?.name ?? "Zastávka"}: vystoupilo ${out}, nastoupilo ${inn}${precise ? " · pěkně u nástupiště" : ""}`, precise ? 4 : 2);
    if (this.destKey && this.stop.key === this.destKey) this.say("good", "Jsi v cíli – výborně!", 10);
  }

  private stopOffset(): number | null {
    if (this.stop.key === this.edge.to) return this.s - this.edge.len;
    if (this.stop.key === this.edge.from) return this.s;
    return null;
  }

  private limitAt(e: Edge, s: number): number {
    let v = CITY_MAX;
    for (let i = 0; i < e.xy.length; i++) {
      const c = e.cum[i];
      if (c < s - 4 || c > s + 4) continue;
      v = Math.min(v, e.curve[i]);
    }
    return v;
  }

  private rules(dt: number, latAcc: number) {
    const lim = this.limitAt(this.edge, this.s);
    if (this.v > Math.max(lim, CITY_MAX) + 5 / 3.6) {
      this.hint("speed", `Moc rychle: ${Math.round(this.v * 3.6)} km/h, ve městě 50`, 5000, "bad", -1);
    }
    // zatáčka moc rychle: cestující padají (boční zrychlení)
    if (latAcc > 2.2) {
      this.curveTime += dt;
      if (this.curveTime > 0.6) {
        this.curveTime = 0;
        this.hint("curve", "Do zatáčky moc rychle – cestující padají", 3000, "bad", -2);
      }
    } else this.curveTime = 0;
    // pruh / troleje
    if (this.trolley) {
      if (Math.abs(this.off - LANE) > WIRE_REACH && this.status === "drive") {
        this.status = "dewired";
        this.say("bad", "Sběrače spadly z trolejí! Zastav a nasaď je zpět.", -8);
      }
    } else if (this.v > 1) {
      const out = this.off < LANE - 2.6 || this.off > LANE + 3.2;
      if (out) {
        this.laneTime += dt;
        if (this.laneTime > 1.5) {
          this.laneTime = 0;
          this.hint("lane", this.off < LANE ? "Jedeš do protisměru – drž se vpravo" : "Vyjíždíš z pruhu", 3000, "bad", -1);
        }
      } else this.laneTime = 0;
    }
    if (Math.abs(this.off) > 16 && this.status !== "offroad") {
      this.status = "offroad";
      this.v = 0;
      this.say("bad", "Sjel jsi z trasy linky – vrať se do pruhu", -10);
    }
  }

  private aheadPath(max: number): { e: Edge; from: number; to: number; base: number }[] {
    const out: { e: Edge; from: number; to: number; base: number }[] = [];
    let e: Edge | null = this.edge, s0 = this.s, base = 0;
    while (e && base < max) {
      out.push({ e, from: s0, to: Math.min(e.len, s0 + (max - base)), base: base - s0 });
      base += e.len - s0;
      const n = this.g.nodes.get(e.to);
      e = n && n.out.length ? this.pick(n) : null;
      s0 = 0;
    }
    return out;
  }

  private collide(others: Other[]) {
    let gap: number | null = null;
    const r = (this.heading * Math.PI) / 180;
    const fx = Math.sin(r), fy = Math.cos(r);
    for (const o of others) {
      const dx = o.x - this.x, dy = o.y - this.y;
      if (Math.abs(dx) > 120 || Math.abs(dy) > 120) continue;
      if (Math.abs(angle(o.heading - this.heading)) > 50) continue;
      // zadní konec vozu před tebou (~12 m za jeho čelem), v ose tvého vozu
      const br = (o.heading * Math.PI) / 180;
      const rx = o.x - Math.sin(br) * 12 - this.x, ry = o.y - Math.cos(br) * 12 - this.y;
      const along = rx * fx + ry * fy, side = rx * fy - ry * fx;
      if (along > 0.5 && Math.abs(side) < 2 && (gap === null || along < gap)) gap = along;
    }
    this.gapAhead = gap;
    if (gap !== null && gap < 1.5 && this.v > 0.5) {
      const hit = this.v;
      this.v = 0;
      this.say("bad", `Náraz do vozu před tebou (${Math.round(hit * 3.6)} km/h)!`, hit > 3 ? -30 : -15);
    }
  }

  private say(kind: SimEventKind, text: string, points: number) {
    this.score = Math.max(0, Math.min(999, this.score + points));
    this.events.push({ id: ++this.eventId, kind, text, points, at: this.t });
    if (this.events.length > 30) this.events.shift();
  }
  private hint(key: string, text: string, every = 4000, kind: SimEventKind = "info", points = 0) {
    const last = this.cool.get(key) ?? -1e9;
    if (this.t * 1000 - last < every) return;
    this.cool.set(key, this.t * 1000);
    this.say(kind, text, points);
  }

  // ---- výstupy ------------------------------------------------------------------------------
  snapshot(): SimSnapshot {
    const lim = this.limitAt(this.edge, this.s);
    // nejbližší ostrá zatáčka před vozem
    let ahead: SimSnapshot["ahead"] = null, worst = 0;
    for (const p of this.aheadPath(200))
      for (let s = p.from + 4; s <= p.to; s += 4) {
        const l = this.limitAt(p.e, s);
        if (l >= CITY_MAX - 0.3) continue;
        const d = p.base + s;
        const need = (this.v * this.v - l * l) / (2 * Math.max(d, 1)) + 0.001 / d;
        if (need > worst) {
          worst = need;
          ahead = { dist: d, limit: l, why: "oblouk" };
        }
      }
    const toNode = this.g.nodes.get(this.edge.to);
    // rozvětvení: navigace „odboč vlevo / vpravo“ (jede se tam, kam zatočíš)
    let junction: SimSnapshot["junction"] = null;
    const mk = (n: SimNode, dist: number): SimSnapshot["junction"] => {
      const rec = this.recommended(n);
      const branches = n.branches.map((b) => ({ edgeId: b.edge.id, dir: turnLabel(b.turn), turn: b.turn, to: this.g.nodes.get(b.edge.to)?.name || "?", recommended: rec?.id === b.edge.id, chosen: this.edge.id === b.edge.id }));
      return branches.length > 1 ? { node: n.key, dist, branches } : null;
    };
    const from = this.g.nodes.get(this.edge.from);
    if (from && from.branches.length > 1 && this.s < from.decide + 2) junction = mk(from, Math.max(0, from.decide - this.s));
    if (!junction && toNode && toNode.branches.length > 1 && this.edge.len - this.s < 250) junction = mk(toNode, this.edge.len - this.s + toNode.decide);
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
      limit: lim,
      ahead,
      lever: this.lever,
      emergency: this.emergency,
      doors: this.doors,
      nextStop: toNode ? { name: toNode.name || "zastávka", dist: this.edge.len - this.s } : null,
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
      steer: this.steer,
      offset: this.off,
    };
  }

  frame(line: string): MotionFrame {
    // trasa pro 3D = stopa čela vozu (kloubový vůz jde svou skutečnou dráhou)
    const xy = this.trail.slice();
    const cum = [0];
    for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
    const end = cum[cum.length - 1];
    const stops: PreparedTrack["stops"] = [];
    if (this.stop.key === this.edge.to) stops.push({ d: end + (this.edge.len - this.s), t: 0, id: this.stop.key });
    else if (this.stop.key === this.edge.from) stops.push({ d: end - this.s, t: 0, id: this.stop.key });
    const track: PreparedTrack = { at0: [], xy, cum, stops, lat0: LAT0, lon0: LON0, kx: KX };
    const p = toLatLon(this.x, this.y);
    const v: StreamVehicle = {
      id: SIM_ID,
      line,
      mode: this.veh.mode === "trolleybus" ? "trolleybus" : "bus",
      lat: p.lat,
      lon: p.lon,
      bearing: this.heading,
      delayMin: 0,
      lastU: null,
      finalU: null,
      lowFloor: this.veh.lowFloor,
      inactive: false,
      updated: Date.now(),
      fleet: this.veh.fleet,
    };
    return { id: SIM_ID, v, lat: p.lat, lon: p.lon, bearing: this.heading, track, s: end - 2, sim: { doors: this.doors, v: this.v, free: true } };
  }
}
