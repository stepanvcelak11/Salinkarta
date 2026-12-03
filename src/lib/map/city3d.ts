"use client";

/**
 * „Živé město“ ve 3D mapě: ulice podle skutečných dat mapy a v nich život.
 *
 * • Vozovky se skutečnou šířkou (počet pruhů, tramvajový pás, parkování), vodorovné značení,
 *   přechody pro chodce (zebra), koleje, chodníky s obrubníkem.
 * • Auta jezdí vpravo ve svých pruzích, na křižovatkách odbočují obloukem, drží odstup,
 *   dávají přednost zprava, staví na červenou, pouští chodce na přechodu a nikdy nevjedou
 *   do šaliny ani autobusu. V obytných ulicích stojí zaparkovaná auta.
 * • Chodci chodí po chodnících vpravo, přecházejí, když nic nejede, vcházejí do domů a vycházejí
 *   z nich (ráno víc ven, večer víc dovnitř), korzují po náměstích a nakupují u stánků.
 * • Počty aut a lidí podle hodiny, dne v týdnu, svátků a adventu (viz cityTime.ts).
 * • Okna domů (v noci se rozsvěcují), stromy v parcích podle ročního období, pouliční lampy,
 *   semafory, v adventu vánoční trhy, ruské kolo a kluziště na Moraváku, vánoční strom na
 *   náměstí Svobody; celoročně brněnský orloj.
 * Všechno se kreslí jen zblízka (od přiblížení 15) a jen kolem středu mapy.
 */
import * as THREE from "three";
import type { CustomLayerInterface, Map as MlMap } from "maplibre-gl";
import { OX, OY, U, fromLocal, tileRect, toLocal } from "./local";
import { buildStreets, clipLine, densify, Grid, laneOffset, mhdShift, offsetLine, pointInRing, sample, type LineIn, type PointIn, type PolyIn, type Road, type Streets, type XY } from "./streets";
import { adventDecorOn, attractionsOpen, buildingFlow, carActivity, marketsOn, peopleActivity, season } from "./cityTime";
import * as M from "./cityModels";

/** překážka pro auta: obdélník (střed, směr, poloviny délky a šířky) */
export interface Obstacle {
  x: number;
  y: number;
  c: number;
  s: number;
  hl: number;
  hw: number;
  /** 0 auto, 1 MHD, 2 chodec */
  kind: 0 | 1 | 2;
  car?: Car;
}

export interface City {
  /** vrstva města – vkládá se pod popisky mapy */
  layer: CustomLayerInterface;
  /** krok simulace (volá 3D vrstva vozů MHD každý snímek s jejich polohami) */
  update(dt: number, view: { ox: number; oy: number }, mhd: Obstacle[]): void;
  /** posun vozu MHD do jeho pruhu / na pravou kolej (m doprava od směru jízdy) */
  shift(tram: boolean, x: number, y: number, rot: number): number;
  /** světlo podle slunce: intenzity, směr a „tma“ 0–1 */
  setLight(hemi: number, sun: number, dir: THREE.Vector3, dark: number): void;
  setRenderer(r: THREE.WebGLRenderer | null): void;
  dispose(): void;
}

const BUILD_R = 520;
const SIM_R = 420;
const MAX_CARS = 170;
const MAX_PEOPLE = 520;
const LIFT_TERRAIN = 0.28;

