"use client";

/**
 * 3D vozy MHD a simulace cestujících pro režim 3D mapy (three.js jako vlastní vrstva MapLibre).
 *
 * • Tvary vozů jsou poskládané z jednoduchých těles v barvách DPMB: článková šalina (každý
 *   článek sleduje oblouk koleje zvlášť), kloubový/sólo trolejbus s tyčemi sběrače, autobus.
 * • Na zastávkách: cestující čekají na nástupišti už při příjezdu, když vůz stojí, otevřou se
 *   dveře, lidé vystupují a odcházejí, čekající dojdou ke dveřím a nastoupí.
 *   Počty lidí jsou jen ilustrační (podle denní doby) – skutečná obsazenost veřejně není.
 */
import { fleetType } from "../fleet";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CustomLayerInterface, Map as MlMap } from "maplibre-gl";
import { pointAt, type MotionFrame, type PreparedTrack } from "./liveMotion";
import type { MapVariant } from "./style";
import { ANCHOR, OX, OY, U, fromLocal, toLocal } from "./local";
import { createCity, type City, type Obstacle } from "./city3d";

/** od jakého přiblížení se kreslí 3D vozy (níž zůstávají ikony) */
export const MIN_ZOOM_3D = 15;
/** do jaké vzdálenosti od středu mapy (m) se vozy a lidé simulují */
const RADIUS = 1100;

// ---- vzhled vozů -------------------------------------------------------------------------
const COL = {
  red: 0xc8102e,
  cream: 0xf3efe6,
  roof: 0xd9dde1,
  dark: 0x2a2e33,
  skirt: 0x3b3f45,
  black: 0x15171a,
  pole: 0x50555c,
  headlight: 0xfff6d8,
  tail: 0xff2a2a,
};

type Kind = "tram" | "trolleybus" | "bus";
interface Spec {
  /** typ vozu (klíč do cache tvarů) */
  type: string;
  kind: Kind;
  /** délky článků od čela (m) */
  sections: number[];
  gap: number;
  width: number;
  height: number;
  /** dveře: [článek, poloha od středu článku (m, + = dopředu)] */
  doors: [number, number][];
  /** vysokopodlažní vůz (T3, KT8, K3) – vyšší spodek a okna */
  highFloor?: boolean;
  /** obousměrný vůz – zkosená čela na obou koncích */
  twoWay?: boolean;
  /** článek se sběračem (šalina) */
  panto?: number;
}

/*
 * Typy vozů DPMB s rozměry z oficiálního přehledu vozového parku (dpmb.cz/nas-vozovy-park).
 * Typ podle evidenčního čísla vozu – řady čísel jsou z veřejné neoficiální evidence (bmhd.cz),
 * kde čísla neznáme jistě, pomůže příznak nízkopodlažnosti ze streamu.
 */
const TYPES: Record<string, Omit<Spec, "type">> = {
  // Škoda 13T „Drak“ 31,06 m – pět článků (tři na podvozcích, dva zavěšené)
  "13T": { kind: "tram", sections: [7.7, 4.2, 7.3, 4.2, 7.7], gap: 0.12, width: 2.46, height: 3.55, panto: 2, doors: [[0, 1.9], [1, 0], [2, 1.9], [2, -1.9], [3, 0], [4, -1.9]] },
  // Škoda 45T 31,0 m
  "45T": { kind: "tram", sections: [7.6, 4.3, 7.2, 4.3, 7.6], gap: 0.12, width: 2.5, height: 3.6, panto: 2, doors: [[0, 1.6], [1, 0], [2, 1.9], [2, -1.9], [3, 0], [4, -1.6]] },
  // ČKD Tatra KT8D5 31,24 m – obousměrná, tři články, vysoká podlaha (mimo nízkopodlažní střed)
  KT8: { kind: "tram", sections: [10.9, 9.2, 10.9], gap: 0.12, width: 2.48, height: 3.45, panto: 0, highFloor: true, twoWay: true, doors: [[0, 3.6], [0, -1.8], [1, 2.6], [1, -2.6], [2, 1.8], [2, -3.6]] },
  // Tatra K3R-N 29,35 m
  K3: { kind: "tram", sections: [10.4, 8.4, 10.4], gap: 0.12, width: 2.5, height: 3.35, panto: 0, highFloor: true, doors: [[0, 3.4], [0, -2.6], [1, 0], [2, 2.6], [2, -3.4]] },
  // Pragoimex VarioLF2R.E 23,7 m – dva články
  Vario2: { kind: "tram", sections: [11.7, 11.7], gap: 0.3, width: 2.48, height: 3.4, panto: 0, doors: [[0, 3.6], [0, -2.4], [1, 2.4], [1, -3.6]] },
  // Pragoimex EVO2 23,4 m – tři články
  EVO2: { kind: "tram", sections: [8.7, 6.0, 8.7], gap: 0.12, width: 2.55, height: 3.5, panto: 1, doors: [[0, 1.4], [1, 0], [2, -1.4]] },
  // Škoda 03T „Anitra“ 20,09 m
  "03T": { kind: "tram", sections: [7.7, 4.7, 7.7], gap: 0.12, width: 2.46, height: 3.4, panto: 1, doors: [[0, 1.6], [1, 0], [2, -1.6]] },
  // Tatra T3 / T6A5 ~15,1–15,6 m – jeden vůz
  T3: { kind: "tram", sections: [15.2], gap: 0, width: 2.5, height: 3.1, panto: 0, highFloor: true, twoWay: true, doors: [[0, 5.2], [0, 0], [0, -5.2]] },
  // kloubový trolejbus 18 m (Škoda 27Tr/31Tr) a sólo 12 m (26Tr, 32Tr, SOR TNS 12)
  TR18: { kind: "trolleybus", sections: [11.2, 6.9], gap: 0.5, width: 2.55, height: 3.35, doors: [[0, 4.3], [0, -0.7], [1, 0.5]] },
  TR12: { kind: "trolleybus", sections: [12], gap: 0, width: 2.55, height: 3.35, doors: [[0, 4.5], [0, -0.4], [0, -4.2]] },
  // kloubový autobus 18 m (Urbanway 18M, Urbino 18) a sólo 12 m
  BUS18: { kind: "bus", sections: [11.2, 6.8], gap: 0.5, width: 2.55, height: 3.15, doors: [[0, 4.3], [0, -0.7], [1, 0.5]] },
  BUS12: { kind: "bus", sections: [12], gap: 0, width: 2.55, height: 3.15, doors: [[0, 4.5], [0, -0.4], [0, -4.2]] },
};

function typeOf(f: MotionFrame): string {
  return fleetType(f.v.mode, f.v.fleet ?? f.id, f.v.lowFloor);
}

function specFor(f: MotionFrame): Spec {
  const type = typeOf(f);
  return { type, ...TYPES[type] };
}

/** krabice s barvou vrcholů; skupina materiálu: 0 karoserie, 1 sklo, 2 dveře, 3 světla */
function box(w: number, l: number, h: number, x: number, y: number, z: number, color: number, group = 0): { g: THREE.BufferGeometry; m: number } {
  const g = new THREE.BoxGeometry(w, l, h);
  g.translate(x, y, z + h / 2);
  paint(g, color);
  return { g, m: group };
}
/** pás karoserie jako vytažený boční profil – čela kopírují zkosení (fr vpředu, rr vzadu) */
function band(L: number, z0: number, z1: number, W: number, fr: (z: number) => number, rr: (z: number) => number, color: number, group = 0): { g: THREE.BufferGeometry; m: number } {
  const sh = new THREE.Shape();
  const steps = 4;
  const zs = Array.from({ length: steps + 1 }, (_, k) => z0 + ((z1 - z0) * k) / steps);
  sh.moveTo(-L / 2 + rr(z0), z0);
  for (const z of zs) sh.lineTo(L / 2 - fr(z), z);
  for (const z of [...zs].reverse()) sh.lineTo(-L / 2 + rr(z), z);
  const g = new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: false, steps: 1, curveSegments: 1 });
  // profil leží v rovině (y vpřed, z nahoru), tloušťka do šířky vozu (x)
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, -W / 2, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));
  paint(g, color);
  return { g, m: group };
}

