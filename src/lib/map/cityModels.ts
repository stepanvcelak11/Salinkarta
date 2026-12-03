"use client";

/**
 * Jednoduché 3D modely pro „živé město“: osobní auta (typy podle běžného složení aut v Brně),
 * chodci (končetiny se při chůzi hýbou), stromy podle ročního období, lampy, semafory,
 * vánoční stánky, ruské kolo, kluziště, vánoční strom a brněnský orloj.
 * Osa y = dopředu, x = doprava, z = nahoru, jednotky metry.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export function paint(g: THREE.BufferGeometry, color: number | THREE.Color): THREE.BufferGeometry {
  const c = color instanceof THREE.Color ? color : new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) (a[i * 3] = c.r), (a[i * 3 + 1] = c.g), (a[i * 3 + 2] = c.b);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geos = parts.map((g) => {
    const x = g.index ? g.toNonIndexed() : g;
    x.deleteAttribute("uv");
    if (!x.getAttribute("normal")) x.computeVertexNormals();
    return x;
  });
  const m = mergeGeometries(geos, false)!;
  for (const g of geos) g.dispose();
  for (const g of parts) g.dispose();
  return m;
}

export function boxAt(w: number, l: number, h: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, l, h);
  g.translate(x, y, z + h / 2);
  return paint(g, color);
}

/** boční profil (y, z) vytažený do šířky w (osa x) */
export function prism(profile: [number, number][], w: number, color: number, x = 0): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(profile[0][0], profile[0][1]);
  for (const [y, z] of profile.slice(1)) sh.lineTo(y, z);
  const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false, steps: 1, curveSegments: 1 });
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, x - w / 2, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));
  return paint(g, color);
}

// ---- osobní auta -----------------------------------------------------------------------------
export interface CarType {
  name: string;
  L: number;
  W: number;
  H: number;
  /** zastoupení v provozu */
  weight: number;
  /** kabina: zadní a přední hrana u pasu, zadní a přední hrana střechy (y od středu) */
  cab: [number, number, number, number];
  belt: number;
}

export const CAR_TYPES: CarType[] = [
  { name: "hatchback", L: 4.1, W: 1.78, H: 1.48, weight: 0.3, cab: [-1.85, 0.55, -1.7, -0.25], belt: 0.95 },
  { name: "kombi", L: 4.68, W: 1.82, H: 1.48, weight: 0.27, cab: [-2.15, 0.75, -2.05, -0.1], belt: 0.95 },
  { name: "sedan", L: 4.7, W: 1.82, H: 1.44, weight: 0.12, cab: [-1.45, 0.8, -0.95, 0.05], belt: 0.95 },
  { name: "suv", L: 4.5, W: 1.88, H: 1.68, weight: 0.22, cab: [-2.0, 0.85, -1.9, 0.0], belt: 1.08 },
  { name: "dodavka", L: 5.4, W: 2.02, H: 2.3, weight: 0.09, cab: [-2.62, 1.75, -2.62, 1.4], belt: 1.1 },
];

/** Barvy aut podle toho, jaké se v Česku nejčastěji prodávají (bílá, šedá, černá, stříbrná, modrá…). */
export const CAR_COLORS: [number, number][] = [
  [0xf2f2f0, 0.22], [0x8b9096, 0.18], [0x1b1d21, 0.16], [0xb9bec4, 0.12], [0x1f3e74, 0.1], [0x8e1b1b, 0.07],
  [0x3f4a3c, 0.03], [0x5b4636, 0.03], [0x2f6f8f, 0.03], [0xd96a1e, 0.02], [0xe8d8a8, 0.02], [0x6b2c55, 0.02],
];

const WHITE = 0xffffff, GLASS = 0x1c2329, TYRE = 0x111214, GRILLE = 0x24272b, RIM = 0x9aa0a6;