/** místa ve městě (souřadnice z OpenStreetMap) */
const PLACES = {
  orloj: { lat: 49.1948, lon: 16.60859 },
  svobody: { lat: 49.19473, lon: 16.60843 },
  stromSvobody: { lat: 49.19508, lon: 16.60812 },
  zelnyTrh: { lat: 49.19236, lon: 16.60883 },
  dominikanske: { lat: 49.19393, lon: 16.60668 },
  moravakDolni: { lat: 49.19767, lon: 16.60744 },
  moravakHorni: { lat: 49.19895, lon: 16.60702 },
};
const MARKETS: { at: { lat: number; lon: number }; r: number; n: number }[] = [
  { at: PLACES.svobody, r: 48, n: 34 },
  { at: PLACES.zelnyTrh, r: 38, n: 28 },
  { at: PLACES.moravakDolni, r: 42, n: 18 },
  { at: PLACES.dominikanske, r: 24, n: 10 },
];

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
/** opakovatelná náhoda podle polohy (stromy, auta na parkování se při přestavbě nemění) */
const hash = (x: number, y: number, k = 0) => {
  const s = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
function weighted<T>(items: T[], w: (t: T) => number): T | null {
  let sum = 0;
  for (const it of items) sum += Math.max(0, w(it));
  if (sum <= 0) return null;
  let r = Math.random() * sum;
  for (const it of items) {
    r -= Math.max(0, w(it));
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

// ---- agenti -----------------------------------------------------------------------------
interface Turn {
  p0: XY;
  c: XY;
  p2: XY;
  len: number;
  u: number;
  road: number;
  dir: 1 | -1;
  lane: number;
  s2: number;
}
export interface Car {
  type: number;
  color: THREE.Color;
  road: number;
  dir: 1 | -1;
  s: number;
  lane: number;
  lat: number;
  turn: Turn | null;
  next: { road: number; dir: 1 | -1; lane: number } | null;
  v: number;
  vmax: number;
  brake: boolean;
  wait: number;
  ghost: number;
  x: number;
  y: number;
  hx: number;
  hy: number;
  z: number;
  alpha: number;
  dying: boolean;
}

type PedMode = "walk" | "go" | "wait" | "stand" | "skate";
interface Ped {
  mode: PedMode;
  walk: number;
  s: number;
  dir: 1 | -1;
  lat: number;
  x: number;
  y: number;
  h: number;
  tx: number;
  ty: number;
  /** co udělat v cíli cesty „go“ */
  then: "enter" | "join" | "stand" | "wander" | "shop";
  join?: { walk: number; s: number };
  v: number;
  phase: number;
  alpha: number;
  fade: -1 | 0 | 1;
  timer: number;
  onRoad: boolean;
  coat: number;
  pants: number;
  skin: number;
  hat: number;
  sc: number;
  ttl: number;
  square?: number;
  stall?: number;
  skate?: { a: number; b: number; ang: number; w: number };
  /** kontrola vstupu do domu (s) */
  doorCheck: number;
}

interface Signal {
  node: number;
  /** skupina podle osy pro každou silnici v uzlu */
  group: Map<number, 0 | 1>;
  offset: number;
}

// ---- pomocné výpočty ----------------------------------------------------------------------
function bez(t: Turn, u: number): { x: number; y: number; hx: number; hy: number } {
  const a = 1 - u;
  const x = a * a * t.p0[0] + 2 * a * u * t.c[0] + u * u * t.p2[0];
  const y = a * a * t.p0[1] + 2 * a * u * t.c[1] + u * u * t.p2[1];
  let hx = 2 * a * (t.c[0] - t.p0[0]) + 2 * u * (t.p2[0] - t.c[0]);
  let hy = 2 * a * (t.c[1] - t.p0[1]) + 2 * u * (t.p2[1] - t.c[1]);
  const l = Math.hypot(hx, hy) || 1;
  hx /= l;
  hy /= l;
  return { x, y, hx, hy };
}

function makeTurn(p0: { x: number; y: number; hx: number; hy: number }, p2: { x: number; y: number; hx: number; hy: number }, road: number, dir: 1 | -1, lane: number, s2: number): Turn {
  // řídicí bod = průsečík tečen (jinak střed)
  const den = p0.hx * p2.hy - p0.hy * p2.hx;
  let c: XY = [(p0.x + p2.x) / 2, (p0.y + p2.y) / 2];
  if (Math.abs(den) > 0.08) {
    const a = ((p2.x - p0.x) * p2.hy - (p2.y - p0.y) * p2.hx) / den;
    const chord = Math.hypot(p2.x - p0.x, p2.y - p0.y);
    if (a > 0 && a < chord * 1.5) c = [p0.x + p0.hx * a, p0.y + p0.hy * a];
  }
  const l1 = Math.hypot(c[0] - p0.x, c[1] - p0.y) + Math.hypot(p2.x - c[0], p2.y - c[1]);
  const l0 = Math.hypot(p2.x - p0.x, p2.y - p0.y);
  return { p0: [p0.x, p0.y], c, p2: [p2.x, p2.y], len: Math.max(0.5, (l1 + l0) / 2), u: 0, road, dir, lane, s2 };
}

function roadPose(r: Road, dir: 1 | -1, s: number, lat: number) {
  const u = dir === 1 ? s : r.len - s;
  const p = sample(r.pts, r.cum, u);
  return { x: p.x + p.dy * lat, y: p.y - p.dx * lat, hx: p.dx * dir, hy: p.dy * dir };
}
const jEnd = (r: Road, dir: 1 | -1) => Math.min(r.len * 0.45, Math.max(2.5, dir === 1 ? r.trimB : r.trimA));
const jStart = (r: Road, dir: 1 | -1) => Math.min(r.len * 0.45, Math.max(2.5, dir === 1 ? r.trimA : r.trimB));
const VMAX = [13.9, 13.0, 12.0, 8.4, 5.0];
const CLS_W = [1.6, 1.35, 1.1, 0.75, 0.12];

function ringArea(r: XY[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}

// ---- vrstva -----------------------------------------------------------------------------
export function createCity(map: MlMap): City {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const hemi = new THREE.HemisphereLight(0xffffff, 0xb0b4bc, 2.2);
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  scene.add(hemi, sun);
  let renderer: THREE.WebGLRenderer | null = null;
  let ox = 0, oy = 0;
  let dark = 0;
  let disposed = false;

  // ---- výška terénu (mezipaměť po 10 m, mezi body se dopočítá – dotaz do terénu je drahý)
  let terrainOn = false;
  const eCache = new Map<number, number>();
  const CELL = 10;
  const corner = (ix: number, iy: number) => {
    const k = (ix + 50000) * 100000 + iy + 50000;
    let v = eCache.get(k);
    if (v === undefined) {
      const e = map.queryTerrainElevation(fromLocal(ix * CELL, iy * CELL));
      // terén tu ještě není načtený: zapamatovat jako 0 (při přestavbě se mezipaměť vymaže)
      v = e ?? 0;
      eCache.set(k, v);
    }
    return v;
  };
  const elev = (x: number, y: number) => {
    if (!terrainOn) return 0;
    const fx = x / CELL, fy = y / CELL;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const a = corner(ix, iy), b = corner(ix + 1, iy), c = corner(ix, iy + 1), d = corner(ix + 1, iy + 1);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
  const lift = () => (terrainOn ? LIFT_TERRAIN : 0.03);

  // ---- materiály
  const groundMat = (color: number, offset: number, tex?: THREE.Texture, scale = 4) => {
    const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -offset, polygonOffsetUnits: -offset * 2 });
    if (tex) {
      // textura v souřadnicích světa (m) – pásy silnic nemají UV a vzor tak navazuje přes křižovatky
      m.onBeforeCompile = (sh) => {
        sh.uniforms.gTex = { value: tex };
        sh.uniforms.gScale = { value: scale };
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec2 vWXY;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWXY = (modelMatrix * vec4(transformed, 1.0)).xy;");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform sampler2D gTex;\nuniform float gScale;\nvarying vec2 vWXY;")
          .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= 0.55 + 0.9 * texture2D(gTex, vWXY / gScale).r;");
      };
      m.customProgramCacheKey = () => `ground-${scale}-${tex.id}`;
    }
    return m;
  };
  const tex = groundTextures();
  const mats = {
    asphalt: groundMat(0x5b5f66, 1, tex.asphalt, 7),
    bed: groundMat(0x7d7870, 2, tex.blocks, 2.4),
    walk: groundMat(0xc4c0b7, 2, tex.paving, 3.2),
    mark: groundMat(0xf0f0ea, 3),
    rail: groundMat(0x9ba1a7, 4),
    windows: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    paintInst: new THREE.MeshLambertMaterial({ vertexColors: true }),
    plain: new THREE.MeshLambertMaterial({ color: 0xffffff }),
    vcol: new THREE.MeshLambertMaterial({ vertexColors: true }),
    lampFront: new THREE.MeshBasicMaterial({ color: 0xfff3d6 }),
    lampRear: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    glow: new THREE.MeshBasicMaterial({ map: M.glowTexture(), color: 0xffd9a0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
    beam: new THREE.MeshBasicMaterial({ map: M.glowTexture(), color: 0xfff1cc, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
    lampHead: new THREE.MeshBasicMaterial({ color: 0x8c9096 }),
    signalLamp: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    stallLight: new THREE.MeshBasicMaterial({ color: 0x6b4a2a }),
    xmasLights: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    star: new THREE.MeshBasicMaterial({ color: 0xffd34d }),
    orloj: new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0x666666 }),
    rimDay: new THREE.MeshLambertMaterial({ vertexColors: true }),
    rimNight: new THREE.MeshBasicMaterial({ color: 0xff5fa2 }),
  };

  /** zimní koruna: průsvitné větvičky */
  const twigMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, depthWrite: false });

  // ---- statické vrstvy (přestaví se s ulicemi)
  const staticGroup = new THREE.Group();
  scene.add(staticGroup);
  let bx = 0, by = 0; // počátek statické geometrie
  const disposeGroup = (g: THREE.Object3D) => {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    g.clear();
  };

  // ---- dynamické modely (instance)
  const carGeos = M.CAR_TYPES.map((t) => M.carGeometry(t));
  const carMeshes = carGeos.map((g) => {
    const m = new THREE.InstancedMesh(g, mats.paintInst, MAX_CARS);
    m.frustumCulled = false;
    m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
    return m;
  });
  const frontGeo = M.lampGeometry(true), rearGeo = M.lampGeometry(false);
  const fronts = new THREE.InstancedMesh(frontGeo, mats.lampFront, MAX_CARS);
  const rears = new THREE.InstancedMesh(rearGeo, mats.lampRear, MAX_CARS);
  const beamGeo = new THREE.PlaneGeometry(4.5, 9);
  beamGeo.translate(0, 6.2, 0.08);
  const beams = new THREE.InstancedMesh(beamGeo, mats.beam, MAX_CARS);
  for (const m of [fronts, rears, beams]) {
    m.frustumCulled = false;
    m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
  }

  const pGeo = { torso: M.PERSON.torso(), head: M.PERSON.head(), hat: M.PERSON.hat(), leg: M.PERSON.leg(), arm: M.PERSON.arm() };
  const pm = (g: THREE.BufferGeometry, n: number) => {
    const m = new THREE.InstancedMesh(g, mats.plain, n);
    m.frustumCulled = false;
    m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
    return m;
  };
  const P = { torso: pm(pGeo.torso, MAX_PEOPLE), head: pm(pGeo.head, MAX_PEOPLE), hat: pm(pGeo.hat, MAX_PEOPLE), leg: pm(pGeo.leg, MAX_PEOPLE * 2), arm: pm(pGeo.arm, MAX_PEOPLE * 2) };

  // ruské kolo (otáčí se), kluziště, vánoční strom, orloj – skupiny, umístí se po sestavení ulic
  const wheel = (() => {
    const R = 16;
    const parts = M.wheelParts(R);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(parts.frame, mats.vcol));
    const rot = new THREE.Group();
    rot.position.set(0, 0, parts.hub);
    const rim = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(parts.rim, mats.rimDay);
    rot.add(rim);
    g.add(rot);
    const cabins = new THREE.InstancedMesh(parts.cabin, mats.paintInst, 24);
    cabins.frustumCulled = false;
    const cabCol = [0xd23b3b, 0xf2c230, 0x2f7fd1, 0x2fa65a, 0xe8e8e8, 0xe0702a];
    for (let k = 0; k < 24; k++) cabins.setColorAt(k, new THREE.Color(cabCol[k % cabCol.length]));
    g.add(cabins);
    g.visible = false;
    scene.add(g);
    return { g, rot, rim, cabins, R, hub: parts.hub, angle: 0 };
  })();
  const rink = (() => {
    const { ice, boards } = M.rinkGeometry(34, 19);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(ice, new THREE.MeshBasicMaterial({ vertexColors: true })), new THREE.Mesh(boards, mats.vcol));
    g.visible = false;
    scene.add(g);
    return { g, a: 34, b: 19, cx: 0, cy: 0, rot: 0 };
  })();
  const xmas = (() => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(M.xmasTreeGeometry(), mats.vcol));
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.9), mats.star);
    star.position.set(0, 0, 21.6);
    g.add(star);
    const n = 220;
    const lights = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 0), mats.xmasLights, n);
    const tmp = new THREE.Object3D();
    const cols = [0xffd27a, 0xffe9b8, 0xff6a5a, 0x7ac7ff];
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const z = 2.3 + t * 18.5;
      const r = (5.4 - t * 4.9) * 1.02;
      const a = t * Math.PI * 2 * 9;
      tmp.position.set(Math.cos(a) * r, Math.sin(a) * r, z);
      tmp.updateMatrix();
      lights.setMatrixAt(i, tmp.matrix);
      lights.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    }
    g.add(lights);
    g.visible = false;
    scene.add(g);
    return { g, lights };
  })();
  const orloj = (() => {
    const m = new THREE.Mesh(M.orlojGeometry(), mats.orloj);
    m.visible = false;
    scene.add(m);
    return m;
  })();
  const landmarks: { obj: THREE.Object3D; x: number; y: number; rot: number }[] = [];

  // ---- stav města
  let st: Streets | null = null;
  let buildAt: XY | null = null;
  let building = false;
  const cars: Car[] = [];
  const peds: Ped[] = [];
  let signals: Signal[] = [];
  const signalAt = new Map<number, Signal>();
  let signalHeads: { sig: Signal; road: number; mesh: number }[] = [];
  let signalLamps: THREE.InstancedMesh | null = null;
  let stalls: { x: number; y: number; fx: number; fy: number }[] = [];
  let windowsMesh: THREE.Mesh | null = null;
  let windowLit: Float32Array | null = null;
  let windowSeed: Float32Array | null = null;
  let lastWindows = 0;
  let stallLightsMesh: THREE.InstancedMesh | null = null;
  let lampGlow: THREE.InstancedMesh | null = null;
  let lampHeads: THREE.InstancedMesh | null = null;
  let crownMesh: THREE.InstancedMesh | null = null;
  let t0 = performance.now();

  // ---- sestavení ulic z dlaždic -----------------------------------------------------------
  function collect(): { lines: LineIn[]; buildings: (PolyIn & { tile: string })[]; landuse: PolyIn[]; points: PointIn[] } | null {
    const center = map.getCenter();
    const [cx, cy] = toLocal(center.lat, center.lng);
    const near = (pts: XY[]) => pts.some((p) => Math.abs(p[0] - cx) < BUILD_R + 60 && Math.abs(p[1] - cy) < BUILD_R + 60);
    type F = GeoJSON.Feature & { _x?: number; _y?: number; _z?: number };
    const get = (layer: string): F[] => {
      const all = map.querySourceFeatures("pm", { sourceLayer: layer }) as unknown as F[];
      let zmax = 0;
      for (const f of all) zmax = Math.max(zmax, f._z ?? 15);
      const seen = new Set<string>();
      return all.filter((f) => {
        if ((f._z ?? 15) !== zmax) return false;
        const g = f.geometry as GeoJSON.Geometry & { coordinates?: unknown };
        const k = `${f._x},${f._y},${f.id ?? ""},${JSON.stringify(g.type === "Point" ? g.coordinates : (g as GeoJSON.LineString).coordinates?.[0] ?? "")}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    };
    const conv = (c: GeoJSON.Position[]): XY[] => c.map((p) => toLocal(p[1], p[0]));
    const lines: LineIn[] = [];
    for (const f of get("roads")) {
      const p = f.properties ?? {};
      const g = f.geometry;
      const parts = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
      const rect = f._z !== undefined && f._x !== undefined && f._y !== undefined ? tileRect(f._z, f._x, f._y) : null;
      for (const c of parts) {
        const pts = conv(c);
        if (!near(pts)) continue;
        for (const piece of rect ? clipLine(pts, rect) : [pts])
          lines.push({ kind: String(p.kind ?? ""), detail: String(p.kind_detail ?? ""), oneway: p.oneway === "yes" || p.oneway === true, bridge: !!p.is_bridge, tunnel: !!p.is_tunnel, access: String(p.access ?? ""), pts: piece });
      }
    }
    const polys = (layer: string) => {
      const out: (PolyIn & { tile: string })[] = [];
      for (const f of get(layer)) {
        const g = f.geometry;
        const ps = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
        for (const rings of ps) {
          const rr = rings.map(conv);
          if (!rr[0] || !near(rr[0])) continue;
          // podzemní stavby (podzemní garáže, brněnské podzemí) se nepočítají
          if ((Number(f.properties?.layer) || 0) < 0) continue;
          out.push({ kind: String(f.properties?.kind ?? ""), rings: rr, height: Number(f.properties?.height) || undefined, tile: `${f._z},${f._x},${f._y}` });
        }
      }
      return out;
    };
    const points: PointIn[] = [];
    for (const f of get("pois")) {
      if (f.geometry.type !== "Point") continue;
      const p = conv([f.geometry.coordinates])[0];
      if (!near([p])) continue;
      points.push({ kind: String(f.properties?.kind ?? ""), name: String(f.properties?.name ?? ""), p });
    }
    if (!lines.length) return null;
    return { lines, buildings: polys("buildings").filter((b) => b.kind !== "building_part"), landuse: [...polys("landuse"), ...polys("landcover")], points };
  }

  function rebuild() {
    if (building || disposed) return;
    building = true;
    const t = performance.now();
    try {
      const data = collect();
      if (!data) return;
      const center = map.getCenter();
      const [cx, cy] = toLocal(center.lat, center.lng);
      terrainOn = !!map.getTerrain();
      eCache.clear();
      const next = buildStreets({ ...data, cx, cy });
      signalPoints = data.points.filter((p) => p.kind === "traffic_signals").map((p) => p.p);
      const old = st;
      st = next;
      buildAt = [cx, cy];
      bx = Math.round(cx / 50) * 50;
      by = Math.round(cy / 50) * 50;
      buildStatic(next, data.buildings);
      // agenti: převést na nové ulice, co nejde, zmizí
      if (old) remap(old, next);
      if (window.location.search.includes("mapdebug")) console.log(`[město 3D] sestaveno za ${Math.round(performance.now() - t)} ms: ${next.roads.length} silnic, ${next.walks.length} chodníků`);
    } catch (e) {
      console.warn("[město 3D]", e);
    } finally {
      building = false;
    }
  }

  function remap(old: Streets, next: Streets) {
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      const hit = next.roadAt(c.x, c.y, 4);
      if (!hit || c.turn) {
        cars.splice(i, 1);
        continue;
      }
      const dot = hit.dx * c.hx + hit.dy * c.hy;
      if (Math.abs(dot) < 0.7 || (hit.road.oneway && dot < 0)) {
        cars.splice(i, 1);
        continue;
      }
      c.road = hit.road.id;
      c.dir = dot > 0 ? 1 : -1;
      c.s = c.dir === 1 ? hit.s : hit.road.len - hit.s;
      c.lane = Math.min(c.lane, hit.road.lanes - 1);
      c.lat = hit.lat;
      c.next = null;
    }
    for (let i = peds.length - 1; i >= 0; i--) {
      const p = peds[i];
      if (p.mode === "walk") {
        const w = nearestWalk(next, p.x, p.y, 3);
        if (!w) {
          peds.splice(i, 1);
          continue;
        }
        p.walk = w.walk;
        p.s = w.s;
      }
      if (p.mode === "wait") p.mode = "go";
    }
    void old;
  }

  function nearestWalk(s: Streets, x: number, y: number, r: number): { walk: number; s: number } | null {
    let best: { walk: number; s: number; d: number } | null = null;
    s.walkGrid.near(x, y, r, ([wi, ws]) => {
      const p = sample(s.walks[wi].pts, s.walks[wi].cum, ws);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= r && (!best || d < best.d)) best = { walk: wi, s: ws, d };
    });
    return best;
  }

  // ---- statická geometrie ---------------------------------------------------------------
  function buildStatic(s: Streets, buildings: (PolyIn & { tile: string })[]) {
    disposeGroup(staticGroup);
    staticGroup.position.set(bx - ox, by - oy, 0);
    const L = lift();
    const layers: Record<"asphalt" | "bed" | "walk" | "mark" | "rail", number[]> = { asphalt: [], bed: [], walk: [], mark: [], rail: [] };
    const zAt = (x: number, y: number) => elev(x, y);
    /** pás mezi dvěma posunutými čarami */
    const ribbon = (out: number[], pts: XY[], a: number, b: number, dz: number, zf?: (i: number, n: number) => number) => {
      if (pts.length < 2) return;
      const d = densify(pts, 9);
      const A = offsetLine(d, a), B = offsetLine(d, b);
      for (let i = 1; i < d.length; i++) {
        const z0 = (zf ? zf(i - 1, d.length) : zAt(d[i - 1][0], d[i - 1][1])) + L + dz;
        const z1 = (zf ? zf(i, d.length) : zAt(d[i][0], d[i][1])) + L + dz;
        const q = [A[i - 1], B[i - 1], B[i], A[i]];
        const zs = [z0, z0, z1, z1];
        for (const k of [0, 1, 2, 0, 2, 3]) out.push(q[k][0] - bx, q[k][1] - by, zs[k]);
      }
    };
    /** kus čáry mezi vzdálenostmi s0 a s1 */
    const sub = (pts: XY[], cum: number[], s0: number, s1: number): XY[] => {
      if (s1 - s0 < 0.3) return [];
      const out: XY[] = [];
      const a = sample(pts, cum, s0);
      out.push([a.x, a.y]);
      for (let i = 1; i < pts.length - 1; i++) if (cum[i] > s0 && cum[i] < s1) out.push(pts[i]);
      const b = sample(pts, cum, s1);
      out.push([b.x, b.y]);
      return out;
    };
    for (const r of s.roads) {
      const zf = r.bridge
        ? (() => {
            const za = zAt(r.pts[0][0], r.pts[0][1]), zb = zAt(r.pts[r.pts.length - 1][0], r.pts[r.pts.length - 1][1]);
            return (i: number, n: number) => za + ((zb - za) * i) / Math.max(1, n - 1);
          })()
        : undefined;
      ribbon(layers.asphalt, r.pts, -r.edgeL, r.edgeR, 0, zf);
      const s0 = r.trimA, s1 = r.len - r.trimB;
      const mid = sub(r.pts, r.cum, s0, s1);
      if (mid.length > 1) {
        if (r.swR > 0) ribbon(layers.walk, mid, r.edgeR, r.edgeR + r.swR, 0.12, zf ? () => zf(0, 1) : undefined);
        if (r.swL > 0) ribbon(layers.walk, mid, -r.edgeL - r.swL, -r.edgeL, 0.12, zf ? () => zf(0, 1) : undefined);
      }
      // vodorovné značení
      const line = (off: number, w: number, dashed: boolean) => {
        if (s1 - s0 < 1) return;
        if (!dashed) {
          ribbon(layers.mark, mid, off - w / 2, off + w / 2, 0.02, zf ? () => zf(0, 1) : undefined);
          return;
        }
        for (let q = s0 + 1; q < s1 - 1; q += 9) ribbon(layers.mark, sub(r.pts, r.cum, q, Math.min(s1, q + 3)), off - w / 2, off + w / 2, 0.02, zf ? () => zf(0, 1) : undefined);
      };
      if (r.cls <= 3) {
        if (!r.oneway) {
          if (r.inner > 0) {
            line(r.inner, 0.15, false);
            line(-r.inner, 0.15, false);
          } else if (r.cls <= 2) line(0, 0.15, r.cls >= 2);
          for (let k = 1; k < r.lanes; k++) {
            line(r.inner + k * r.lw, 0.12, true);
            line(-(r.inner + k * r.lw), 0.12, true);
          }
        } else {
          for (let k = 1; k < r.lanes; k++) {
            const o = (laneOffset(r, 1, k - 1) + laneOffset(r, 1, k)) / 2;
            line(o, 0.12, true);
          }
          if (r.inner > 0) line(r.inner, 0.15, false);
        }
        // vodicí čára u parkování / okraje velkých silnic
        if (r.cls <= 1 || r.parkR) line(r.edgeR - (r.parkR ? 2.1 : 0.35), 0.12, r.parkR);
        if (r.cls <= 1 || r.parkL) line(-r.edgeL + (r.parkL ? 2.1 : 0.35), 0.12, r.parkL);
      }
    }
    // přechody (zebra) – kde pěšina „crossing“ protíná vozovku
    for (const w of s.walks) {
      if (!w.crossing) continue;
      const m = sample(w.pts, w.cum, w.len / 2);
      const hit = s.roadAt(m.x, m.y, 9);
      if (!hit) continue;
      const r = hit.road;
      const c = sample(r.pts, r.cum, hit.s);
      for (let o = -r.edgeL + 0.5; o <= r.edgeR - 0.5; o += 1.0) {
        const px = c.x + c.dy * (o + 0.25), py = c.y - c.dx * (o + 0.25);
        const z = zAt(px, py) + L + 0.025;
        const ax = c.dx * 1.6, ay = c.dy * 1.6, nx = c.dy * 0.25, ny = -c.dx * 0.25;
        const q: XY[] = [[px - ax - nx, py - ay - ny], [px - ax + nx, py - ay + ny], [px + ax + nx, py + ay + ny], [px + ax - nx, py + ay - ny]];
        for (const k of [0, 1, 2, 0, 2, 3]) layers.mark.push(q[k][0] - bx, q[k][1] - by, z);
      }
    }
    // koleje: dvě kolejnice a pás mezi nimi
    for (const rail of s.rails) {
      if (rail.length < 2) continue;
      ribbon(layers.bed, rail, -1.25, 1.25, 0.01);
      ribbon(layers.rail, rail, -0.76, -0.68, 0.035);
      ribbon(layers.rail, rail, 0.68, 0.76, 0.035);
    }
    for (const [k, arr] of Object.entries(layers) as [keyof typeof layers, number[]][]) {
      if (!arr.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3));
      const mesh = new THREE.Mesh(g, mats[k]);
      mesh.frustumCulled = false;
      staticGroup.add(mesh);
    }

    buildWindows(buildings);
    buildParked(s);
    buildTrees(s);
    buildLamps(s);
    buildSignals(s);
    placeLandmarks(s);
  }

  /** okna na fasádách (z ulice viditelné strany domů); v noci se část rozsvítí */
  function buildWindows(buildings: (PolyIn & { tile: string })[]) {
    const pos: number[] = [];
    const L = lift();
    const center = buildAt!;
    for (const b of buildings) {
      const ring = b.rings[0];
      if (!ring || ring.length < 4) continue;
      const h = b.height ?? 9;
      if (h < 4.5) continue;
      if (Math.hypot(ring[0][0] - center[0], ring[0][1] - center[1]) > 380) continue;
      const [tz, tx, ty] = b.tile.split(",").map(Number);
      const rect = Number.isFinite(tz) ? tileRect(tz, tx, ty) : null;
      // orientace obrysu (proti směru hodin → dům je vlevo od hran); ověřit bodem uvnitř
      let sgn = ringArea(ring) > 0 ? 1 : -1;
      {
        const a = ring[0], c = ring[1], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2;
        const ux = (c[0] - a[0]) / l, uy = (c[1] - a[1]) / l;
        if (pointInRing(mx + uy * sgn * 0.4, my - ux * sgn * 0.4, ring)) sgn = -sgn;
      }
      const floors = Math.max(1, Math.min(30, Math.floor((h - 1.2) / 3.2)));
      for (let i = 1; i < ring.length; i++) {
        const segs = rect ? clipLine([ring[i - 1], ring[i]], rect) : [[ring[i - 1], ring[i]]];
        for (const [a, c] of segs) {
          const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
          if (len < 3.4) continue;
          const ux = (c[0] - a[0]) / len, uy = (c[1] - a[1]) / len;
          // normála ven z domu
          const nx = uy * sgn, ny = -ux * sgn;
          const nWin = Math.floor((len - 1) / 3.1);
          if (nWin < 1) continue;
          const step = len / nWin;
          const zb = elev((a[0] + c[0]) / 2, (a[1] + c[1]) / 2) + L;
          for (let f = 0; f < floors; f++) {
            const z0 = zb + 1.3 + f * 3.2, z1 = z0 + 1.55;
            if (z1 > zb + h - 0.4) break;
            for (let k = 0; k < nWin; k++) {
              const m = (k + 0.5) * step;
              const px = a[0] + ux * m + nx * 0.06, py = a[1] + uy * m + ny * 0.06;
              const hw = 0.62;
              const p0: XY = [px - ux * hw, py - uy * hw], p1: XY = [px + ux * hw, py + uy * hw];
              const q = [[p0, z0], [p1, z0], [p1, z1], [p0, z1]] as const;
              for (const j of [0, 1, 2, 0, 2, 3]) pos.push(q[j][0][0] - bx, q[j][0][1] - by, q[j][1]);
            }
          }
        }
      }
      if (pos.length > 9 * 2 * 3 * 26000) break;
    }
    if (!pos.length) {
      windowsMesh = null;
      return;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const n = pos.length / 18;
    windowSeed = new Float32Array(n);
    for (let i = 0; i < n; i++) windowSeed[i] = hash(pos[i * 18], pos[i * 18 + 1], pos[i * 18 + 2]);
    windowLit = new Float32Array(pos.length);
    g.setAttribute("color", new THREE.BufferAttribute(windowLit, 3));
    windowsMesh = new THREE.Mesh(g, mats.windows);
    windowsMesh.frustumCulled = false;
    staticGroup.add(windowsMesh);
    lastWindows = 0;
    paintWindows();
  }

  /** barva oken: ve dne tmavé sklo, v noci podle hodiny rozsvícená (víc večer, málo hluboko v noci) */
  function paintWindows() {
    if (!windowsMesh || !windowLit || !windowSeed) return;
    const d = new Date();
    const h = d.getHours() + d.getMinutes() / 60;
    const evening = h >= 17 && h < 23 ? 0.55 : h >= 23 || h < 1 ? 0.3 : h < 5 ? 0.06 : h < 8 ? 0.35 : 0.12;
    const frac = dark > 0.15 ? evening : 0;
    const warm = new THREE.Color(0xffd79a), cool = new THREE.Color(0xcfe2ff), glassDay = new THREE.Color(0x3a4652), glassNight = new THREE.Color(0x1a1f26);
    const glass = dark > 0.5 ? glassNight : glassDay;
    const tv = Math.floor(Date.now() / 30_000);
    const c = new THREE.Color();
    for (let i = 0; i < windowSeed.length; i++) {
      const sd = windowSeed[i];
      // každé okno má svůj „čas“ rozsvícení – postupně se mění, ne všechna naráz
      const lit = sd < frac;
      if (lit) {
        c.copy(hash(sd, tv % 7) > 0.85 ? cool : warm).multiplyScalar(0.75 + 0.25 * hash(sd, 3));
      } else c.copy(glass).multiplyScalar(0.85 + 0.3 * hash(sd, 5));
      for (let v = 0; v < 6; v++) {
        windowLit[i * 18 + v * 3] = c.r;
        windowLit[i * 18 + v * 3 + 1] = c.g;
        windowLit[i * 18 + v * 3 + 2] = c.b;
      }
    }
    (windowsMesh.geometry.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
    lastWindows = Date.now();
  }

  const tmp = new THREE.Object3D();
  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: { x: number; y: number; z: number; rot: number; sx?: number; sy?: number; sz?: number; color?: number | THREE.Color }[]) => {
    if (!list.length) return null;
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    m.frustumCulled = false;
    list.forEach((it, i) => {
      tmp.position.set(it.x - bx, it.y - by, it.z);
      tmp.rotation.set(0, 0, it.rot);
      tmp.scale.set(it.sx ?? 1, it.sy ?? it.sx ?? 1, it.sz ?? it.sx ?? 1);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
      if (it.color !== undefined) m.setColorAt(i, it.color instanceof THREE.Color ? it.color : new THREE.Color(it.color));
    });
    staticGroup.add(m);
    return m;
  };

  function carColor(seed: number): THREE.Color {
    let r = seed;
    for (const [c, w] of M.CAR_COLORS) {
      r -= w;
      if (r <= 0) return new THREE.Color(c);
    }
    return new THREE.Color(M.CAR_COLORS[0][0]);
  }
  function carType(seed: number): number {
    let r = seed;
    for (let i = 0; i < M.CAR_TYPES.length; i++) {
      r -= M.CAR_TYPES[i].weight;
      if (r <= 0) return i;
    }
    return 0;
  }

  /** zaparkovaná auta podél obrubníku v obytných ulicích (v noci jich je víc) */
  function buildParked(s: Streets) {
    const per: { x: number; y: number; z: number; rot: number; color: THREE.Color }[][] = M.CAR_TYPES.map(() => []);
    const h = new Date().getHours();
    const occupancy = h >= 19 || h < 7 ? 0.88 : 0.68;
    const L = lift();
    for (const r of s.roads) {
      for (const side of [1, -1] as const) {
        if (side === 1 ? !r.parkR : !r.parkL) continue;
        const off = side === 1 ? r.edgeR - 1.05 : -(r.edgeL - 1.05);
        for (let q = r.trimA + 6; q < r.len - r.trimB - 6; q += 5.6) {
          const p = sample(r.pts, r.cum, q);
          const x = p.x + p.dy * off, y = p.y - p.dx * off;
          if (hash(x, y) > occupancy) continue;
          if (s.facade(x, y, 1.0)) continue;
          // na pravé straně po směru kreslení, na levé (obousměrka) opačně
          const back = side === -1 && !r.oneway;
          const t = carType(hash(x, y, 2));
          per[t].push({ x, y, z: elev(x, y) + L, rot: Math.atan2(p.dy, p.dx) - Math.PI / 2 + (back ? Math.PI : 0) + (hash(x, y, 4) - 0.5) * 0.05, color: carColor(hash(x, y, 3)) });
        }
      }
    }
    per.forEach((list, t) => instanced(carGeos[t], mats.paintInst, list));
  }

  /** stromy: body stromů z mapy + výsadba v parcích; v zimě listnáče holé */
  function buildTrees(s: Streets) {
    const se = season(new Date());
    const crowns: { x: number; y: number; z: number; rot: number; sx: number; color: THREE.Color }[] = [];
    const trunks: { x: number; y: number; z: number; rot: number; sx: number }[] = [];
    const firs: { x: number; y: number; z: number; rot: number; sx: number; color: number }[] = [];
    const bare: { x: number; y: number; z: number; rot: number; sx: number }[] = [];
    const center = buildAt!;
    const L = lift();
    const add = (x: number, y: number) => {
      if (crowns.length + firs.length > 1100) return;
      const k = hash(x, y, 7);
      const sc = 0.75 + hash(x, y, 8) * 0.6;
      const z = elev(x, y) + L;
      if (k < 0.18) {
        firs.push({ x, y, z, rot: k * 20, sx: sc, color: 0x2b4a32 });
        return;
      }
      if (se === "winter") {
        // holý listnáč: větve + řídké „chmýří“ větviček
        bare.push({ x, y, z, rot: k * 40, sx: sc });
        crowns.push({ x, y, z, rot: k * 6, sx: sc * 0.92, color: new THREE.Color(0x6e6252).lerp(new THREE.Color(0x857868), hash(x, y, 9)) });
        return;
      }
      trunks.push({ x, y, z, rot: 0, sx: sc });
      const leaf =
        se === "autumn"
            ? new THREE.Color([0xc4782a, 0xd9a43a, 0x9a6a2a, 0x7b8a3a][Math.floor(hash(x, y, 9) * 4)])
            : se === "spring"
              ? new THREE.Color(0x7fb35a).lerp(new THREE.Color(0xa9cf74), hash(x, y, 9))
              : new THREE.Color(0x4f7d3a).lerp(new THREE.Color(0x6b9a48), hash(x, y, 9));
      crowns.push({ x, y, z, rot: k * 6, sx: sc, color: leaf });
    };
    for (const t of s.trees) if (Math.hypot(t[0] - center[0], t[1] - center[1]) < BUILD_R && !s.inBuilding(t[0], t[1])) add(t[0], t[1]);
    for (const p of s.parks) {
      const ring = p.rings[0];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of ring) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      const dense = p.kind === "forest" || p.kind === "wood" ? 6 : p.kind === "grass" ? 22 : 10;
      for (let gx = Math.floor(x0 / dense) * dense; gx < x1; gx += dense)
        for (let gy = Math.floor(y0 / dense) * dense; gy < y1; gy += dense) {
          const x = gx + hash(gx, gy) * dense * 0.8, y = gy + hash(gy, gx) * dense * 0.8;
          if (Math.hypot(x - center[0], y - center[1]) > BUILD_R) continue;
          if (hash(x, y, 11) < 0.25) continue;
          if (!pointInRing(x, y, ring)) continue;
          // ne na cestě
          let onPath = false;
          s.walkGrid.near(x, y, 2.5, ([wi, ws]) => {
            if (onPath) return;
            const q = sample(s.walks[wi].pts, s.walks[wi].cum, ws);
            if (Math.hypot(q.x - x, q.y - y) < 2.6) onPath = true;
          });
          if (onPath || !s.free(x, y, 1.5)) continue;
          add(x, y);
        }
    }
    instanced(M.trunkGeometry(), new THREE.MeshLambertMaterial({ color: 0x5a4632 }), trunks);
    instanced(M.bareTreeGeometry(), new THREE.MeshLambertMaterial({ color: 0x4a3f35 }), bare);
    crownMesh = instanced(M.crownGeometry(), se === "winter" ? twigMat : mats.plain, crowns);
    instanced(M.coniferGeometry(), mats.paintInst, firs.map((f) => ({ ...f, color: new THREE.Color(f.color) })));
  }

  /** pouliční lampy po ~30 m na okraji chodníku; v noci svítí a dělají světlé kruhy */
  function buildLamps(s: Streets) {
    const poles: { x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number }[] = [];
    const heads: { x: number; y: number; z: number; rot: number }[] = [];
    const glows: { x: number; y: number; z: number; rot: number; sx: number }[] = [];
    const center = buildAt!;
    const L = lift();
    for (const r of s.roads) {
      if (r.cls > 3) continue;
      const hgt = r.cls <= 1 ? 9 : 6.5;
      let side: 1 | -1 = hash(r.pts[0][0], r.pts[0][1]) > 0.5 ? 1 : -1;
      for (let q = r.trimA + 8; q < r.len - r.trimB - 4; q += 30) {
        const p = sample(r.pts, r.cum, q);
        if (Math.hypot(p.x - center[0], p.y - center[1]) > BUILD_R) continue;
        const sw = side === 1 ? r.swR : r.swL;
        const edge = side === 1 ? r.edgeR : r.edgeL;
        const off = (edge + Math.min(0.6, sw * 0.3 + 0.25)) * side;
        const x = p.x + p.dy * off, y = p.y - p.dx * off;
        side = (r.oneway || r.cls >= 3 ? side : -side) as 1 | -1;
        if (s.inBuilding(x, y)) continue;
        const z = elev(x, y) + L;
        // rameno lampy míří do silnice
        const toRoad = Math.atan2(p.dx * off, -p.dy * off);
        poles.push({ x, y, z, rot: 0, sx: 1, sy: 1, sz: hgt });
        heads.push({ x, y, z: z + hgt, rot: toRoad - Math.PI / 2 });
        const gx = x - p.dy * off * 0.25, gy = y + p.dx * off * 0.25;
        glows.push({ x: gx, y: gy, z: elev(gx, gy) + L + 0.06, rot: 0, sx: hgt * 1.5 });
      }
      if (poles.length > 700) break;
    }
    instanced(M.lampPoleGeometry(), new THREE.MeshLambertMaterial({ color: 0x3d4247 }), poles);
    lampHeads = instanced(M.lampHeadGeometry(), mats.lampHead, heads);
    const glowGeo = new THREE.PlaneGeometry(1, 1);
    lampGlow = instanced(glowGeo, mats.glow, glows);
    if (lampGlow) lampGlow.renderOrder = 2;
  }

  /** semafory: z bodů „traffic_signals“ v mapě; řízení po osách křižovatky */
  function buildSignals(s: Streets) {
    signals = [];
    signalAt.clear();
    signalHeads = [];
    signalLamps = null;
    const L = lift();
    const poles: { x: number; y: number; z: number; rot: number }[] = [];
    const lamps: { x: number; y: number; z: number; rot: number; color: number }[] = [];
    for (const sp of signalPoints) {
      // nejbližší křižovatka
      let best = -1, bd = 22;
      s.nodes.forEach((n, i) => {
        if (n.deg < 3) return;
        const d = Math.hypot(n.x - sp[0], n.y - sp[1]);
        if (d < bd) (bd = d), (best = i);
      });
      if (best < 0 || signalAt.has(best)) continue;
      const n = s.nodes[best];
      const roadsAt = s.roads.filter((r) => r.a === best || r.b === best);
      if (roadsAt.length < 3) continue;
      const ang = (r: Road) => {
        const p = r.a === best ? sample(r.pts, r.cum, Math.min(8, r.len)) : sample(r.pts, r.cum, Math.max(0, r.len - 8));
        return Math.atan2(p.y - n.y, p.x - n.x);
      };
      const a0 = ang(roadsAt[0]);
      const group = new Map<number, 0 | 1>();
      for (const r of roadsAt) group.set(r.id, Math.abs(Math.cos(ang(r) - a0)) > 0.707 ? 0 : 1);
      const sig: Signal = { node: best, group, offset: hash(n.x, n.y) * 50 };
      signals.push(sig);
      signalAt.set(best, sig);
      // hlava semaforu vpravo před stopčárou pro každý vjezd
      for (const r of roadsAt) {
        const into: 1 | -1 = r.b === best ? 1 : -1;
        if (r.oneway && into === -1) continue;
        const sStop = r.len - jEnd(r, into) - 0.8;
        const pose = roadPose(r, into, Math.max(0, sStop), 0);
        const off = (into === 1 ? r.edgeR : r.edgeL) + 0.5;
        const x = pose.x + pose.hy * off, y = pose.y - pose.hx * off;
        const z = elev(x, y) + L;
        const rot = Math.atan2(pose.hy, pose.hx) - Math.PI / 2 + Math.PI;
        poles.push({ x, y, z, rot });
        lamps.push({ x: x - pose.hx * 0.17, y: y - pose.hy * 0.17, z: z + 2.62, rot, color: 0xff0000 });
        signalHeads.push({ sig, road: r.id, mesh: lamps.length - 1 });
      }
    }
    instanced(M.signalGeometry(), mats.vcol, poles);
    const lampGeo = new THREE.SphereGeometry(0.11, 8, 6);
    signalLamps = instanced(lampGeo, mats.signalLamp, lamps);
  }
  let signalPoints: XY[] = [];

  /** stav semaforu pro vjezd z dané silnice: 0 zelená, 1 oranžová, 2 červená */
  function signalState(sig: Signal, road: number, t: number): 0 | 1 | 2 {
    const g = sig.group.get(road) ?? 0;
    const c = (t + sig.offset) % 50;
    const local = g === 0 ? c : (c + 25) % 50;
    return local < 21 ? 0 : local < 24 ? 1 : 2;
  }

  /** ruské kolo, kluziště, strom, stánky, orloj – na volném místě u daného bodu */
  function findFree(s: Streets, lat: number, lon: number, clear: number, maxR: number): XY | null {
    const [x0, y0] = toLocal(lat, lon);
    for (let r = 0; r <= maxR; r += 2) {
      const steps = Math.max(1, Math.round((r * Math.PI * 2) / 3));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2;
        const x = x0 + Math.cos(a) * r, y = y0 + Math.sin(a) * r;
        if (s.free(x, y, clear)) return [x, y];
      }
    }
    return null;
  }
  function areaFree(s: Streets, x: number, y: number, rx: number, ry: number, rot: number, clear: number): boolean {
    const c = Math.cos(rot), sn = Math.sin(rot);
    for (const [u, v] of [[0, 0], [rx, 0], [-rx, 0], [0, ry], [0, -ry], [rx, ry], [-rx, ry], [rx, -ry], [-rx, -ry]]) {
      if (!s.free(x + u * c - v * sn, y + u * sn + v * c, clear)) return false;
    }
    return true;
  }
  function roadAxis(s: Streets, x: number, y: number): number {
    const r = s.roadAt(x, y, 90);
    return r ? Math.atan2(r.dy, r.dx) : 0;
  }

  function placeLandmarks(s: Streets) {
    landmarks.length = 0;
    const d = new Date();
    const inRange = (x: number, y: number) => Math.hypot(x - buildAt![0], y - buildAt![1]) < BUILD_R;
    // orloj (celoročně)
    {
      const [x, y] = toLocal(PLACES.orloj.lat, PLACES.orloj.lon);
      orloj.visible = inRange(x, y) && !s.inBuilding(x, y);
      landmarks.push({ obj: orloj, x, y, rot: 0 });
    }
    const advent = adventDecorOn(d);
    // vánoční strom na náměstí Svobody
    xmas.g.visible = false;
    if (advent) {
      const p = findFree(s, PLACES.stromSvobody.lat, PLACES.stromSvobody.lon, 5.5, 24);
      if (p && inRange(p[0], p[1])) {
        xmas.g.visible = true;
        landmarks.push({ obj: xmas.g, x: p[0], y: p[1], rot: 0 });
      }
    }
    // kluziště a ruské kolo na Moraváku
    rink.g.visible = false;
    wheel.g.visible = false;
    if (advent) {
      const [mx, my] = toLocal(PLACES.moravakDolni.lat, PLACES.moravakDolni.lon);
      const axis = roadAxis(s, mx, my);
      outer: for (let r = 0; r <= 30; r += 3)
        for (let k = 0; k < Math.max(1, r * 2); k++) {
          const a = (k / Math.max(1, r * 2)) * Math.PI * 2;
          const x = mx + Math.cos(a) * r, y = my + Math.sin(a) * r;
          if (inRange(x, y) && areaFree(s, x, y, 18, 10.5, axis, 1)) {
            rink.g.visible = true;
            rink.cx = x;
            rink.cy = y;
            rink.rot = axis;
            landmarks.push({ obj: rink.g, x, y, rot: axis });
            break outer;
          }
        }
      const [hx, hy] = toLocal(PLACES.moravakHorni.lat, PLACES.moravakHorni.lon);
      const wAxis = roadAxis(s, hx, hy);
      outer2: for (let r = 0; r <= 40; r += 3)
        for (let k = 0; k < Math.max(1, r * 2); k++) {
          const a = (k / Math.max(1, r * 2)) * Math.PI * 2;
          const x = hx + Math.cos(a) * r, y = hy + Math.sin(a) * r;
          if (rink.g.visible && Math.hypot(x - rink.cx, y - rink.cy) < 30) continue;
          if (inRange(x, y) && areaFree(s, x, y, 9, 5, wAxis, 1.5)) {
            wheel.g.visible = true;
            landmarks.push({ obj: wheel.g, x, y, rot: wAxis });
            break outer2;
          }
        }
    }
    // vánoční stánky
    stalls = [];
    if (marketsOn(d)) {
      for (const mk of MARKETS) {
        const [cx, cy] = toLocal(mk.at.lat, mk.at.lon);
        if (!inRange(cx, cy)) continue;
        const axis = roadAxis(s, cx, cy);
        const ux = Math.cos(axis), uy = Math.sin(axis);
        const cand: { x: number; y: number; fx: number; fy: number; d: number }[] = [];
        for (let row = -6; row <= 6; row++)
          for (let col = -12; col <= 12; col++) {
            // dvojřady zády k sobě, mezi nimi ulička 6 m
            const pair = Math.floor(row / 2), back = ((row % 2) + 2) % 2;
            const v = pair * 10.5 + back * 2.4;
            const u = col * 3.3;
            const x = cx + ux * u - uy * v, y = cy + uy * u + ux * v;
            if (Math.hypot(x - cx, y - cy) > mk.r) continue;
            if (!s.free(x, y, 2.2)) continue;
            if (landmarks.some((l) => l.obj !== orloj && Math.hypot(l.x - x, l.y - y) < (l.obj === wheel.g ? 14 : l.obj === rink.g ? 21 : 9))) continue;
            if (Math.hypot(x - landmarks[0].x, y - landmarks[0].y) < 5) continue;
            // čelo stánku do uličky: dvojice řad stojí zády k sobě
            const f = back ? 1 : -1;
            cand.push({ x, y, fx: -uy * f, fy: ux * f, d: Math.hypot(x - cx, y - cy) });
          }
        cand.sort((a, b) => a.d - b.d);
        for (const c of cand.slice(0, mk.n)) stalls.push({ x: c.x, y: c.y, fx: c.fx, fy: c.fy });
      }
    }
    if (stalls.length) {
      const L = lift();
      const items = stalls.map((p) => ({ x: p.x, y: p.y, z: elev(p.x, p.y) + L, rot: Math.atan2(p.fy, p.fx) - Math.PI / 2 }));
      instanced(M.stallGeometry(), mats.vcol, items);
      const roofCols = [0x8e2a22, 0x2f4f3a, 0x7a2a2a, 0x5a3a24];
      instanced(M.stallRoofGeometry(), mats.paintInst, items.map((it, i) => ({ ...it, color: new THREE.Color(roofCols[i % roofCols.length]) })));
      stallLightsMesh = instanced(M.stallLightGeometry(), mats.stallLight, items);
    } else stallLightsMesh = null;
  }

  // ---- auta ---------------------------------------------------------------------------
  function chooseNext(c: Car): Car["next"] {
    const s = st!;
    const r = s.roads[c.road];
    const node = s.nodes[c.dir === 1 ? r.b : r.a];
    const end = roadPose(r, c.dir, r.len, 0);
    const cands = node.out.filter((o) => o.road !== c.road);
    if (!cands.length) return null;
    const scored = cands.map((o) => {
      const q = s.roads[o.road];
      const h = roadPose(q, o.dir, Math.min(6, q.len), 0);
      const h0 = roadPose(q, o.dir, 0, 0);
      const ox = h.x - h0.x, oy = h.y - h0.y, l = Math.hypot(ox, oy) || 1;
      const dot = (end.hx * ox + end.hy * oy) / l;
      const cross = (end.hx * oy - end.hy * ox) / l;
      return { o, q, dot, cross };
    });
    const ch = weighted(scored, (x) => (x.dot > 0.7 ? 3 : x.dot > -0.35 ? 1 : 0.08) * CLS_W[x.q.cls] * (x.q.len < 6 ? 0.5 : 1));
    if (!ch) return null;
    const lanes = ch.q.lanes;
    const lane = ch.dot > 0.7 ? Math.min(c.lane, lanes - 1) : ch.cross < 0 ? lanes - 1 : 0;
    return { road: ch.o.road, dir: ch.o.dir, lane };
  }

  function spawnCar(initial: boolean): boolean {
    const s = st!;
    const center = map.getCenter();
    const [cx, cy] = toLocal(center.lat, center.lng);
    const road = weighted(s.roads, (r) => {
      const m = sample(r.pts, r.cum, r.len / 2);
      const d = Math.hypot(m.x - cx, m.y - cy);
      if (d > SIM_R) return 0;
      // nové auto spíš dál od středu pohledu (nevyskakuje před očima)
      const far = initial ? 1 : d > 160 ? 1 : 0.15;
      return r.len * CLS_W[r.cls] * far * (r.len > 2 * Math.max(r.trimA, r.trimB) + 6 ? 1 : 0);
    });
    if (!road) return false;
    const dir: 1 | -1 = road.oneway ? 1 : Math.random() < 0.5 ? 1 : -1;
    const lane = Math.floor(Math.random() * road.lanes);
    const s0 = jStart(road, dir), s1 = road.len - jEnd(road, dir);
    if (s1 - s0 < 2) return false;
    const sPos = rand(s0, s1);
    const lat = laneOffset(road, dir, lane);
    const p = roadPose(road, dir, sPos, lat);
    if (Math.hypot(p.x - cx, p.y - cy) > SIM_R) return false;
    for (const o of obstacles) if (Math.hypot(o.x - p.x, o.y - p.y) < o.hl + 6) return false;
    const t = carType(Math.random());
    const car: Car = {
      type: t,
      color: carColor(Math.random()),
      road: road.id,
      dir,
      s: sPos,
      lane,
      lat,
      turn: null,
      next: null,
      v: initial ? VMAX[road.cls] * 0.6 : 0,
      vmax: VMAX[road.cls] * rand(0.85, 1.08),
      brake: false,
      wait: 0,
      ghost: 0,
      x: p.x,
      y: p.y,
      hx: p.hx,
      hy: p.hy,
      z: 0,
      alpha: initial ? 1 : 0,
      dying: false,
    };
    cars.push(car);
    obstacles.push({ x: p.x, y: p.y, c: p.hx, s: p.hy, hl: M.CAR_TYPES[t].L / 2, hw: M.CAR_TYPES[t].W / 2, kind: 0, car });
    return true;
  }

  /** bod d metrů před autem po jeho plánované cestě */
  function ahead(c: Car, d: number): { x: number; y: number; hx: number; hy: number } {
    const s = st!;
    const r = s.roads[c.road];
    if (c.turn) {
      const rem = (1 - c.turn.u) * c.turn.len;
      if (d <= rem) return bez(c.turn, c.turn.u + d / c.turn.len);
      const q = s.roads[c.turn.road];
      return roadPose(q, c.turn.dir, Math.min(q.len, c.turn.s2 + d - rem), laneOffset(q, c.turn.dir, c.turn.lane));
    }
    const endS = r.len - jEnd(r, c.dir);
    const rem1 = endS - c.s;
    if (d <= rem1 || !c.next) return roadPose(r, c.dir, Math.min(r.len, c.s + d), c.lat);
    const q = s.roads[c.next.road];
    const s2 = jStart(q, c.next.dir);
    const p0 = roadPose(r, c.dir, endS, laneOffset(r, c.dir, c.lane));
    const p2 = roadPose(q, c.next.dir, s2, laneOffset(q, c.next.dir, c.next.lane));
    const tl = Math.hypot(p2.x - p0.x, p2.y - p0.y) * 1.1 + 0.5;
    const d2 = d - rem1;
    if (d2 <= tl) {
      const u = d2 / tl;
      return { x: p0.x + (p2.x - p0.x) * u, y: p0.y + (p2.y - p0.y) * u, hx: p0.hx, hy: p0.hy };
    }
    return roadPose(q, c.next.dir, Math.min(q.len, s2 + d2 - tl), laneOffset(q, c.next.dir, c.next.lane));
  }

  // překážky (auta, MHD, chodci na vozovce) v mřížce po 8 m
  let obstacles: Obstacle[] = [];
  let oGrid = new Grid<Obstacle>(8);

  function stepCars(dt: number, tSig: number) {
    const s = st!;
    const center = map.getCenter();
    const [cx, cy] = toLocal(center.lat, center.lng);
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      const r = s.roads[c.road];
      const T = M.CAR_TYPES[c.type];
      if (c.dying) {
        c.alpha -= dt * 2.5;
        if (c.alpha <= 0) cars.splice(i, 1);
        continue;
      }
      c.alpha = Math.min(1, c.alpha + dt * 2);
      if (Math.hypot(c.x - cx, c.y - cy) > SIM_R + 60) {
        cars.splice(i, 1);
        continue;
      }
      if (!c.turn && !c.next && c.s > r.len - jEnd(r, c.dir) - 45) c.next = chooseNext(c);
      // rychlost: volná jízda, oblouk, překážky, semafor
      let vt = c.vmax;
      if (c.turn) {
        const t = c.turn;
        const turnAng = Math.acos(Math.max(-1, Math.min(1, (t.c[0] - t.p0[0]) * (t.p2[0] - t.c[0]) + (t.c[1] - t.p0[1]) * (t.p2[1] - t.c[1])) / ((Math.hypot(t.c[0] - t.p0[0], t.c[1] - t.p0[1]) || 1) * (Math.hypot(t.p2[0] - t.c[0], t.p2[1] - t.c[1]) || 1))));
        vt = Math.min(vt, turnAng > 0.6 ? 4.6 : 8);
      } else {
        const toEnd = r.len - jEnd(r, c.dir) - c.s;
        // zpomalit před odbočením
        if (c.next) {
          const q = s.roads[c.next.road];
          const p0 = roadPose(r, c.dir, r.len, 0), p1 = roadPose(q, c.next.dir, 0, 0);
          const dot = p0.hx * p1.hx + p0.hy * p1.hy;
          if (dot < 0.8) vt = Math.min(vt, Math.sqrt(4.6 * 4.6 + 2 * 2.2 * Math.max(0, toEnd)));
        } else vt = Math.min(vt, Math.sqrt(2 * 3 * Math.max(0, toEnd)) + 1.2);
        // semafor
        const sig = signalAt.get(c.dir === 1 ? r.b : r.a);
        if (sig) {
          const stt = signalState(sig, r.id, tSig);
          const stopD = toEnd - 0.8;
          if (stt === 2 || (stt === 1 && stopD > (c.v * c.v) / (2 * 4) + 1)) vt = Math.min(vt, Math.sqrt(2 * 4 * Math.max(0, stopD - 0.5)));
        }
      }
      // překážky před autem
      const look = Math.min(55, 4 + c.v * 1.3 + (c.v * c.v) / 8);
      let hitD = Infinity;
      for (let d = T.L / 2 + 0.6; d <= T.L / 2 + look; d += 1.8) {
        const q = ahead(c, d);
        let hit = false;
        oGrid.near(q.x, q.y, 7, (o) => {
          if (hit || o.car === c) return;
          const dx = q.x - o.x, dy = q.y - o.y;
          const al = dx * o.c + dy * o.s, la = -dx * o.s + dy * o.c;
          if (Math.abs(al) > o.hl + 0.5 || Math.abs(la) > o.hw + 0.8) return;
          if (o.kind === 0) {
            if (c.ghost > 0) return;
            const dot = o.c * c.hx + o.s * c.hy;
            if (dot < 0.5) {
              // křížící se auta: přednost zprava; protijedoucí jen těsně
              const rx = o.x - c.x, ry = o.y - c.y;
              const left = c.hx * ry - c.hy * rx > 0;
              const other = o.car!;
              if (dot < -0.7 && d > 5) return;
              if (left && !(other.turn && !c.turn)) return;
            }
          }
          hit = true;
        });
        if (hit) {
          hitD = d - T.L / 2;
          break;
        }
      }
      if (hitD < Infinity) vt = Math.min(vt, Math.sqrt(2 * 4.5 * Math.max(0, hitD - 1.6)));
      const prev = c.v;
      c.v = vt > c.v ? Math.min(vt, c.v + 2.2 * dt) : Math.max(vt, c.v - (vt < c.v - 3 ? 7.5 : 4.5) * dt);
      c.v = Math.max(0, c.v);
      c.brake = c.v < prev - 0.05 * dt * 60 || c.v < 0.3;
      if (c.v < 0.3 && hitD < Infinity) c.wait += dt;
      else c.wait = 0;
      if (c.wait > 6) {
        c.ghost = 2.2;
        c.wait = 0;
      }
      c.ghost = Math.max(0, c.ghost - dt);
      // pohyb
      if (c.turn) {
        c.turn.u += (c.v * dt) / c.turn.len;
        if (c.turn.u >= 1) {
          const t = c.turn;
          c.road = t.road;
          c.dir = t.dir;
          c.lane = t.lane;
          c.s = t.s2 + (t.u - 1) * t.len;
          c.lat = laneOffset(s.roads[t.road], t.dir, t.lane);
          c.turn = null;
          c.next = null;
        }
      } else {
        c.s += c.v * dt;
        const want = laneOffset(r, c.dir, c.lane);
        c.lat += Math.max(-1.2 * dt, Math.min(1.2 * dt, want - c.lat));
        const endS = r.len - jEnd(r, c.dir);
        if (c.s >= endS) {
          if (!c.next) c.next = chooseNext(c);
          if (c.next) {
            const q = s.roads[c.next.road];
            const p0 = roadPose(r, c.dir, endS, c.lat);
            const s2 = jStart(q, c.next.dir);
            const p2 = roadPose(q, c.next.dir, s2, laneOffset(q, c.next.dir, c.next.lane));
            c.turn = makeTurn(p0, p2, c.next.road, c.next.dir, c.next.lane, s2);
          } else if (!r.oneway) {
            // slepá ulice: otočit se
            const back: 1 | -1 = c.dir === 1 ? -1 : 1;
            const p0 = roadPose(r, c.dir, endS, c.lat);
            const s2 = Math.min(r.len - 1, r.len - endS);
            const p2 = roadPose(r, back, s2, laneOffset(r, back, 0));
            c.turn = makeTurn(p0, p2, r.id, back, 0, s2);
          } else c.dying = true;
        }
      }
      const pose = c.turn ? bez(c.turn, Math.min(1, c.turn.u)) : roadPose(s.roads[c.road], c.dir, c.s, c.lat);
      c.x = pose.x;
      c.y = pose.y;
      // směr natáčet plynule
      const k = Math.min(1, dt * 10);
      c.hx += (pose.hx - c.hx) * k;
      c.hy += (pose.hy - c.hy) * k;
      const l = Math.hypot(c.hx, c.hy) || 1;
      c.hx /= l;
      c.hy /= l;
      // šalina / autobus „přes“ auto (MHD jede podle GPS a auta neobjíždí) → auto zmizí
      for (const o of obstacles) {
        if (o.kind !== 1) continue;
        const dx = c.x - o.x, dy = c.y - o.y;
        if (Math.abs(dx * o.c + dy * o.s) < o.hl + 0.3 && Math.abs(-dx * o.s + dy * o.c) < o.hw + 0.6) {
          c.dying = true;
          break;
        }
      }
      const rr = s.roads[c.turn ? c.turn.road : c.road];
      if (rr.bridge && !c.turn) {
        const za = elev(rr.pts[0][0], rr.pts[0][1]), zb = elev(rr.pts[rr.pts.length - 1][0], rr.pts[rr.pts.length - 1][1]);
        const u = c.dir === 1 ? c.s / rr.len : 1 - c.s / rr.len;
        c.z = za + (zb - za) * u;
      } else c.z = elev(c.x, c.y);
    }
  }

  // ---- chodci ---------------------------------------------------------------------------
  function newPed(x: number, y: number): Ped {
    const winter = season(new Date()) === "winter" || season(new Date()) === "autumn";
    const kid = Math.random() < 0.08;
    const hatOn = winter ? Math.random() < 0.55 : Math.random() < 0.08;
    return {
      mode: "walk",
      walk: 0,
      s: 0,
      dir: 1,
      lat: 0,
      x,
      y,
      h: 0,
      tx: x,
      ty: y,
      then: "join",
      v: kid ? rand(1.0, 1.3) : Math.random() < 0.12 ? rand(0.75, 0.95) : rand(1.15, 1.5),
      phase: Math.random() * 6,
      alpha: 0,
      fade: 1,
      timer: 0,
      onRoad: false,
      coat: pick(winter ? M.WINTER_COATS : M.SUMMER_SHIRTS),
      pants: pick(M.PANTS),
      skin: pick(M.SKINS),
      hat: hatOn ? pick(M.HATS) : pick(M.HAIR),
      sc: kid ? rand(0.58, 0.7) : rand(0.92, 1.08),
      ttl: rand(90, 260),
      doorCheck: rand(0.5, 3),
    };
  }

  function spawnPed(initial: boolean, centre: number): boolean {
    const s = st!;
    if (!s.walks.length) return false;
    const center = map.getCenter();
    const [cx, cy] = toLocal(center.lat, center.lng);
    const d = new Date();
    const r = Math.random();
    // na náměstí (korzo, trhy, kluziště)
    if (r < 0.28 && (stalls.length || s.squares.length || rink.g.visible)) {
      if (rink.g.visible && attractionsOpen(d) && Math.random() < 0.3) {
        const p = newPed(rink.cx, rink.cy);
        p.mode = "skate";
        p.skate = { a: rand(4, rink.a / 2 - 2.5), b: rand(2.5, rink.b / 2 - 2), ang: Math.random() * 6.28, w: rand(0.12, 0.25) * (Math.random() < 0.9 ? 1 : -1) };
        if (Math.hypot(rink.cx - cx, rink.cy - cy) > SIM_R) return false;
        peds.push(p);
        return true;
      }
      if (stalls.length && attractionsOpen(d) && Math.random() < 0.75) {
        const i = Math.floor(Math.random() * stalls.length);
        const st0 = stalls[i];
        const x = st0.x + st0.fx * rand(4, 9) + rand(-4, 4), y = st0.y + st0.fy * rand(4, 9) + rand(-4, 4);
        if (Math.hypot(x - cx, y - cy) > SIM_R || !s.free(x, y, 0.3)) return false;
        const p = newPed(x, y);
        goShop(p, i);
        peds.push(p);
        return true;
      }
      const sq = pick(s.squares);
      if (sq) {
        const q = randomIn(s, sq.rings[0]);
        if (!q || Math.hypot(q[0] - cx, q[1] - cy) > SIM_R) return false;
        const p = newPed(q[0], q[1]);
        p.square = s.squares.indexOf(sq);
        wander(p);
        peds.push(p);
        return true;
      }
    }
    // na chodníku (vycházejí z domů, nebo jen jdou)
    const w = weighted(s.walks, (w) => {
      const m = sample(w.pts, w.cum, w.len / 2);
      const dd = Math.hypot(m.x - cx, m.y - cy);
      if (dd > SIM_R || w.crossing) return 0;
      return w.len * (initial || dd > 120 ? 1 : 0.35);
    });
    if (!w) return false;
    const wi = s.walks.indexOf(w);
    const sp = rand(0, w.len);
    const at = sample(w.pts, w.cum, sp);
    const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const p = newPed(at.x, at.y);
    p.walk = wi;
    p.s = sp;
    p.dir = dir;
    p.lat = rand(0.15, 0.6) * dir;
    // část lidí vychází z domu
    const flow = buildingFlow(d);
    if (!initial && Math.random() < flow.exit * 0.8) {
      const f = s.facade(at.x, at.y, 7);
      if (f && f.d > 1) {
        p.x = f.x + f.nx * 0.3;
        p.y = f.y + f.ny * 0.3;
        p.mode = "go";
        p.tx = at.x + at.dy * p.lat;
        p.ty = at.y - at.dx * p.lat;
        p.then = "join";
        p.join = { walk: wi, s: sp };
        door(f.x, f.y);
      }
    }
    peds.push(p);
    // dvojice
    if (p.mode === "walk" && Math.random() < 0.2 * centre) {
      const q = newPed(at.x, at.y);
      Object.assign(q, { walk: wi, s: sp - 0.3 * dir, dir, lat: p.lat + 0.45 * dir, v: p.v });
      peds.push(q);
    }
    return true;
  }

  function randomIn(s: Streets, ring: XY[]): XY | null {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of ring) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    for (let k = 0; k < 12; k++) {
      const x = rand(x0, x1), y = rand(y0, y1);
      if (pointInRing(x, y, ring) && !s.inBuilding(x, y) && !nearStall(x, y, 2.4) && !inLandmark(x, y)) return [x, y];
    }
    return null;
  }
  const nearStall = (x: number, y: number, r: number) => stalls.some((p) => Math.abs(p.x - x) < r && Math.abs(p.y - y) < r);
  const inLandmark = (x: number, y: number) =>
    landmarks.some((l) => l.obj.visible && Math.hypot(l.x - x, l.y - y) < (l.obj === wheel.g ? 10 : l.obj === rink.g ? 19 : l.obj === xmas.g ? 6 : 1.8));

  function wander(p: Ped) {
    const s = st!;
    const sq = p.square !== undefined ? s.squares[p.square] : undefined;
    let q: XY | null = null;
    if (sq) {
      for (let k = 0; k < 4 && !q; k++) {
        const c = randomIn(s, sq.rings[0]);
        if (c && Math.hypot(c[0] - p.x, c[1] - p.y) < 40) q = c;
      }
    }
    if (!q) {
      p.fade = -1;
      return;
    }
    p.mode = "go";
    p.tx = q[0];
    p.ty = q[1];
    p.then = "wander";
  }
  function goShop(p: Ped, i: number) {
    const st0 = stalls[i];
    p.stall = i;
    p.mode = "go";
    p.tx = st0.x + st0.fx * rand(1.9, 2.6) + st0.fy * rand(-1.1, 1.1);
    p.ty = st0.y + st0.fy * rand(1.9, 2.6) - st0.fx * rand(-1.1, 1.1);
    p.then = "shop";
  }

  // dveře, které se právě otevřely (rozsvícený obdélník na pár sekund)
  const doors: { x: number; y: number; t: number }[] = [];
  const door = (x: number, y: number) => {
    if (doors.length < 40) doors.push({ x, y, t: 2.5 });
  };

  function hop(p: Ped) {
    const s = st!;
    const w = s.walks[p.walk];
    const end = sample(w.pts, w.cum, p.s);
    const cands: { walk: number; s: number; x: number; y: number; d: number; dot: number }[] = [];
    s.walkGrid.near(end.x, end.y, 12, ([wi, ws]) => {
      if (wi === p.walk) return;
      const q = sample(s.walks[wi].pts, s.walks[wi].cum, ws);
      const d = Math.hypot(q.x - end.x, q.y - end.y);
      if (d > 12) return;
      const dot = d > 0.5 ? ((q.x - end.x) * end.dx * p.dir + (q.y - end.y) * end.dy * p.dir) / d : 1;
      cands.push({ walk: wi, s: ws, x: q.x, y: q.y, d, dot });
    });
    const ch = weighted(cands, (c) => (c.dot > -0.2 ? 1 : 0.15) / (1 + c.d * 0.25));
    if (!ch) {
      p.dir = (p.dir === 1 ? -1 : 1) as 1 | -1;
      p.lat = -p.lat;
      return;
    }
    // přes vozovku? pak počkat, až nic nejede
    p.mode = "go";
    p.tx = ch.x;
    p.ty = ch.y;
    p.then = "join";
    p.join = { walk: ch.walk, s: ch.s };
    p.onRoad = crossesRoad(p.x, p.y, ch.x, ch.y);
    if (p.onRoad && carsComing((p.x + ch.x) / 2, (p.y + ch.y) / 2)) {
      p.mode = "wait";
      p.timer = rand(0.6, 1.4);
    }
  }
  function crossesRoad(x0: number, y0: number, x1: number, y1: number): boolean {
    const s = st!;
    for (const t of [0.3, 0.5, 0.7]) {
      const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      const r = s.roadAt(x, y, 14);
      if (r && Math.abs(r.lat) < (r.lat > 0 ? r.road.edgeR : r.road.edgeL)) return true;
    }
    return false;
  }
  function carsComing(x: number, y: number): boolean {
    for (const c of cars) {
      const dx = x - c.x, dy = y - c.y;
      const d = Math.hypot(dx, dy);
      if (d > 26 || c.v < 1) continue;
      if ((dx * c.hx + dy * c.hy) / (d || 1) > 0.4 && d < 8 + c.v * 2.2) return true;
    }
    for (const o of obstacles) if (o.kind === 1 && Math.hypot(o.x - x, o.y - y) < o.hl + 12) return true;
    return false;
  }

  function stepPeople(dt: number) {
    const s = st!;
    const center = map.getCenter();
    const [cx, cy] = toLocal(center.lat, center.lng);
    const d = new Date();
    const flow = buildingFlow(d);
    for (let i = peds.length - 1; i >= 0; i--) {
      const p = peds[i];
      if (p.fade === 1) {
        p.alpha = Math.min(1, p.alpha + dt * 2);
        if (p.alpha >= 1) p.fade = 0;
      } else if (p.fade === -1) {
        p.alpha -= dt * 2;
        if (p.alpha <= 0) {
          peds.splice(i, 1);
          continue;
        }
      }
      p.ttl -= dt;
      if (Math.hypot(p.x - cx, p.y - cy) > SIM_R + 40) {
        peds.splice(i, 1);
        continue;
      }
      let moving = false;
      switch (p.mode) {
        case "walk": {
          const w = s.walks[p.walk];
          if (!w) {
            p.fade = -1;
            break;
          }
          if (w.crossing && carsComing(p.x, p.y) && p.timer <= 0) {
            // na kraji přechodu počkej
            const atStart = p.dir === 1 ? p.s < 1.5 : p.s > w.len - 1.5;
            if (atStart) {
              p.timer = 0.5;
              break;
            }
          }
          p.timer = Math.max(0, p.timer - dt);
          p.s += p.dir * p.v * dt;
          const q = sample(w.pts, w.cum, p.s);
          p.x = q.x + q.dy * p.lat;
          p.y = q.y - q.dx * p.lat;
          p.h = Math.atan2(q.dy * p.dir, q.dx * p.dir);
          p.onRoad = w.crossing;
          moving = true;
          if (p.s <= 0 || p.s >= w.len) {
            p.s = Math.max(0, Math.min(w.len, p.s));
            if (p.ttl < 0) p.fade = -1;
            else hop(p);
          }
          // vstup do domu
          p.doorCheck -= dt;
          if (p.doorCheck <= 0 && !w.crossing) {
            p.doorCheck = rand(2, 5);
            if (Math.random() < 0.09 * flow.enter * 2 * (p.ttl < 60 ? 2 : 1)) {
              const f = s.facade(p.x, p.y, 6);
              if (f && f.d > 1.2) {
                p.mode = "go";
                p.tx = f.x + f.nx * 0.25;
                p.ty = f.y + f.ny * 0.25;
                p.then = "enter";
              }
            }
          }
          break;
        }
        case "wait": {
          p.timer -= dt;
          if (p.timer <= 0) {
            if (carsComing((p.x + p.tx) / 2, (p.y + p.ty) / 2)) p.timer = rand(0.4, 1);
            else p.mode = "go";
          }
          break;
        }
        case "go": {
          const dx = p.tx - p.x, dy = p.ty - p.y, l = Math.hypot(dx, dy);
          const step = p.v * dt;
          moving = true;
          p.h = Math.atan2(dy, dx);
          if (l <= step) {
            p.x = p.tx;
            p.y = p.ty;
            p.onRoad = false;
            if (p.then === "enter") {
              door(p.x, p.y);
              p.fade = -1;
              p.mode = "stand";
              p.timer = 99;
            } else if (p.then === "join" && p.join && s.walks[p.join.walk]) {
              const w = s.walks[p.join.walk];
              p.walk = p.join.walk;
              p.s = p.join.s;
              const q = sample(w.pts, w.cum, p.s);
              // pokračuj tím směrem, kterým jsi šel
              const dir: 1 | -1 = q.dx * Math.cos(p.h) + q.dy * Math.sin(p.h) >= 0 ? 1 : -1;
              p.dir = p.s <= 0.5 ? 1 : p.s >= w.len - 0.5 ? -1 : dir;
              p.lat = Math.abs(p.lat || 0.3) * p.dir;
              p.mode = "walk";
            } else if (p.then === "wander" || p.then === "stand") {
              p.mode = "stand";
              p.timer = rand(2, 14);
            } else if (p.then === "shop") {
              p.mode = "stand";
              p.timer = rand(8, 40);
              const st0 = p.stall !== undefined ? stalls[p.stall] : undefined;
              if (st0) p.h = Math.atan2(-st0.fy, -st0.fx);
            } else p.fade = -1;
          } else {
            p.x += (dx / l) * step;
            p.y += (dy / l) * step;
          }
          break;
        }
        case "stand": {
          p.timer -= dt;
          if (p.timer <= 0 && p.fade !== -1) {
            if (p.ttl < 0) p.fade = -1;
            else if (p.stall !== undefined && stalls.length) {
              if (Math.random() < 0.7) goShop(p, Math.floor(Math.random() * stalls.length));
              else {
                p.stall = undefined;
                p.square = s.squares.findIndex((sq) => pointInRing(p.x, p.y, sq.rings[0]));
                if (p.square < 0) p.fade = -1;
                else wander(p);
              }
            } else wander(p);
          }
          break;
        }
        case "skate": {
          const k = p.skate!;
          k.ang += k.w * dt * (1.4 + 0.3 * Math.sin(p.phase));
          const c = Math.cos(rink.rot), sn = Math.sin(rink.rot);
          const u = Math.cos(k.ang) * k.a, v = Math.sin(k.ang) * k.b;
          const nx = rink.cx + u * c - v * sn, ny = rink.cy + u * sn + v * c;
          p.h = Math.atan2(ny - p.y, nx - p.x);
          p.x = nx;
          p.y = ny;
          moving = true;
          if (p.ttl < 0 || !attractionsOpen(d)) p.fade = -1;
          break;
        }
      }
      if (moving) p.phase += dt * p.v * (p.mode === "skate" ? 2.2 : 5.2);
    }
  }

  // ---- vykreslení agentů ------------------------------------------------------------------
  const mtx = new THREE.Matrix4(), mtx2 = new THREE.Matrix4(), mtx3 = new THREE.Matrix4(), base = new THREE.Matrix4();
  const col = new THREE.Color();
  const brakeCol = new THREE.Color(0xff1a1a), tailCol = new THREE.Color(0x8a1010);

  function drawCars() {
    const counts = M.CAR_TYPES.map(() => 0);
    let nl = 0;
    const L = lift();
    for (const c of cars) {
      const t = c.type;
      const T = M.CAR_TYPES[t];
      const sc = Math.max(0.01, c.alpha);
      tmp.position.set(c.x - ox, c.y - oy, c.z + L);
      tmp.rotation.set(0, 0, Math.atan2(c.hy, c.hx) - Math.PI / 2);
      tmp.scale.set(sc, sc, sc);
      tmp.updateMatrix();
      const m = carMeshes[t];
      if (counts[t] >= MAX_CARS || nl >= MAX_CARS) continue;
      m.setMatrixAt(counts[t], tmp.matrix);
      m.setColorAt(counts[t], c.color);
      counts[t]++;
      base.copy(tmp.matrix);
      mtx.makeTranslation(0, T.L / 2 + 0.01, 0);
      fronts.setMatrixAt(nl, mtx2.multiplyMatrices(base, mtx));
      mtx.makeTranslation(0, -T.L / 2 - 0.01, 0);
      rears.setMatrixAt(nl, mtx2.multiplyMatrices(base, mtx));
      rears.setColorAt(nl, c.brake ? brakeCol : dark > 0.3 ? brakeCol.clone().multiplyScalar(0.7) : tailCol);
      beams.setMatrixAt(nl, base);
      nl++;
    }
    carMeshes.forEach((m, t) => {
      m.count = counts[t];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
    for (const m of [fronts, rears, beams]) {
      m.count = nl;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    beams.visible = dark > 0.35;
    mats.beam.opacity = Math.min(0.32, (dark - 0.35) * 0.6);
  }

  function drawPeople() {
    let n = 0;
    const L = lift();
    for (const p of peds) {
      if (n >= MAX_PEOPLE) break;
      const sc = p.sc * Math.max(0.05, Math.min(1, p.alpha));
      const walking = p.mode === "walk" || p.mode === "go" || p.mode === "skate";
      const sw = walking ? Math.sin(p.phase) : 0;
      const bob = walking ? Math.abs(Math.cos(p.phase)) * 0.035 : 0;
      tmp.position.set(p.x - ox, p.y - oy, elev(p.x, p.y) + L + bob * sc + (p.mode === "skate" ? 0.15 : 0));
      tmp.rotation.set(0, 0, p.h - Math.PI / 2 + (p.mode === "skate" ? sw * 0.15 : 0));
      tmp.scale.set(sc, sc, sc);
      tmp.updateMatrix();
      base.copy(tmp.matrix);
      P.torso.setMatrixAt(n, base);
      P.head.setMatrixAt(n, base);
      P.hat.setMatrixAt(n, base);
      P.torso.setColorAt(n, col.set(p.coat));
      P.head.setColorAt(n, col.set(p.skin));
      P.hat.setColorAt(n, col.set(p.hat));
      const amp = p.mode === "skate" ? 0.3 : 0.42;
      for (const side of [0, 1]) {
        const sgn = side ? 1 : -1;
        mtx.makeTranslation(sgn * 0.1, 0, M.PERSON.hip).multiply(mtx2.makeRotationX(sw * amp * sgn));
        P.leg.setMatrixAt(n * 2 + side, mtx3.multiplyMatrices(base, mtx));
        P.leg.setColorAt(n * 2 + side, col.set(p.pants));
        mtx.makeTranslation(sgn * 0.25, 0, M.PERSON.shoulder).multiply(mtx2.makeRotationX(-sw * 0.34 * sgn));
        P.arm.setMatrixAt(n * 2 + side, mtx3.multiplyMatrices(base, mtx));
        P.arm.setColorAt(n * 2 + side, col.set(p.coat));
      }
      n++;
    }
    for (const [k, m] of Object.entries(P)) {
      m.count = k === "leg" || k === "arm" ? n * 2 : n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  let doorMesh: THREE.InstancedMesh | null = null;
  function drawExtras(dt: number, tSig: number) {
    const L = lift();
    const d = new Date();
    // dveře
    if (!doorMesh) {
      const g = new THREE.PlaneGeometry(1.3, 2.2);
      g.rotateX(Math.PI / 2);
      g.translate(0, 0, 1.1);
      doorMesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffe2a6, side: THREE.DoubleSide }), 40);
      doorMesh.frustumCulled = false;
      scene.add(doorMesh);
    }
    let nd = 0;
    for (let i = doors.length - 1; i >= 0; i--) {
      const dd = doors[i];
      dd.t -= dt;
      if (dd.t <= 0) {
        doors.splice(i, 1);
        continue;
      }
      const f = st?.facade(dd.x + 0.5, dd.y + 0.5, 2);
      const rot = f ? Math.atan2(f.ny, f.nx) - Math.PI / 2 : 0;
      tmp.position.set(dd.x - ox, dd.y - oy, elev(dd.x, dd.y) + L);
      tmp.rotation.set(0, 0, rot);
      const k = Math.min(1, dd.t, 2.5 - dd.t) ;
      tmp.scale.set(Math.max(0.01, k), 1, 1);
      tmp.updateMatrix();
      doorMesh.setMatrixAt(nd++, tmp.matrix);
    }
    doorMesh.count = nd;
    doorMesh.instanceMatrix.needsUpdate = true;
    // semafory
    if (signalLamps) {
      for (const h of signalHeads) {
        const stt = signalState(h.sig, h.road, tSig);
        signalLamps.setColorAt(h.mesh, col.set(stt === 0 ? 0x22e05a : stt === 1 ? 0xffb020 : 0xff2a2a));
      }
      if (signalLamps.instanceColor) signalLamps.instanceColor.needsUpdate = true;
    }
    // ruské kolo
    if (wheel.g.visible) {
      const open = attractionsOpen(d);
      if (open) wheel.angle += dt * 0.045;
      wheel.rot.rotation.y = wheel.angle;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2 + wheel.angle;
        tmp.position.set(Math.sin(a) * wheel.R, 0, wheel.hub + Math.cos(a) * wheel.R);
        tmp.rotation.set(0, 0, 0);
        tmp.scale.set(1, 1, 1);
        tmp.updateMatrix();
        wheel.cabins.setMatrixAt(k, tmp.matrix);
      }
      wheel.cabins.instanceMatrix.needsUpdate = true;
      wheel.rim.material = dark > 0.3 ? mats.rimNight : mats.rimDay;
      if (dark > 0.3) mats.rimNight.color.setHSL(((performance.now() - t0) / 20000) % 1, 0.8, 0.6);
    }
    // stánky: rozsvícené pulty, když mají otevřeno a je šero
    mats.stallLight.color.set(attractionsOpen(d) ? (dark > 0.2 ? 0xffd38a : 0xb38a5a) : 0x3a2a1a);
    // vánoční osvětlení
    const tw = (performance.now() - t0) / 1000;
    mats.xmasLights.color.setScalar(dark > 0.2 ? 0.85 + 0.15 * Math.sin(tw * 2.1) : 0.55);
    mats.star.color.set(dark > 0.2 ? 0xffe27a : 0xd9b23a);
    // lampy
    mats.glow.opacity = Math.max(0, Math.min(0.8, (dark - 0.25) * 1.6));
    if (lampGlow) lampGlow.visible = dark > 0.25;
    mats.lampHead.color.set(dark > 0.25 ? 0xffe6b0 : 0x8c9096);
  }

  // ---- hlavní krok -------------------------------------------------------------------------
  let lastBuildCheck = 0;
  const maybeRebuild = () => {
    if (disposed || map.getZoom() < 15) return;
    const center = map.getCenter();
    const [cx, cy] = toLocal(center.lat, center.lng);
    const terr = !!map.getTerrain();
    if (!buildAt || Math.hypot(cx - buildAt[0], cy - buildAt[1]) > 170 || terr !== terrainOn) rebuild();
  };
  map.on("idle", maybeRebuild);
  // terén se dočítá později – výšky po chvíli přepočítat
  let reElev = 0;
  map.on("sourcedata", (e: { sourceId?: string; isSourceLoaded?: boolean }) => {
    // terén dočtený po prvním sestavení: výšky jednou přepočítat (dál už jen při posunu)
    if (e.sourceId === "teren" && e.isSourceLoaded && st && !reElev) {
      reElev = Date.now();
      window.setTimeout(() => {
        buildAt = null;
        maybeRebuild();
      }, 600);
    }
  });

  if (typeof window !== "undefined" && window.location.search.includes("mapdebug"))
    (window as unknown as { __city: unknown }).__city = { cars, peds, get st() { return st; }, get stalls() { return stalls; }, get windows() { return windowSeed?.length ?? 0; }, landmarks };

  const layer: CustomLayerInterface = {
    id: "mesto-3d",
    type: "custom",
    renderingMode: "3d",
    render(_gl, args) {
      if (!renderer || !st || map.getZoom() < 15) return;
      const m = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
      const local = new THREE.Matrix4().makeTranslation(OX + ox * U, OY - oy * U, 0).scale(new THREE.Vector3(U, -U, U));
      camera.projectionMatrix = m.multiply(local);
      staticGroup.position.set(bx - ox, by - oy, 0);
      for (const l of landmarks) {
        l.obj.position.set(l.x - ox, l.y - oy, elev(l.x, l.y) + lift());
        l.obj.rotation.set(0, 0, l.rot);
      }
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };

  return {
    layer,
    update(dt, view, mhd) {
      if (disposed) return;
      ox = view.ox;
      oy = view.oy;
      const now = Date.now();
      if (now - lastBuildCheck > 1500) {
        lastBuildCheck = now;
        maybeRebuild();
      }
      if (!st || map.getZoom() < 15) return;
      terrainOn = !!map.getTerrain();
      // překážky
      obstacles = [...mhd];
      for (const c of cars) obstacles.push({ x: c.x, y: c.y, c: c.hx, s: c.hy, hl: M.CAR_TYPES[c.type].L / 2, hw: M.CAR_TYPES[c.type].W / 2, kind: 0, car: c });
      for (const p of peds) if (p.onRoad && p.alpha > 0.3) obstacles.push({ x: p.x, y: p.y, c: Math.cos(p.h), s: Math.sin(p.h), hl: 0.4, hw: 0.45, kind: 2 });
      oGrid = new Grid<Obstacle>(8);
      for (const o of obstacles) oGrid.add(o.x - o.hl, o.y - o.hl, o.x + o.hl, o.y + o.hl, o);
      const d = new Date();
      const z = map.getZoom();
      const zf = z >= 16.5 ? 1 : z >= 15.5 ? 0.75 : 0.5;
      const center = map.getCenter();
      const [cx, cy] = toLocal(center.lat, center.lng);
      const [sx, sy] = toLocal(PLACES.svobody.lat, PLACES.svobody.lon);
      const dc = Math.hypot(cx - sx, cy - sy);
      const centre = dc < 900 ? 1 : Math.max(0.35, 1 - (dc - 900) / 3000);
      const wantCars = Math.round(MAX_CARS * carActivity(d) * zf * (0.6 + 0.4 * centre));
      const wantPeds = Math.round(MAX_PEOPLE * peopleActivity(d) * zf * centre);
      const initial = cars.length === 0 && peds.length === 0;
      for (let k = 0; k < (initial ? wantCars : 3) && cars.length < wantCars; k++) spawnCar(initial);
      for (let k = 0; k < (initial ? wantPeds : 5) && peds.length < wantPeds; k++) spawnPed(initial, centre);
      if (cars.length > wantCars * 1.2) {
        const c = cars.find((x) => !x.dying);
        if (c) c.dying = true;
      }
      if (peds.length > wantPeds * 1.2) {
        const p = peds.find((x) => x.fade !== -1);
        if (p) p.fade = -1;
      }
      const tSig = (now / 1000) % 1e6;
      stepCars(dt, tSig);
      stepPeople(dt);
      drawCars();
      drawPeople();
      drawExtras(dt, tSig);
      if (now - lastWindows > 30_000) paintWindows();
    },
    shift(tram, x, y, rot) {
      if (!st) return 0;
      return mhdShift(st, tram, x, y, Math.cos(rot), Math.sin(rot));
    },
    setLight(h, s, dir, dk) {
      hemi.intensity = h;
      sun.intensity = s;
      sun.position.copy(dir);
      const changed = Math.abs(dk - dark) > 0.08;
      dark = dk;
      // barvy země podle světla (asfalt v noci tmavší)
      const k = 1 - dk * 0.55;
      mats.asphalt.color.set(0x5b5f66).multiplyScalar(k);
      mats.walk.color.set(0xc4c0b7).multiplyScalar(k * 0.95);
      mats.bed.color.set(0x7d7870).multiplyScalar(k);
      mats.mark.color.set(0xf0f0ea).multiplyScalar(1 - dk * 0.4);
      mats.rail.color.set(0x9ba1a7).multiplyScalar(k);
      if (changed) paintWindows();
    },
    setRenderer(r) {
      renderer = r;
    },
    dispose() {
      disposed = true;
      map.off("idle", maybeRebuild);
      disposeGroup(staticGroup);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      for (const m of Object.values(mats)) {
        (m as THREE.MeshBasicMaterial).map?.dispose();
        m.dispose();
      }
      for (const t of Object.values(tex)) t.dispose();
    },
  };
}

/**
 * Procedurální textury země (jas kolem 0,5): zrnitý asfalt se záplatami, dlažba z malých kostek
 * (brněnská mozaika v centru) a velké kamenné bloky tramvajového pásu.
 */
function groundTextures() {
  const N = 256;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const make = (draw: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d")!;
    draw(g);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const grain = (g: CanvasRenderingContext2D, amp: number) => {
    const img = g.getImageData(0, 0, N, N);
    for (let i = 0; i < img.data.length; i += 4) {
      const d = (rnd() - 0.5) * amp;
      img.data[i] = Math.max(0, Math.min(255, img.data[i] + d));
      img.data[i + 1] = img.data[i];
      img.data[i + 2] = img.data[i];
    }
    g.putImageData(img, 0, 0);
  };
  const asphalt = make((g) => {
    g.fillStyle = "#808080";
    g.fillRect(0, 0, N, N);
    // záplaty a tmavší pruhy po kolech
    for (let k = 0; k < 7; k++) {
      const v = 112 + Math.floor(rnd() * 34);
      g.fillStyle = `rgba(${v},${v},${v},0.55)`;
      const w = 30 + rnd() * 80, h = 20 + rnd() * 60;
      g.fillRect(rnd() * N, rnd() * N, w, h);
    }
    g.strokeStyle = "rgba(60,60,60,0.5)";
    g.lineWidth = 1;
    for (let k = 0; k < 5; k++) {
      g.beginPath();
      let x = rnd() * N, y = rnd() * N;
      g.moveTo(x, y);
      for (let j = 0; j < 6; j++) g.lineTo((x += (rnd() - 0.5) * 30), (y += (rnd() - 0.5) * 30));
      g.stroke();
    }
    grain(g, 46);
  });
  const paving = make((g) => {
    g.fillStyle = "#5c5c5c"; // spáry
    g.fillRect(0, 0, N, N);
    const n = 20, s = N / n; // ~16 cm kostky
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const v = 118 + Math.floor(rnd() * 48);
        g.fillStyle = `rgb(${v},${v},${v})`;
        const o = r % 2 ? s / 2 : 0;
        const x = c * s + o + rnd() * 1.5, y = r * s + rnd() * 1.5;
        g.beginPath();
        g.roundRect(x + 1, y + 1, s - 2.2, s - 2.2, 2.5);
        g.fill();
        if (o && c === n - 1) {
          g.beginPath();
          g.roundRect(x + 1 - N, y + 1, s - 2.2, s - 2.2, 2.5);
          g.fill();
        }
      }
    grain(g, 22);
  });
  const blocks = make((g) => {
    g.fillStyle = "#606060";
    g.fillRect(0, 0, N, N);
    const n = 6, s = N / n;
    for (let r = 0; r < n * 2; r++)
      for (let c = 0; c < n; c++) {
        const v = 115 + Math.floor(rnd() * 40);
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(c * s + 2, (r * s) / 2 + 2, s - 4, s / 2 - 4);
      }
    grain(g, 30);
  });
  return { asphalt, paving, blocks };
}