function cyl(r: number, len: number, x: number, y: number, z: number, color: number, axis: "x" | "z" = "x"): { g: THREE.BufferGeometry; m: number } {
  const g = new THREE.CylinderGeometry(r, r, len, 12);
  if (axis === "x") g.rotateZ(Math.PI / 2);
  else g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  paint(g, color);
  return { g, m: 0 };
}
function paint(g: THREE.BufferGeometry, color: number) {
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) (a[i * 3] = c.r), (a[i * 3 + 1] = c.g), (a[i * 3 + 2] = c.b);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
}

/** výšky pásů karoserie a zkosení čela (šaliny skloněné čelní sklo a zaoblený nos, autobusy mírně) */
function profileOf(s: Spec) {
  const tram = s.kind === "tram", H = s.height;
  const floor = tram ? (s.highFloor ? 0.55 : 0.32) : 0.38;
  // spodní hrana oken ~1,2 m nad zemí (nízkopodlažní), u vysokopodlažních ~1,5 m
  const glassLo = tram ? (s.highFloor ? 1.5 : 1.2) : 1.2, glassHi = H - (tram ? 0.6 : 0.5);
  const rake = tram ? (s.highFloor ? 0.45 : 0.7) : 0.28;
  const nose = (z: number) => (z <= glassLo ? 0.1 * Math.max(0, 1 - (z - floor) / (glassLo - floor)) ** 2 : rake * Math.min(1, (z - glassLo) / (H - glassLo)) ** 1.6);
  return { floor, glassLo, glassHi, nose };
}

/**
 * Interiér jednoho článku (pro pohled řidiče / zevnitř): podlaha, stěny pod okny, otevřená okna
 * se sloupky, strop se světelnými pásy, u prvního článku kabina s pultem a rámem čelního skla.
 * Skupiny materiálů: 0 = obložení (barvy vrcholů), 1 = svítidla.
 */
function interiorGeometry(s: Spec, i: number): THREE.BufferGeometry {
  const L = s.sections[i], W = s.width, H = s.height;
  const first = i === 0, last = i === s.sections.length - 1;
  const tram = s.kind === "tram";
  const { floor, glassLo, glassHi } = profileOf(s);
  const P = { floor: 0x6b6f73, wall: 0xd8d4cb, ceil: 0xeeece6, pillar: 0x3c4045, dash: 0x2b2e31, panel: 0x4a4f55, accent: tram ? 0xc8102e : 0xd8a21c, seatCab: 0x23262a };
  const t = 0.05, ceil = H - 0.22;
  const parts: { g: THREE.BufferGeometry; m: number }[] = [];
  const front = first ? L / 2 - 0.1 : L / 2, rear = last ? -L / 2 + 0.1 : -L / 2;
  const len = front - rear, mid = (front + rear) / 2;
  parts.push(box(W - 0.1, len, t, 0, mid, floor - t, P.floor));
  parts.push(box(W, len, t, 0, mid, ceil, P.ceil));
  for (const sx of [-1, 1]) {
    // stěna pod okny a nad okny (u dveří vpravo jen rám)
    parts.push(box(t, len, glassLo - floor, sx * (W / 2 - 0.06), mid, floor, P.wall));
    parts.push(box(t, len, ceil - glassHi, sx * (W / 2 - 0.06), mid, glassHi, P.wall));
    parts.push(box(0.03, len, 0.05, sx * (W / 2 - 0.1), mid, glassLo - 0.02, P.accent));
    // sloupky mezi okny (jako na karoserii)
    const n = Math.max(2, Math.round(L / 1.8));
    for (let k = 1; k < n; k++) parts.push(box(t + 0.02, 0.12, glassHi - glassLo, sx * (W / 2 - 0.06), -L / 2 + (k * L) / n, glassLo, P.pillar));
    // úchyty / madla podél stropu
    parts.push(box(0.035, len, 0.035, sx * 0.5, mid, ceil - 0.3, 0xc9ccd0));
  }
  // svítidla: dva pásy ve stropě
  for (const sx of [-0.55, 0.55]) parts.push(box(0.16, len - 0.6, 0.02, sx, mid, ceil - 0.02, 0xffffff, 1));
  if (last) {
    // zadní stěna se zadním oknem
    parts.push(box(W, t, glassLo - floor, 0, rear, floor, P.wall));
    parts.push(box(W, t, ceil - glassHi, 0, rear, glassHi, P.wall));
    for (const sx of [-1, 1]) parts.push(box(0.25, t + 0.02, glassHi - glassLo, sx * (W / 2 - 0.15), rear, glassLo, P.pillar));
  }
  if (first) {
    const fy = front;
    // pod čelním sklem, A-sloupky a horní rám se slunečními clonami
    parts.push(box(W, t, glassLo - floor + 0.1, 0, fy, floor, P.dash));
    // čelní sklo je vysoké (horní rám až těsně pod stropem)
    const top = H - 0.32;
    for (const sx of [-1, 1]) parts.push(box(0.14, 0.12, top - glassLo + 0.1, sx * (W / 2 - 0.1), fy - 0.05, glassLo - 0.05, P.pillar));
    parts.push(box(W, 0.14, ceil - top + 0.02, 0, fy - 0.05, top, P.pillar));
    parts.push(box(0.5, 0.02, 0.13, tram ? 0 : -0.55, fy - 0.15, top - 0.14, 0x2a2d31));
    // přístrojová deska / řídicí pult – horní hrana kousek nad spodní hranou skla
    const dx = tram ? 0 : -0.3, dw = tram ? 1.7 : W - 0.25;
    parts.push(box(dw, 0.8, 0.45, dx, fy - 0.5, glassLo - 0.35, P.dash));
    parts.push(box(dw - 0.2, 0.45, 0.03, dx, fy - 0.62, glassLo + 0.1, P.panel));
    // displeje a kontrolky
    parts.push(box(0.36, 0.03, 0.18, dx - 0.3, fy - 0.85, glassLo + 0.1, 0x7fd0ff, 1));
    parts.push(box(0.22, 0.03, 0.12, dx + 0.32, fy - 0.85, glassLo + 0.1, 0x9bffb0, 1));
    const cabY = fy - 1.25;
    if (tram) {
      // pult s jízdní pákou vlevo od řidiče
      parts.push(box(0.35, 0.5, 0.75, -0.55, cabY + 0.35, floor, P.dash));
      const lever = new THREE.CylinderGeometry(0.025, 0.025, 0.25, 6);
      lever.rotateX(Math.PI / 2);
      lever.translate(-0.55, cabY + 0.4, floor + 0.88);
      paint(lever, 0x111111);
      parts.push({ g: lever, m: 0 });
    } else {
      // volant
      const wheel = new THREE.TorusGeometry(0.22, 0.025, 6, 20);
      wheel.rotateX(-0.45);
      wheel.translate(-0.55, fy - 1.0, glassLo + 0.02);
      paint(wheel, 0x111111);
      parts.push({ g: wheel, m: 0 });
      const col = new THREE.CylinderGeometry(0.035, 0.035, 0.5, 6);
      col.rotateX(0.65);
      col.translate(-0.55, fy - 0.85, glassLo - 0.2);
      paint(col, 0x111111);
      parts.push({ g: col, m: 0 });
    }
    // sedadlo řidiče a přepážka kabiny s okénkem
    parts.push(box(0.5, 0.5, 0.12, tram ? 0 : -0.55, cabY, floor + 0.45, P.seatCab));
    parts.push(box(0.5, 0.1, 0.65, tram ? 0 : -0.55, cabY - 0.25, floor + 0.55, P.seatCab));
    const py = fy - 2.15;
    if (tram) {
      parts.push(box(W - 0.1, 0.05, glassLo - floor, 0, py, floor, P.wall));
      parts.push(box(W - 0.1, 0.05, ceil - glassHi + 0.2, 0, py, glassHi - 0.2, P.wall));
      parts.push(box(0.6, 0.05, glassHi - glassLo, W / 2 - 0.35, py, glassLo, P.wall));
    } else {
      parts.push(box(1.0, 0.05, glassLo - floor + 0.2, -W / 2 + 0.55, py, floor, P.wall));
    }
  }
  // dveře vpravo: tmavé rámy
  for (const [sec, y] of s.doors)
    if (sec === i) {
      const dw = tram ? 1.3 : 1.2;
      parts.push(box(t + 0.03, dw, glassLo - floor, W / 2 - 0.06, y, floor, 0x5a636b));
      parts.push(box(t + 0.03, 0.06, glassHi - floor, W / 2 - 0.06, y, floor, P.pillar));
    }
  parts.sort((a, b) => a.m - b.m);
  const geos = parts.map((p) => (p.g.index ? p.g.toNonIndexed() : p.g));
  for (const g of geos) g.deleteAttribute("uv");
  const merged = mergeGeometries(geos, false)!;
  let nLit = 0;
  parts.forEach((p, k) => p.m === 1 && (nLit += geos[k].getAttribute("position").count));
  const total = merged.getAttribute("position").count;
  merged.addGroup(0, total - nLit, 0);
  merged.addGroup(total - nLit, nLit, 1);
  for (const g of geos) g.dispose();
  return merged;
}