/** Geometrie auta: lak je bílý (obarví se instancí), sklo a pneumatiky mají vlastní tmavou barvu. */
export function carGeometry(t: CarType): THREE.BufferGeometry {
  const { L, W, H, belt } = t;
  const [cr, cf, rr, rf] = t.cab;
  const parts: THREE.BufferGeometry[] = [];
  const van = t.name === "dodavka";
  // spodek karoserie s mírně skloněnou kapotou
  const hoodZ = van ? belt : belt - 0.04;
  parts.push(prism([[-L / 2, 0.28], [L / 2, 0.28], [L / 2, 0.68], [L / 2 - 0.22, hoodZ], [cf, belt], [-L / 2 + 0.08, belt], [-L / 2, belt - 0.12]], W, WHITE));
  // kabina se sklem (pruh oken) a střecha v barvě laku
  const top = H - 0.06;
  parts.push(prism([[cr, belt], [cf, belt], [rf, top], [rr, top]], W - 0.12, GLASS));
  parts.push(prism([[rr + 0.04, top - 0.01], [rf - 0.02, top - 0.01], [rf - 0.06, H], [rr + 0.08, H]], W - 0.18, WHITE));
  // sloupky (B-sloupek, u dodávky bok bez oken vzadu)
  parts.push(boxAt(W - 0.1, 0.12, top - belt, 0, (cr + cf) / 2 - 0.1, belt, WHITE));
  if (van) parts.push(boxAt(W - 0.1, (cf - cr) * 0.62, top - belt - 0.02, 0, cr + (cf - cr) * 0.31, belt, WHITE));
  // maska, nárazníky
  parts.push(boxAt(W * 0.7, 0.05, 0.22, 0, L / 2 + 0.005, 0.42, GRILLE));
  parts.push(boxAt(W - 0.04, 0.12, 0.16, 0, L / 2 - 0.05, 0.26, GRILLE));
  parts.push(boxAt(W - 0.04, 0.12, 0.16, 0, -L / 2 + 0.05, 0.26, GRILLE));
  // kola
  const r = van ? 0.36 : 0.32;
  for (const y of [L / 2 - (van ? 0.95 : 0.85), -L / 2 + (van ? 1.0 : 0.82)])
    for (const x of [W / 2 - 0.16, -W / 2 + 0.16]) {
      const g = new THREE.CylinderGeometry(r, r, 0.22, 14);
      g.rotateZ(Math.PI / 2);
      g.translate(x, y, r);
      parts.push(paint(g, TYRE));
      const h = new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.24, 10);
      h.rotateZ(Math.PI / 2);
      h.translate(x, y, r);
      parts.push(paint(h, RIM));
    }
  // zrcátka
  for (const x of [W / 2 + 0.06, -W / 2 - 0.06]) parts.push(boxAt(0.12, 0.1, 0.1, x, cf - 0.15, belt + 0.05, WHITE));
  return merge(parts);
}

/** světla auta: přední pár (y = 0) a zadní pár zvlášť – posouvají se na čelo / záď podle délky */
export function lampGeometry(front: boolean): THREE.BufferGeometry {
  const parts = [boxAt(0.34, 0.05, 0.12, 0.62, 0, front ? 0.66 : 0.78, WHITE), boxAt(0.34, 0.05, 0.12, -0.62, 0, front ? 0.66 : 0.78, WHITE)];
  return merge(parts);
}

// ---- chodci -----------------------------------------------------------------------------
export const PERSON = {
  hip: 0.88,
  shoulder: 1.5,
  torso(): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(0.2, 0.17, 0.72, 8);
    g.rotateX(Math.PI / 2);
    g.scale(1.12, 0.66, 1);
    g.translate(0, 0, 1.2);
    return g;
  },
  head(): THREE.BufferGeometry {
    const g = new THREE.SphereGeometry(0.115, 10, 8);
    g.translate(0, 0.01, 1.7);
    return g;
  },
  hat(): THREE.BufferGeometry {
    const g = new THREE.SphereGeometry(0.125, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    g.translate(0, -0.005, 1.72);
    return g;
  },
  /** noha s kloubem v kyčli (z = 0), visí dolů */
  leg(): THREE.BufferGeometry {
    const g = new THREE.BoxGeometry(0.13, 0.15, 0.88);
    g.translate(0, 0, -0.44);
    return g;
  },
  arm(): THREE.BufferGeometry {
    const g = new THREE.BoxGeometry(0.09, 0.11, 0.62);
    g.translate(0, 0, -0.31);
    return g;
  },
};