/** jeden článek vozu: osa y dopředu, x doprava, z nahoru, střed článku v počátku */
function sectionGeometry(s: Spec, i: number): THREE.BufferGeometry {
  const L = s.sections[i], W = s.width, H = s.height;
  const first = i === 0, last = i === s.sections.length - 1;
  const tram = s.kind === "tram";
  const { floor, glassLo, glassHi, nose } = profileOf(s);
  const parts: { g: THREE.BufferGeometry; m: number }[] = [];
  const flat = () => 0;
  const fr = first ? nose : flat;
  const rr = last && (s.twoWay || tram) ? (z: number) => nose(z) * (s.twoWay ? 1 : 0.55) : flat;
  // spodek, okna (souvislé tmavé zasklení), pás nad okny, střecha
  parts.push(band(L, floor, glassLo, W, fr, rr, COL.red));
  parts.push(band(L, glassLo, glassHi, W - 0.03, fr, rr, COL.black, 1));
  parts.push(band(L, glassHi, H - 0.12, W, fr, rr, COL.cream));
  parts.push(band(L, H - 0.12, H, W - 0.22, (z) => fr(z) + 0.12, (z) => rr(z) + 0.12, COL.roof));
  // úzké sloupky mezi okny
  const n = Math.max(2, Math.round(L / 1.8));
  for (let k = 1; k < n; k++) parts.push(box(W + 0.01, 0.1, glassHi - glassLo, 0, -L / 2 + (k * L) / n, glassLo, COL.dark));
  // podvozek / kola
  if (tram) parts.push(box(W - 0.1, L - 0.7, floor, 0, 0, 0, COL.skirt));
  else {
    const axles = first ? [L / 2 - 2.6, -L / 2 + (last ? 3 : 1.4)] : [-L / 2 + 2.6];
    for (const y of axles) {
      parts.push(cyl(0.5, 0.32, W / 2 - 0.18, y, 0.5, COL.black));
      parts.push(cyl(0.5, 0.32, -W / 2 + 0.18, y, 0.5, COL.black));
    }
  }
  // čelo: světla; záď: koncová světla
  if (first) {
    const y = L / 2 - nose(0.7) + 0.02;
    parts.push(box(0.36, 0.06, 0.16, W / 2 - 0.42, y, 0.62, COL.headlight, 3));
    parts.push(box(0.36, 0.06, 0.16, -W / 2 + 0.42, y, 0.62, COL.headlight, 3));
  }
  if (last) {
    const y = -L / 2 + rr(0.8) - 0.02;
    parts.push(box(0.3, 0.06, 0.2, W / 2 - 0.35, y, 0.7, COL.tail, 3));
    parts.push(box(0.3, 0.06, 0.2, -W / 2 + 0.35, y, 0.7, COL.tail, 3));
  }
  // měch kloubu za článkem
  if (!last) parts.push(box(W - 0.3, s.gap + 0.3, H - floor - 0.25, 0, -L / 2 - s.gap / 2, floor + 0.1, COL.skirt));
  // dveře na pravé straně
  for (const [sec, y] of s.doors)
    if (sec === i) parts.push(box(0.05, tram ? 1.3 : 1.2, glassHi - floor - 0.05, W / 2 + 0.01, y, floor + 0.02, COL.dark, 2));
  // střecha: sběrač šaliny, klimatizace, tyče trolejbusu
  if (tram) {
    parts.push(box(1.4, 2.2, 0.35, 0, L / 2 - 2.2, H - 0.05, COL.roof));
    if (i === (s.panto ?? 0)) {
      parts.push(box(1.1, 1.4, 0.18, 0, 0, H + 0.02, COL.pole));
      const arm = new THREE.BoxGeometry(0.07, 2.2, 0.07);
      arm.rotateX(0.75);
      arm.translate(0, -0.3, H + 0.9);
      paint(arm, COL.pole);
      parts.push({ g: arm, m: 0 });
      const arm2 = new THREE.BoxGeometry(0.07, 2.0, 0.07);
      arm2.rotateX(-0.85);
      arm2.translate(0, 0.25, H + 1.55);
      paint(arm2, COL.pole);
      parts.push({ g: arm2, m: 0 });
      parts.push(box(1.6, 0.12, 0.06, 0, 0.62, H + 2.15, COL.dark));
    }
  } else {
    parts.push(box(1.5, first ? 2.6 : 1.8, 0.32, 0, first ? L / 2 - 3.6 : 0, H - 0.05, COL.roof));
    if (s.kind === "trolleybus" && first) {
      // dvě tyče sběrače šikmo dozadu nahoru k trolejím (~5,6 m nad zemí)
      for (const x of [-0.3, 0.3]) {
        const len = 6.2;
        const pole = new THREE.CylinderGeometry(0.045, 0.045, len, 6);
        pole.rotateX(-0.37);
        pole.translate(x, L / 2 - 3.2 - (Math.cos(0.37) * len) / 2, H + 0.25 + (Math.sin(0.37) * len) / 2);
        paint(pole, COL.pole);
        parts.push({ g: pole, m: 0 });
      }
      parts.push(box(1.0, 1.0, 0.25, 0, L / 2 - 3.2, H - 0.05, COL.pole));
    }
  }
  // seskup podle materiálu (karoserie, sklo, dveře, světla)
  parts.sort((a, b) => a.m - b.m);
  const geos = parts.map((p) => (p.g.index ? p.g.toNonIndexed() : p.g));
  for (const g of geos) g.deleteAttribute("uv");
  const merged = mergeGeometries(geos, true)!;
  // skupiny podle materiálu: mergeGeometries dělá skupinu pro každý díl → sloučit sousední stejné
  merged.clearGroups();
  let start = 0;
  for (let k = 0; k < parts.length; k++) {
    const cnt = geos[k].getAttribute("position").count;
    const lastG = merged.groups[merged.groups.length - 1];
    if (lastG && lastG.materialIndex === parts[k].m) lastG.count += cnt;
    else merged.addGroup(start, cnt, parts[k].m);
    start += cnt;
  }
  for (const g of geos) g.dispose();
  return merged;
}

/** cedule s číslem linky (oranžové LED na černé) */
function lineTexture(line: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 48;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0d0d0d";
  g.fillRect(0, 0, 128, 48);
  g.fillStyle = "#ffb21e";
  g.font = "bold 38px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(line, 64, 26);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---- cestující ---------------------------------------------------------------------------
const SHIRTS = [0x2d6cdf, 0xd94141, 0x3c9d5a, 0xe8b931, 0x7b4fc9, 0x222831, 0xf07c2f, 0x4a5a6a, 0xf2f2f2, 0x9c2f5c, 0x1f8a8a, 0x6b4a2f];
const SKINS = [0xf1c9a5, 0xe0ac86, 0xc68a62, 0x8d5a3b];
const MAX_PEOPLE = 1500;

interface Person {
  x: number;
  y: number;
  heading: number;
  /** cíl chůze; null = stojí */
  path: [number, number][];
  speed: number;
  state: "wait" | "board" | "alight";
  /** zpoždění, než vyrazí (s) */
  delay: number;
  shirt: number;
  skin: number;
  phase: number;
  /** 0–1 (mizení po nástupu / odchodu) */
  alpha: number;
  fading: boolean;
}

interface StopVisit {
  key: string;
  vid: number;
  stopId: string;
  stopD: number;
  people: Person[];
  phase: "approach" | "dwell" | "gone";
  toAlight: number;
  alightTimer: number;
  seenAt: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** kolik lidí přibližně nastupuje/vystupuje podle denní doby */
function crowd(): number {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  const peak = (h >= 6.5 && h < 8.75) || (h >= 14.5 && h < 18) ? 1 : h >= 9 && h < 20 ? 0.6 : h >= 5 && h < 23 ? 0.35 : 0.15;
  return Math.max(0, Math.round(rand(0, 8) * peak + rand(0, 1.5)));
}

/** výška a azimut slunce (rad, azimut od severu po směru hodin) – přibližný výpočet NOAA */
function sunPosition(d: Date, lat: number, lon: number): { alt: number; az: number } {
  const rad = Math.PI / 180;
  const day = d.getTime() / 86_400_000 - 10_957.5; // dny od J2000
  const g = (357.529 + 0.98560028 * day) * rad;
  const q = 280.459 + 0.98564736 * day;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * day) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * day) % 24;
  const ha = ((gmst * 15 + lon) * rad - ra);
  const phi = lat * rad;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { alt: alt / rad, az: (az + 2 * Math.PI) % (2 * Math.PI) };
}