export const WINTER_COATS = [0x1d1f24, 0x2b2f3a, 0x3d4552, 0x4a3b30, 0x6b1f2a, 0x2f4a3a, 0x5a5e66, 0x8a6a4a, 0x1f3550, 0xb8b0a0, 0x7a2e3b, 0xc9a227, 0x24324a, 0x101114];
export const SUMMER_SHIRTS = [0x2d6cdf, 0xd94141, 0x3c9d5a, 0xe8b931, 0x7b4fc9, 0x222831, 0xf07c2f, 0x4a5a6a, 0xf2f2f2, 0x9c2f5c, 0x1f8a8a, 0x6b4a2f, 0xe8e1d0, 0x87b6e8];
export const PANTS = [0x1f2633, 0x2b3a55, 0x3a3a3a, 0x50463c, 0x14161a, 0x6b6f78, 0x31405c];
export const SKINS = [0xf1c9a5, 0xe8b996, 0xe0ac86, 0xc68a62, 0x8d5a3b];
export const HAIR = [0x2a1d14, 0x4a3020, 0x8a6a40, 0xc9a46a, 0x6b6b6b, 0x111111, 0xd8d2c8];
export const HATS = [0xa3262a, 0x1d1f24, 0x3a4c6b, 0xd9d4c7, 0x5f6b3a, 0x7a5a8a];

// ---- stromy, lampy, semafory ---------------------------------------------------------------
export function trunkGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.14, 0.22, 3.2, 6);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, 1.6);
  return g;
}
/** koruna listnáče (v zimě se kreslí řidší a hnědošedá – holé větve) */
export function crownGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(2.6, 1);
  g.scale(1, 1, 1.12);
  // trochu nepravidelná
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.12 * Math.sin(p.getX(i) * 3.1 + p.getY(i) * 1.7) * Math.cos(p.getZ(i) * 2.3);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.translate(0, 0, 5.2);
  g.computeVertexNormals();
  return g;
}
/** holý strom (zima): kmen a dvě patra větví */
export function bareTreeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const limb = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const g = new THREE.CylinderGeometry(r1, r0, len, 5, 1, true);
    g.translate(0, len / 2, 0);
    const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    g.translate(x0, y0, z0);
    parts.push(g);
  };
  limb(0, 0, 0, 0, 0, 3.4, 0.22, 0.14);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + (i % 2) * 0.4;
    const ex = Math.cos(a) * 1.9, ey = Math.sin(a) * 1.9, ez = 5.2 + (i % 3) * 0.5;
    limb(0, 0, 3.0 + i * 0.12, ex, ey, ez, 0.11, 0.06);
    for (let j = 0; j < 3; j++) {
      const b = a + (j - 1) * 0.7;
      limb(ex, ey, ez, ex + Math.cos(b) * 1.2, ey + Math.sin(b) * 1.2, ez + 1.1 + j * 0.35, 0.055, 0.02);
    }
  }
  limb(0, 0, 3.3, 0, 0.2, 7.4, 0.12, 0.04);
  return merge(parts);
}

export function coniferGeometry(): THREE.BufferGeometry {
  const parts = [0, 1, 2].map((k) => {
    const g = new THREE.ConeGeometry(2.1 - k * 0.55, 3.2, 8);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, 2.6 + k * 1.9);
    return g;
  });
  const t = new THREE.CylinderGeometry(0.14, 0.2, 1.4, 6);
  t.rotateX(Math.PI / 2);
  t.translate(0, 0, 0.7);
  return merge([...parts.map((g) => paint(g, WHITE)), paint(t, 0x5a4330)]);
}