// ---- poloha článků na trase ---------------------------------------------------------------
interface Placed {
  x: number;
  y: number;
  /** úhel osy y modelu (rad, od osy x) */
  rot: number;
}

function along(t: PreparedTrack, s: number): [number, number] {
  const end = t.cum[t.cum.length - 1];
  if (s >= 0 && s <= end) {
    const p = pointAt(t, s);
    return toLocal(p.lat, p.lon);
  }
  // mimo trasu: prodloužit přímo podle krajního úseku
  const edge = s < 0 ? 0 : end;
  const p = pointAt(t, edge), q = pointAt(t, s < 0 ? Math.min(end, 5) : Math.max(0, end - 5));
  const [px, py] = toLocal(p.lat, p.lon), [qx, qy] = toLocal(q.lat, q.lon);
  const dx = px - qx, dy = py - qy, l = Math.hypot(dx, dy) || 1;
  const over = s < 0 ? -s : s - end;
  return [px + (dx / l) * over, py + (dy / l) * over];
}

function placeSections(f: MotionFrame, s: Spec): Placed[] {
  const out: Placed[] = [];
  let from = 0;
  const front = f.s + 2;
  for (const L of s.sections) {
    let a: [number, number], b: [number, number];
    if (f.track) {
      a = along(f.track, front - from);
      b = along(f.track, front - from - L);
    } else {
      const [x, y] = toLocal(f.lat, f.lon);
      const br = (f.bearing * Math.PI) / 180;
      const ux = Math.sin(br), uy = Math.cos(br);
      a = [x - ux * (from - 2), y - uy * (from - 2)];
      b = [x - ux * (from - 2 + L), y - uy * (from - 2 + L)];
    }
    out.push({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, rot: Math.atan2(a[1] - b[1], a[0] - b[0]) });
    from += L + s.gap;
  }
  return out;
}

/** Umístění vozu posunutého o `back` metrů dozadu po jeho trase (bez trasy podle směru jízdy). */
function placeBack(f: MotionFrame, s: Spec, back: number): Placed[] {
  if (back <= 0) return placeSections(f, s);
  if (f.track) return placeSections({ ...f, s: f.s - back }, s);
  const br = (f.bearing * Math.PI) / 180;
  const dLat = (-Math.cos(br) * back) / 111_320;
  const dLon = (-Math.sin(br) * back) / (111_320 * Math.cos((f.lat * Math.PI) / 180));
  return placeSections({ ...f, lat: f.lat + dLat, lon: f.lon + dLon }, s);
}

/** Čelo vozu (přední konec prvního článku). */
function frontOf(placed: Placed[], s: Spec): [number, number] {
  const p = placed[0];
  return [p.x + (Math.cos(p.rot) * s.sections[0]) / 2, p.y + (Math.sin(p.rot) * s.sections[0]) / 2];
}

/** Leží bod v karoserii vozu (s mezerou `gap` m za ním / před ním)? */
function insideBody(pt: [number, number], placed: Placed[], s: Spec, gap: number): boolean {
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    const dx = pt[0] - p.x, dy = pt[1] - p.y;
    const c = Math.cos(p.rot), sn = Math.sin(p.rot);
    const along = dx * c + dy * sn;
    const lat = -dx * sn + dy * c;
    if (Math.abs(along) <= s.sections[i] / 2 + gap && Math.abs(lat) <= s.width / 2 + 0.5) return true;
  }
  return false;
}

/**
 * Fronta: GPS dá několika vozům na zastávce stejné místo – v 3D by do sebe „najely“. Vůz, jehož
 * čelo je v karoserii jiného vozu jedoucího stejným směrem, se odsune dozadu po své trase.
 */
function resolveQueue(list: VehObj[]) {
  const GAP = 1.2;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const a of list) {
      for (const b of list) {
        if (a === b || !a.placed.length || !b.placed.length) continue;
        const fb = frontOf(b.placed, b.spec);
        const pa = a.placed[0];
        if (Math.hypot(fb[0] - pa.x, fb[1] - pa.y) > 70) continue;
        // jen stejný směr (protijedoucí vozy jsou na vedlejší koleji / pruhu)
        if (Math.cos(b.placed[0].rot - pa.rot) < 0.3) continue;
        if (!insideBody(fb, a.placed, a.spec, GAP)) continue;
        // kdo je vpředu: když jsou obě čela v sobě, odsune se ten s čelem víc vzadu
        const fa = frontOf(a.placed, a.spec);
        if (insideBody(fa, b.placed, b.spec, GAP)) {
          const c = Math.cos(pa.rot), sn = Math.sin(pa.rot);
          if ((fb[0] - fa[0]) * c + (fb[1] - fa[1]) * sn > 0) continue; // b je vpředu → odsune se a (v jiném kroku)
        }
        // odsouvej b po metru, dokud nevyjede z karoserie a
        let k = 0;
        while (k++ < 60) {
          b.back += 1;
          b.placed = placeBack(b.frame!, b.spec, b.back);
          if (!insideBody(frontOf(b.placed, b.spec), a.placed, a.spec, GAP)) break;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
}

// ---- vrstva -----------------------------------------------------------------------------
interface VehObj {
  spec: Spec;
  group: THREE.Group;
  sections: THREE.Mesh[];
  signs: THREE.Mesh[];
  lastS: number;
  lastTrack: PreparedTrack | null;
  speed: number;
  doorsOpen: boolean;
  placed: Placed[];
  seenAt: number;
  /** o kolik metrů je vůz odsunutý dozadu, aby nenajel do vozu před sebou (fronta na zastávce) */
  back: number;
  frame?: MotionFrame;
  /** posun do vlastního pruhu / na pravou kolej (m doprava, po článcích, plynule) */
  shift: number[];
}

export type RideView = "third" | "driver" | "inside";
export interface RidePose {
  front: [lon: number, lat: number];
  rear: [lon: number, lat: number];
  /** směr čela (° od severu) */
  bearing: number;
  /** výška terénu pod vozem (m) */
  z: number;
  kind: Kind;
  height: number;
  floor: number;
  /** řidič sedí vlevo (autobus, trolejbus) */
  driverX: number;
}

export interface Vehicles3D {
  layer: CustomLayerInterface;
  setFrames(frames: MotionFrame[], highlightId: number): void;
  setVariant(v: MapVariant): void;
  /** o kolik m je vůz ve frontě odsunutý dozadu (pro posun popisku linky) */
  backOf(id: number): number;
  /** 3D se nepodařilo spustit (zůstávají ikony) */
  failed(): boolean;
  /** živé město (auta, chodci, ulice…) – vrstva se vkládá pod popisky */
  city: City | null;
  /** poloha vozu ve 3D (čelo, záď, směr, výška terénu) – pro kameru „řidič“ / „uvnitř“ */
  poseOf(id: number): RidePose | null;
  /** pohled při jízdě s vozem: zvenku (3. osoba), z místa řidiče, zevnitř mezi cestujícími */
  setView(v: RideView): void;
  /** posune simulaci na „teď“ (před nastavením kamery z vozu – kamera i vůz pak sedí v témže snímku) */
  sync(): void;
  dispose(): void;
}

export function createVehicles3D(map: MlMap, variant: MapVariant): Vehicles3D {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const hemi = new THREE.HemisphereLight(0xffffff, 0xb0b4bc, 2.2);
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(-0.5, -0.8, 1.4);
  scene.add(hemi, sun);

  const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glassMat = new THREE.MeshPhongMaterial({ color: 0x26313d, specular: 0xaabbcc, shininess: 60, emissive: 0x000000 });
  const doorClosed = new THREE.MeshLambertMaterial({ color: 0x30353b });
  const doorOpen = new THREE.MeshBasicMaterial({ color: 0xffe7a8 });
  const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const closedMats = [bodyMat, glassMat, doorClosed, lampMat];
  const openMats = [bodyMat, glassMat, doorOpen, lampMat];

  const geoCache = new Map<string, THREE.BufferGeometry>();
  const geoFor = (s: Spec, i: number) => {
    const k = `${s.type}:${i}`;
    let g = geoCache.get(k);
    if (!g) geoCache.set(k, (g = sectionGeometry(s, i)));
    return g;
  };
  const signGeo = new THREE.PlaneGeometry(1.5, 0.42);
  const signMats = new Map<string, THREE.MeshBasicMaterial>();
  const signMat = (line: string) => {
    let m = signMats.get(line);
    if (!m) signMats.set(line, (m = new THREE.MeshBasicMaterial({ map: lineTexture(line) })));
    return m;
  };

  // šipka nad vozem, kterým pojedeš
  const marker = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.6, 4), new THREE.MeshBasicMaterial({ color: 0xffd400 }));
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;
  scene.add(marker);

  // ---- interiér sledovaného vozu (pohled „uvnitř“): podlaha, sedadla, řidič a cestující
  let view: RideView = "third";
  const seatGeo = (() => {
    const a = new THREE.BoxGeometry(0.44, 0.44, 0.1);
    a.translate(0, 0, 0.45);
    const b = new THREE.BoxGeometry(0.44, 0.08, 0.55);
    b.translate(0, -0.2, 0.75);
    const g = mergeGeometries([a.toNonIndexed(), b.toNonIndexed()])!;
    a.dispose();
    b.dispose();
    return g;
  })();
  const floorGeo = new THREE.BoxGeometry(1, 1, 0.06);
  const MAXI = 160;
  const inMesh = (g: THREE.BufferGeometry, color: number, n: number) => {
    const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color }), n);
    m.frustumCulled = false;
    m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
    return m;
  };
  const seats = inMesh(seatGeo, 0x2f4f7a, MAXI);
  const floors = inMesh(floorGeo, 0x4a4f55, 8);
  const handrails = inMesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5), 0xe8c23a, MAXI);

  // cestující: tělo (barva oblečení) + hlava a nohy (vlastní barvy) jako instanced mesh
  const torsoGeo = new THREE.CylinderGeometry(0.24, 0.2, 0.7, 8);
  torsoGeo.rotateX(Math.PI / 2);
  torsoGeo.translate(0, 0, 1.2);
  const legsGeo = new THREE.BoxGeometry(0.34, 0.2, 0.85);
  legsGeo.translate(0, 0, 0.425);
  const headGeo = new THREE.SphereGeometry(0.15, 10, 8);
  headGeo.translate(0, 0, 1.72);
  const torsos = new THREE.InstancedMesh(torsoGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_PEOPLE);
  const legs = new THREE.InstancedMesh(legsGeo, new THREE.MeshLambertMaterial({ color: 0x2b3340 }), MAX_PEOPLE);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_PEOPLE);
  for (const m of [torsos, legs, heads]) {
    m.frustumCulled = false;
    m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
  }
  const pax = { torso: inMesh(torsoGeo, 0xffffff, MAXI), head: inMesh(headGeo, 0xffffff, MAXI), legs: inMesh(legsGeo, 0x2b3340, MAXI) };
  const hsh = (a: number, b: number) => {
    const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const im = new THREE.Matrix4(), im2 = new THREE.Matrix4(), ic = new THREE.Color();

  /** Sedadla, tyče, řidič a cestující uvnitř sledovaného vozu (počet podle denní doby). */
  // vlastní interiér sledovaného vozu; jeho karoserie se po dobu pohledu zevnitř skryje
  const shellMats = [new THREE.MeshLambertMaterial({ vertexColors: true }), new THREE.MeshBasicMaterial({ vertexColors: true })];
  const shellCache = new Map<string, THREE.BufferGeometry>();
  const shell: THREE.Mesh[] = [];
  let shellOf: VehObj | null = null;
  function drawShell(o: VehObj | undefined) {
    const want = o && view !== "third" && o.placed.length ? o : null;
    if (shellOf && shellOf !== want) for (const sec of shellOf.sections) sec.visible = true;
    shellOf = want;
    shell.forEach((m) => (m.visible = false));
    if (!want) return;
    want.spec.sections.forEach((_, i) => {
      const key = `${want.spec.type}:${i}`;
      let g = shellCache.get(key);
      if (!g) shellCache.set(key, (g = interiorGeometry(want.spec, i)));
      let m = shell[i];
      if (!m) {
        m = shell[i] = new THREE.Mesh(g, shellMats);
        m.matrixAutoUpdate = false;
        m.frustumCulled = false;
        scene.add(m);
      }
      m.geometry = g;
      m.visible = true;
      const sec = want.sections[i];
      sec.visible = false;
      m.matrix.copy(sec.matrix);
    });
    // večer a v noci svítí stropní světla, ve dne jen slabě
    const lit = 1 - Math.max(0, Math.min(1, (sunPosition(new Date(), ANCHOR.lat, ANCHOR.lon).alt + 4) / 14));
    (shellMats[1] as THREE.MeshBasicMaterial).color.setScalar(0.75 + 0.25 * lit);
    (shellMats[0] as THREE.MeshLambertMaterial).emissive.setScalar(0.25 * lit);
  }

  function drawInterior(o: VehObj | undefined, id: number) {
    let ns = 0, nf = 0, nr = 0, np = 0, nl = 0;
    o?.sections.forEach((sec) => sec.updateMatrix());
    drawShell(o);
    if (o && view !== "third" && o.placed.length) {
      const sp = o.spec, W = sp.width;
      const { floor } = profileOf(sp);
      const h = new Date().getHours();
      const occ = (h >= 6 && h < 9) || (h >= 14 && h < 18) ? 0.85 : h >= 9 && h < 20 ? 0.5 : h >= 5 && h < 23 ? 0.3 : 0.12;
      const standing = occ > 0.8 ? 7 : occ > 0.45 ? 2 : 0;
      const put = (mesh: THREE.InstancedMesh, i: number, sec: THREE.Mesh, x: number, y: number, z: number, rot = 0, sx = 1, sy = 1, sz = 1) => {
        im.makeRotationZ(rot).premultiply(im2.makeTranslation(x, y, z));
        im.multiply(im2.makeScale(sx, sy, sz));
        mesh.setMatrixAt(i, im.premultiply(sec.matrix));
      };
      const person = (sec: THREE.Mesh, x: number, y: number, z: number, rot: number, seated: boolean, k: number) => {
        if (np >= MAXI) return;
        put(pax.torso, np, sec, x, y, z - (seated ? 0.42 : 0), rot);
        put(pax.head, np, sec, x, y, z - (seated ? 0.42 : 0), rot);
        pax.torso.setColorAt(np, ic.set(SHIRTS[Math.floor(hsh(id, k) * SHIRTS.length)]));
        pax.head.setColorAt(np, ic.set(SKINS[Math.floor(hsh(k, id) * SKINS.length)]));
        np++;
        if (!seated && nl < MAXI) put(pax.legs, nl++, sec, x, y, z, rot);
      };
      o.sections.forEach((sec, i) => {
        sec.updateMatrix();
        const L = sp.sections[i];
        const cab = i === 0 ? 2.3 : 0;
        for (let y = -L / 2 + 0.7; y < L / 2 - 0.6 - cab; y += 0.85) {
          for (const side of [-1, 1]) {
            // u dveří (vpravo) sedadla nejsou
            if (side === 1 && sp.doors.some(([s, dy]) => s === i && Math.abs(dy - y) < 0.95)) continue;
            const x = side * (W / 2 - 0.42);
            if (ns < MAXI) put(seats, ns++, sec, x, y, floor);
            const k = i * 100 + Math.round(y * 10) * 2 + (side > 0 ? 1 : 0);
            if (hsh(id, k) < occ) person(sec, x, y, floor, 0, true, k);
          }
          if (nr < MAXI && Math.round(y / 0.85) % 3 === 0) put(handrails, nr++, sec, side0(y), y, floor, 0, 1, 1, sp.height - floor - 0.3);
        }
        for (let k = 0; k < standing / sp.sections.length + (i === 0 ? 1 : 0) - (i === 0 ? 1 : 0); k++) {
          const y = -L / 2 + 1 + hsh(id + i, k) * (L - 2 - cab);
          person(sec, (hsh(k, id + i) - 0.5) * 0.7, y, floor, (hsh(id, k + i) - 0.5) * 3, false, 900 + i * 40 + k);
        }
        // řidič v kabině (v pohledu řidiče ho nekreslit – kamera je jeho hlava)
        if (i === 0 && view === "inside") person(sec, sp.kind === "tram" ? 0 : -0.55, L / 2 - 1.25, floor, 0, true, 777);
      });
    }
    seats.count = ns;
    floors.count = nf;
    handrails.count = nr;
    pax.torso.count = np;
    pax.head.count = np;
    pax.legs.count = nl;
    for (const m of [seats, floors, handrails, pax.torso, pax.head, pax.legs]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  const side0 = (y: number) => (Math.round(y) % 2 ? 0.35 : -0.35);

  const vehicles = new Map<number, VehObj>();
  /** počátek vykreslení u středu mapy (přesnost float32 v GPU – jinak se modely chvějí) */
  let ox = 0, oy = 0;
  const visits = new Map<string, StopVisit>();
  let renderer: THREE.WebGLRenderer | null = null;
  let failed = false;
  let city: City | null = null;
  try {
    city = createCity(map);
  } catch (e) {
    console.warn("[město 3D]", e);
  }
  let lastT = performance.now();
  let frames: MotionFrame[] = [];
  let hl = -1;

  /**
   * Světlo podle skutečné polohy slunce nad Brnem (ne podle tmavého motivu telefonu):
   * ze správné strany, slabší za šera, v noci svítí interiér vozů.
   */
  let variantNow: MapVariant = variant;
  let lightAt = 0;
  const applyLight = () => {
    lightAt = Date.now();
    const { alt, az } = sunPosition(new Date(), ANCHOR.lat, ANCHOR.lon);
    const day = Math.max(0, Math.min(1, (alt + 4) / 14)); // −4° tma … +10° plný den
    const dark = variantNow === "noc" ? 0.85 : 1; // v tmavé mapě o něco méně svítivé
    hemi.intensity = (0.55 + 1.65 * day) * dark;
    sun.intensity = (0.15 + 1.75 * day) * dark;
    const h = Math.max(0.15, Math.sin((Math.max(alt, 5) * Math.PI) / 180));
    // azimut od severu po směru hodin → x východ, y sever; světlo míří od slunce
    sun.position.set(Math.sin(az), Math.cos(az), h * 2.2);
    const lit = 1 - day;
    glassMat.emissive.set(lit > 0.05 ? 0xffd78a : 0x000000);
    glassMat.emissiveIntensity = 0.6 * lit;
    city?.setLight(hemi.intensity, sun.intensity, sun.position, lit);
    // obloha s oparem u obzoru: den modrá, při západu teplý obzor, v noci tmavě modrá
    try {
      const golden = Math.max(0, 1 - Math.abs(alt - 2) / 8);
      const mix = (n: number, d: number, g: number) => {
        const c = new THREE.Color(n).lerp(new THREE.Color(d), day);
        return "#" + c.lerp(new THREE.Color(g), golden * 0.6).getHexString();
      };
      map.setSky({
        "sky-color": mix(0x0b1630, 0x5d97d1, 0x4b6aa3),
        "horizon-color": mix(0x2a3a5e, 0xdbe7f0, 0xf3b27c),
        "fog-color": mix(0x1b2338, 0xd9e2ea, 0xe9c3a0),
        "sky-horizon-blend": 0.6,
        "horizon-fog-blend": 0.6,
        "fog-ground-blend": 0.75,
        "atmosphere-blend": 0,
      });
    } catch {
      /* mapa bez podpory oblohy */
    }
    // stínování budov podle skutečného slunce
    try {
      map.setLight({ anchor: "map", position: [1.4, (az * 180) / Math.PI, Math.max(12, Math.min(80, 90 - alt))], intensity: 0.28 + 0.22 * day, color: day > 0.3 ? "#ffffff" : "#b9c6ff" });
    } catch {
      /* starší styl */
    }
  };
  const applyVariant = (v: MapVariant) => {
    variantNow = v;
    applyLight();
  };
  applyVariant(variant);

  function makeVehicle(f: MotionFrame, spec: Spec): VehObj {
    const group = new THREE.Group();
    const sections = spec.sections.map((_, i) => {
      const m = new THREE.Mesh(geoFor(spec, i), closedMats);
      m.matrixAutoUpdate = true;
      group.add(m);
      return m;
    });
    // cedule: čelo (a záď) + bok u předních dveří
    const sm = signMat(f.v.line);
    const front = new THREE.Mesh(signGeo, sm);
    front.rotation.set(Math.PI / 2, 0, Math.PI, "ZYX");
    const { nose } = profileOf(spec);
    const zs = spec.height - 0.38;
    front.position.set(0, spec.sections[0] / 2 - nose(zs) + 0.04, zs);
    sections[0].add(front);
    const side = new THREE.Mesh(signGeo, sm);
    side.rotation.set(Math.PI / 2, 0, Math.PI / 2, "ZYX");
    side.position.set(spec.width / 2 + 0.03, spec.sections[0] / 2 - 2.2, zs);
    sections[0].add(side);
    const L = spec.sections.length - 1;
    const rear = new THREE.Mesh(signGeo, sm);
    rear.rotation.set(Math.PI / 2, 0, 0);
    const rearIn = spec.twoWay ? nose(zs) : spec.kind === "tram" ? nose(zs) * 0.55 : 0;
    rear.position.set(0, -spec.sections[L] / 2 + rearIn - 0.04, zs);
    sections[L].add(rear);
    scene.add(group);
    return { spec, group, sections, signs: [front, side, rear], lastS: f.s, lastTrack: f.track, speed: 5, doorsOpen: false, placed: [], seenAt: 0, back: 0, shift: [] };
  }

  function doorPoints(o: VehObj): [number, number][] {
    return o.spec.doors.map(([i, y]) => {
      const p = o.placed[i];
      const cx = Math.cos(p.rot), cy = Math.sin(p.rot);
      // vpravo od směru jízdy (osa y modelu → (cx, cy), doprava → (cy, −cx))
      const off = o.spec.width / 2 + 0.45;
      return [p.x + cx * y + cy * off, p.y + cy * y - cx * off];
    });
  }

  /** výška terénu (m n. m.) – jen když má mapa zapnutý terén (3D Brno), jinak 0 */
  let terrainOn = false;
  const elev = (x: number, y: number) => (terrainOn ? (map.queryTerrainElevation(fromLocal(x, y)) ?? 0) : 0);

  function simulate(dt: number, now: number) {
    terrainOn = !!map.getTerrain();
    const center = map.getCenter();
    const [cx, cy] = toLocal(center.lat, center.lng);
    ox = Math.round(cx / 50) * 50;
    oy = Math.round(cy / 50) * 50;
    const live = new Set<number>();
    const batch: VehObj[] = [];
    for (const f of frames) {
      // bez trasy (ještě se stahuje) zůstane ikona – hrubá GPS poloha a směr by vůz postavily vedle koleje
      if (!f.track && !f.snapped) continue;
      const [x, y] = toLocal(f.lat, f.lon);
      if (Math.hypot(x - cx, y - cy) > RADIUS) continue;
      live.add(f.id);
      let o = vehicles.get(f.id);
      const spec = specFor(f);
      if (!o || o.spec.type !== spec.type) {
        if (o) scene.remove(o.group);
        o = makeVehicle(f, spec);
        vehicles.set(f.id, o);
      }
      o.seenAt = now;
      // rychlost z posunu po trase (při změně trasy se jen přenastaví)
      if (o.lastTrack === f.track && dt > 0) {
        const v = Math.max(0, (f.s - o.lastS) / dt);
        o.speed += (v - o.speed) * Math.min(1, dt * 2);
      }
      o.lastTrack = f.track;
      o.lastS = f.s;
      // odsun za vůz před ním pomalu povoluje (vůz vpředu odjel → popojede)
      o.back = Math.max(0, o.back - dt * 2.5);
      o.frame = f;
      o.placed = placeBack(f, o.spec, o.back);
      batch.push(o);
    }
    resolveQueue(batch);
    const obst: Obstacle[] = [];
    for (const o of batch) {
      // do vlastního pruhu / na pravou kolej (v datech jezdí oba směry často po jedné čáře)
      if (city)
        o.placed.forEach((p, i) => {
          const want = city!.shift(o.spec.kind === "tram", p.x, p.y, p.rot);
          const cur = o.shift[i] ?? want;
          const nxt = cur + Math.max(-dt * 1.5, Math.min(dt * 1.5, want - cur));
          o.shift[i] = nxt;
          p.x += Math.sin(p.rot) * nxt;
          p.y -= Math.cos(p.rot) * nxt;
        });
      o.placed.forEach((p, i) => obst.push({ x: p.x, y: p.y, c: Math.cos(p.rot), s: Math.sin(p.rot), hl: o.spec.sections[i] / 2 + 0.3, hw: o.spec.width / 2, kind: 1 }));
    }
    city?.update(dt, { ox, oy }, obst);
    for (const o of batch) {
      const f = o.frame!;
      o.placed.forEach((p, i) => {
        const m = o.sections[i];
        m.position.set(p.x - ox, p.y - oy, elev(p.x, p.y));
        m.rotation.set(0, 0, p.rot - Math.PI / 2);
      });
      // vůz ve frontě za jiným: dveře a cestující podle místa, kde opravdu stojí
      stopLogic(o.back > 0 && f.track ? { ...f, s: f.s - o.back } : f, o, now, dt);
      const mats = o.doorsOpen ? openMats : closedMats;
      for (const m of o.sections) if (m.material !== mats) m.material = mats;
    }
    // vozy mimo dosah pryč
    for (const [id, o] of vehicles)
      if (!live.has(id)) {
        scene.remove(o.group);
        vehicles.delete(id);
      }
    // zvýrazněný vůz
    const h = vehicles.get(hl);
    marker.visible = !!h && h.placed.length > 0 && view === "third";
    if (h && h.placed.length) {
      const p = h.placed[0];
      marker.position.set(p.x - ox, p.y - oy, elev(p.x, p.y) + h.spec.height + 4.2 + Math.sin(now / 300) * 0.5);
    }
    stepPeople(dt, now, live);
    drawInterior(vehicles.get(hl), hl);
  }

  function stopLogic(f: MotionFrame, o: VehObj, now: number, dt: number) {
    const t = f.track;
    if (!t) {
      o.doorsOpen = false;
      return;
    }
    // nejbližší zastávka před vozem nebo ta, u které stojí
    const stop = t.stops.find((st) => st.d >= f.s - 14);
    if (!stop) return;
    const key = `${f.id}|${stop.id}`;
    let visit = visits.get(key);
    const ahead = stop.d - f.s;
    if (!visit) {
      if (ahead > 170 || ahead < -6) return;
      // čekající na nástupišti podél místa, kde vůz zastaví
      const n = crowd();
      const total = o.spec.sections.reduce((a, b) => a + b, 0);
      const people: Person[] = [];
      for (let i = 0; i < n; i++) {
        const d = stop.d + 2 - rand(1, total - 1);
        const [px, py] = along(t, d);
        const [qx, qy] = along(t, d + 1);
        const ux = qx - px, uy = qy - py, l = Math.hypot(ux, uy) || 1;
        const off = o.spec.width / 2 + rand(1.6, 3.4) + (o.shift[0] ?? 0);
        const x = px + (uy / l) * off, y = py - (ux / l) * off;
        // čelem ke koleji/silnici
        people.push({ x, y, heading: Math.atan2(ux / l, -uy / l) + rand(-0.7, 0.7), path: [], speed: rand(1.1, 1.5), state: "wait", delay: rand(0, 1.8), shirt: pick(SHIRTS), skin: pick(SKINS), phase: Math.random() * 6, alpha: 0, fading: false });
      }
      visit = { key, vid: f.id, stopId: stop.id, stopD: stop.d, people, phase: "approach", toAlight: crowd(), alightTimer: 0.8, seenAt: now };
      visits.set(key, visit);
    }
    visit.seenAt = now;
    if (visit.phase === "approach" && Math.abs(ahead) < 14 && o.speed < 0.6) {
      visit.phase = "dwell";
      o.doorsOpen = true;
      // čekající vyrazí ke dveřím
      const doors = doorPoints(o);
      for (const p of visit.people) {
        let best = doors[0], bd = Infinity;
        for (const d of doors) {
          const dd = Math.hypot(d[0] - p.x, d[1] - p.y) + Math.random() * 2;
          if (dd < bd) (bd = dd), (best = d);
        }
        p.state = "board";
        p.path = [best];
      }
    } else if (visit.phase === "dwell") {
      if (o.speed > 1.2 || ahead < -8) {
        visit.phase = "gone";
        o.doorsOpen = false;
        // kdo nestihl, ten zůstane a pak odejde
        for (const p of visit.people) if (p.state !== "alight") p.fading = true;
      } else o.doorsOpen = true;
    }
    if (visit.phase === "dwell" && visit.toAlight > 0) {
      visit.alightTimer -= dt;
      if (visit.alightTimer <= 0) {
        visit.alightTimer = rand(0.5, 1.1);
        visit.toAlight--;
        const doors = doorPoints(o);
        const [dx, dy] = pick(doors);
        // ven od vozu, pak podél nástupiště pryč
        const p0 = o.placed[0];
        const fx = Math.cos(p0.rot), fy = Math.sin(p0.rot);
        // doprava od směru jízdy = na nástupiště
        const rx = fy, ry = -fx;
        const out = rand(2, 3.2);
        const out1: [number, number] = [dx + rx * out, dy + ry * out];
        const far = rand(10, 22) * (Math.random() < 0.5 ? 1 : -1);
        const side = rand(0, 4);
        const out2: [number, number] = [out1[0] + fx * far + rx * side, out1[1] + fy * far + ry * side];
        visit.people.push({ x: dx - rx * 0.4, y: dy - ry * 0.4, heading: 0, path: [out1, out2], speed: rand(1.1, 1.6), state: "alight", delay: 0, shirt: pick(SHIRTS), skin: pick(SKINS), phase: Math.random() * 6, alpha: 1, fading: false });
      }
    }
  }

  const tmp = new THREE.Object3D();
  const color = new THREE.Color();

  function stepPeople(dt: number, now: number, live: Set<number>) {
    let n = 0;
    for (const [key, visit] of visits) {
      // vůz zmizel z dosahu nebo už dávno odjel
      if (!live.has(visit.vid) && now - visit.seenAt > 3000) for (const p of visit.people) p.fading = true;
      for (const p of visit.people) {
        if (p.delay > 0) {
          p.delay -= dt;
          p.alpha = Math.min(1, p.alpha + dt * 2);
        } else if (p.path.length) {
          const [tx, ty] = p.path[0];
          const dx = tx - p.x, dy = ty - p.y, l = Math.hypot(dx, dy);
          const stepLen = p.speed * dt;
          p.heading = Math.atan2(dy, dx);
          if (l <= stepLen) {
            p.x = tx;
            p.y = ty;
            p.path.shift();
            if (!p.path.length && (p.state === "board" || p.state === "alight")) p.fading = true;
          } else {
            p.x += (dx / l) * stepLen;
            p.y += (dy / l) * stepLen;
          }
          p.phase += dt * p.speed * 5;
        }
        if (p.state === "wait" && !p.fading) p.alpha = Math.min(1, p.alpha + dt * 1.5);
        if (p.fading) p.alpha -= dt * (p.state === "board" ? 3 : 1.2);
      }
      visit.people = visit.people.filter((p) => !(p.fading && p.alpha <= 0));
      if (visit.phase === "gone" && !visit.people.length) visits.delete(key);
      else if (now - visit.seenAt > 120_000) visits.delete(key);
      const vz = visit.people.length ? elev(visit.people[0].x, visit.people[0].y) : 0;
      for (const p of visit.people) {
        if (n >= MAX_PEOPLE) break;
        const walking = p.path.length > 0 && p.delay <= 0;
        const bob = walking ? Math.abs(Math.sin(p.phase)) * 0.06 : 0;
        // nastupující se při vstupu do dveří zmenšuje (zmizí uvnitř), ostatní jen mizí
        const sc = 1.15 * Math.max(0.05, Math.min(1, p.alpha));
        tmp.position.set(p.x - ox, p.y - oy, vz + bob);
        tmp.rotation.set(0, 0, p.heading - Math.PI / 2 + (walking ? Math.sin(p.phase) * 0.06 : 0));
        tmp.scale.set(sc, sc, sc);
        tmp.updateMatrix();
        torsos.setMatrixAt(n, tmp.matrix);
        heads.setMatrixAt(n, tmp.matrix);
        legs.setMatrixAt(n, tmp.matrix);
        torsos.setColorAt(n, color.set(p.shirt));
        heads.setColorAt(n, color.set(p.skin));
        n++;
      }
    }
    for (const m of [torsos, legs, heads]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  const layer: CustomLayerInterface = {
    id: "vozy-3d",
    type: "custom",
    renderingMode: "3d",
    onAdd(_m, gl) {
      try {
        renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
        renderer.autoClear = false;
        city?.setRenderer(renderer);
      } catch {
        // starý prohlížeč bez WebGL2 – zůstanou ikony
        failed = true;
      }
    },
    render(_gl, args) {
      if (!renderer || map.getZoom() < MIN_ZOOM_3D) return;
      const now = performance.now();
      const dt = Math.min(0.25, (now - lastT) / 1000);
      lastT = now;
      if (Date.now() - lightAt > 60_000) applyLight();
      simulate(dt, Date.now());
      simAt = performance.now();
      const m = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
      const local = new THREE.Matrix4().makeTranslation(OX + ox * U, OY - oy * U, 0).scale(new THREE.Vector3(U, -U, U));
      camera.projectionMatrix = m.multiply(local);
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };

  // čas posledního kroku simulace – kamera „z vozu“ předbíhá o kus, který vůz ujede do dalšího snímku
  let simAt = performance.now();
  const api: Vehicles3D = {
    layer,
    setFrames(f, highlightId) {
      frames = f;
      hl = highlightId;
    },
    setVariant: applyVariant,
    poseOf(id) {
      const o = vehicles.get(id);
      if (!o || !o.placed.length) return null;
      const p0 = o.placed[0], pn = o.placed[o.placed.length - 1];
      const L0 = o.spec.sections[0], Ln = o.spec.sections[o.spec.sections.length - 1];
      const lead = o.speed * Math.min(1.5, (performance.now() - simAt) / 1000);
      const fx = p0.x + (Math.cos(p0.rot) * (L0 / 2 + lead)), fy = p0.y + Math.sin(p0.rot) * (L0 / 2 + lead);
      const rx = pn.x - Math.cos(pn.rot) * (Ln / 2 - lead), ry = pn.y - Math.sin(pn.rot) * (Ln / 2 - lead);
      return {
        front: fromLocal(fx, fy),
        rear: fromLocal(rx, ry),
        bearing: (90 - (p0.rot * 180) / Math.PI + 360) % 360,
        z: elev(p0.x, p0.y),
        kind: o.spec.kind,
        height: o.spec.height,
        floor: profileOf(o.spec).floor,
        driverX: o.spec.kind === "tram" ? 0 : -0.55,
      };
    },
    setView(v) {
      view = v;
    },
    sync() {
      if (!renderer || map.getZoom() < MIN_ZOOM_3D) return;
      const now = performance.now();
      const dt = Math.min(0.25, (now - lastT) / 1000);
      lastT = now;
      simulate(dt, Date.now());
      simAt = now;
    },
    backOf: (id) => vehicles.get(id)?.back ?? 0,
    failed: () => failed,
    city,
    dispose() {
      city?.dispose();
      for (const g of geoCache.values()) g.dispose();
      for (const m of signMats.values()) {
        m.map?.dispose();
        m.dispose();
      }
      for (const m of [torsos, legs, heads]) m.dispose();
      [torsoGeo, legsGeo, headGeo, signGeo].forEach((g) => g.dispose());
      [bodyMat, glassMat, doorClosed, doorOpen, lampMat].forEach((m) => m.dispose());
    },
  };
  if (window.location.search.includes("mapdebug"))
    Object.assign(window, { __v3d: { api, vehicles, scene, cam: camera, rinfo: () => renderer && JSON.stringify(renderer.info.render), info: (id: number) => { const o = vehicles.get(id); return o && { placed: o.placed, spec: o.spec, pos: o.sections.map((m) => m.position.toArray()), ox, oy }; } } });
  return api;
}

// ---- náhled jednoho vozu (karta vozu) --------------------------------------------------------
/**
 * Otáčející se 3D model typu vozu v malém plátně (karta vozu). Tažením prstem se dá točit.
 * Vrací funkci, která náhled uklidí (uvolní WebGL kontext – iPhone jich povolí jen pár).
 */
export function vehiclePreview(canvas: HTMLCanvasElement, opts: { mode: "tram" | "trolleybus" | "bus"; fleetNo: number; lowFloor: boolean; line: string }): () => void {
  const type = fleetType(opts.mode, opts.fleetNo, opts.lowFloor);
  const spec: Spec = { type, ...TYPES[type] };
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return () => {};
  }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(0.6, -1, 1.4);
  scene.add(sun);
  const mats = [
    new THREE.MeshLambertMaterial({ vertexColors: true }),
    new THREE.MeshPhongMaterial({ color: 0x26313d, specular: 0xaabbcc, shininess: 60 }),
    new THREE.MeshLambertMaterial({ color: 0x30353b }),
    new THREE.MeshBasicMaterial({ vertexColors: true }),
  ];
  const group = new THREE.Group();
  const total = spec.sections.reduce((a, b) => a + b, 0) + spec.gap * (spec.sections.length - 1);
  const geos: THREE.BufferGeometry[] = [];
  let from = 0;
  spec.sections.forEach((L, i) => {
    const g = sectionGeometry(spec, i);
    geos.push(g);
    const m = new THREE.Mesh(g, mats);
    m.position.set(0, total / 2 - from - L / 2, 0);
    group.add(m);
    from += L + spec.gap;
  });
  // cedule s číslem linky na čele
  const signTex = lineTexture(opts.line);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.42), new THREE.MeshBasicMaterial({ map: signTex }));
  const { nose } = profileOf(spec);
  const zs = spec.height - 0.38;
  sign.rotation.set(Math.PI / 2, 0, Math.PI, "ZYX");
  sign.position.set(0, total / 2 - nose(zs) + 0.04, zs);
  group.add(sign);
  // stín pod vozem
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(spec.width * 1.5, total * 1.08), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 }));
  shadow.position.z = 0.01;
  group.add(shadow);
  scene.add(group);

  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 500);
  camera.up.set(0, 0, 1);
  const dist = total * 0.95 + 6;
  let angle = -0.7;
  let dragging = false, lastX = 0, idleAt = 0;
  const place = () => {
    camera.position.set(Math.cos(angle) * dist, Math.sin(angle) * dist, dist * 0.32);
    camera.lookAt(0, 0, spec.height * 0.45);
  };
  const resize = () => {
    const w = canvas.clientWidth || 300, h = canvas.clientHeight || 150;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  const down = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    canvas.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!dragging) return;
    angle -= (e.clientX - lastX) * 0.012;
    lastX = e.clientX;
  };
  const up = () => {
    dragging = false;
    idleAt = performance.now();
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  let raf = 0, last = performance.now();
  const reduce = document.documentElement.dataset.motion === "reduce" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const tick = (t: number) => {
    const dt = Math.min(0.1, (t - last) / 1000);
    last = t;
    // samo se pomalu točí, po puštění prstu chvíli počká
    if (!dragging && !reduce && t - idleAt > 1500) angle += dt * 0.35;
    place();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", up);
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    signTex.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };
}