export function lampPoleGeometry(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.07, 0.11, 1, 6);
  pole.rotateX(Math.PI / 2);
  pole.translate(0, 0, 0.5);
  return pole;
}
export function lampHeadGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.32, 0.7, 0.14);
  g.translate(0, 0.32, 0);
  return g;
}

export function signalGeometry(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.06, 0.07, 3.1, 6);
  pole.rotateX(Math.PI / 2);
  pole.translate(0, 0, 1.55);
  return merge([paint(pole, 0x3a3e44), boxAt(0.32, 0.26, 0.95, 0, 0, 2.35, 0x15171a)]);
}

// ---- vánoce a orloj ---------------------------------------------------------------------
/** dřevěný stánek (3 × 2,2 m) se sedlovou střechou; pult vpředu (+y) */
export function stallGeometry(): THREE.BufferGeometry {
  const parts = [
    boxAt(3.0, 2.2, 2.3, 0, 0, 0, 0x8a5a36),
    boxAt(2.6, 0.06, 1.0, 0, 1.12, 1.05, 0x2b1a10),
    boxAt(3.1, 0.5, 0.08, 0, 1.25, 1.0, 0x6e4528),
  ];
  return merge(parts);
}
export function stallRoofGeometry(): THREE.BufferGeometry {
  const g = prism([[-1.45, 2.3], [1.45, 2.3], [0, 3.15]], 3.3, WHITE);
  // prism má profil v rovině (y, z) – sedlo přes šířku stánku
  return g;
}
export function stallLightGeometry(): THREE.BufferGeometry {
  return merge([boxAt(2.5, 0.04, 0.9, 0, 1.15, 1.1, WHITE)]);
}

/** Brněnský orloj: černý leštěný kámen ve tvaru náboje (≈ 6 m) na nízkém soklu. */
export function orlojGeometry(): THREE.BufferGeometry {
  const prof = [[0, 0.3], [0.92, 0.3], [0.92, 3.9], [0.84, 4.55], [0.66, 5.15], [0.38, 5.62], [0.12, 5.86], [0, 5.9]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(prof, 24);
  g.rotateX(Math.PI / 2);
  const base = new THREE.CylinderGeometry(1.5, 1.6, 0.3, 24);
  base.rotateX(Math.PI / 2);
  base.translate(0, 0, 0.15);
  return merge([paint(g, 0x121316), paint(base, 0x6d6a66)]);
}

/** Vánoční strom (patra jehličí, kmen) – výška ~22 m. */
export function xmasTreeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const t = new THREE.CylinderGeometry(0.35, 0.5, 2.5, 8);
  t.rotateX(Math.PI / 2);
  t.translate(0, 0, 1.25);
  parts.push(paint(t, 0x4a3828));
  for (let k = 0; k < 6; k++) {
    const r = 5.2 - k * 0.8, h = 5.2 - k * 0.45;
    const g = new THREE.ConeGeometry(r, h, 14);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, 2 + k * 3 + h / 2);
    parts.push(paint(g, k % 2 ? 0x1d4a2c : 0x225433));
  }
  return merge(parts);
}

/** Ruské kolo: podpěry, dvojitý věnec s paprsky a kabinky zvlášť (otáčí se). */
export function wheelParts(R: number): { frame: THREE.BufferGeometry; rim: THREE.BufferGeometry; cabin: THREE.BufferGeometry; hub: number } {
  const hub = R + 2.6;
  const steel = 0xe8e8e4;
  const frame: THREE.BufferGeometry[] = [];
  // nohy do A (v rovině kola x–z), dvě dvojice podél osy y
  for (const y of [-2.2, 2.2])
    for (const sx of [-1, 1]) {
      const len = Math.hypot(R * 0.55, hub);
      const g = new THREE.BoxGeometry(0.45, 0.45, len);
      g.rotateY(-sx * Math.atan2(R * 0.55, hub));
      g.translate((sx * R * 0.55) / 2, y, hub / 2);
      frame.push(paint(g, steel));
    }
  const axle = new THREE.CylinderGeometry(0.5, 0.5, 5.2, 12);
  axle.translate(0, 0, hub);
  frame.push(paint(axle, 0x9aa0a6));
  // pokladna a nástupní plošina
  frame.push(boxAt(9, 6, 0.6, 0, 0, 0, 0x7d6f62), boxAt(3.2, 2.2, 2.6, 4.5, 3.8, 0, 0x8a2a2a));
  const rim: THREE.BufferGeometry[] = [];
  for (const y of [-1.3, 1.3]) {
    const t = new THREE.TorusGeometry(R, 0.22, 6, 72);
    t.rotateX(Math.PI / 2);
    t.translate(0, y, 0);
    rim.push(paint(t, WHITE));
    const t2 = new THREE.TorusGeometry(R * 0.55, 0.12, 6, 48);
    t2.rotateX(Math.PI / 2);
    t2.translate(0, y, 0);
    rim.push(paint(t2, WHITE));
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const s = new THREE.BoxGeometry(0.12, 0.12, R);
      s.translate(0, 0, R / 2);
      s.rotateY(a);
      s.translate(0, y, 0);
      rim.push(paint(s, WHITE));
    }
  }
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const s = new THREE.BoxGeometry(0.1, 2.6, 0.1);
    s.translate(Math.sin(a) * R, 0, Math.cos(a) * R);
    rim.push(paint(s, WHITE));
  }
  const cabin = merge([
    boxAt(1.7, 1.7, 1.6, 0, 0, -2.2, WHITE),
    boxAt(1.75, 1.75, 0.18, 0, 0, -0.62, 0xd9d9d9),
    boxAt(0.08, 0.08, 0.62, 0, 0, -0.62, 0x777777),
  ]);
  return { frame: merge(frame), rim: merge(rim), cabin, hub };
}

/** Kluziště: led a mantinel (zaoblený obdélník a × b). */
export function rinkGeometry(a: number, b: number): { ice: THREE.BufferGeometry; boards: THREE.BufferGeometry } {
  const r = Math.min(a, b) * 0.28;
  const sh = new THREE.Shape();
  sh.moveTo(-a / 2 + r, -b / 2);
  sh.lineTo(a / 2 - r, -b / 2);
  sh.quadraticCurveTo(a / 2, -b / 2, a / 2, -b / 2 + r);
  sh.lineTo(a / 2, b / 2 - r);
  sh.quadraticCurveTo(a / 2, b / 2, a / 2 - r, b / 2);
  sh.lineTo(-a / 2 + r, b / 2);
  sh.quadraticCurveTo(-a / 2, b / 2, -a / 2, b / 2 - r);
  sh.lineTo(-a / 2, -b / 2 + r);
  sh.quadraticCurveTo(-a / 2, -b / 2, -a / 2 + r, -b / 2);
  const ice = new THREE.ShapeGeometry(sh, 6);
  ice.translate(0, 0, 0.15);
  paint(ice, 0xe3f1f8);
  const pts = sh.getSpacedPoints(80);
  const boards: THREE.BufferGeometry[] = [];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    const len = p.distanceTo(q);
    const g = new THREE.BoxGeometry(len + 0.05, 0.12, 1.0);
    g.rotateZ(Math.atan2(q.y - p.y, q.x - p.x));
    g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, 0.5);
    boards.push(paint(g, i % 8 < 4 ? 0xf4f4f4 : 0x1d5fa8));
  }
  return { ice, boards: merge(boards) };
}

/** kruhový „světelný“ přechod pro kužely světla na zemi (lampy, světlomety) */
export function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.45, "rgba(255,255,255,0.45)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
