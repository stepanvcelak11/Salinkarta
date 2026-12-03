"use client";

import { isEco } from "../power";
import type { GeoJSONSource, LngLat, Map as MlMap } from "maplibre-gl";
import { subscribeVehicles } from "../liveStore";
import type { StreamVehicle } from "../liveVehicles";
import { loadLineSnap, snapToLine } from "./lineSnap";
import { MotionModel, pointAt, type JamRange, type MotionFrame, type Profiles } from "./liveMotion";
import { MODE_COLOR, NIGHT_COLOR } from "./runtime";
import { FONT_B, type MapVariant } from "./style";
import type { RideView, Vehicles3D } from "./vehicles3d";
import { sceneVariant } from "./sun";
import { hideMe } from "./userMarker";

export type { RideView };

// naučené tempo úseků (jednou) a kolony (každé 2 min) – sdílené pro všechny mapy
let profilesP: Promise<Profiles | null> | null = null;
let jamsAt = 0;
let jamsP: Promise<JamRange[]> | null = null;
function loadMotionData(model: MotionModel) {
  profilesP ??= fetch("/map/pohyb.json")
    .then((r) => (r.ok ? (r.json() as Promise<{ segments: Profiles }>) : null))
    .then((b) => b?.segments ?? null)
    .catch(() => null);
  profilesP.then((p) => model.setProfiles(p));
  if (!jamsP || Date.now() - jamsAt > 2 * 60_000) {
    jamsAt = Date.now();
    jamsP = fetch("/api/traffic")
      .then((r) => (r.ok ? (r.json() as Promise<{ jams: { line?: [number, number][]; speedKmh: number; level: number }[] }>) : null))
      .then((b) =>
        (b?.jams ?? [])
          .filter((j) => j.line && j.line.length > 1)
          // rychlost v koloně proti běžným ~25 km/h ve městě
          .map((j) => ({ line: j.line!, slow: Math.max(0.15, Math.min(0.9, (j.speedKmh || 3) / 25)) })),
      )
      .catch(() => []);
  }
  jamsP.then((j) => model.setJams(j));
}

/** Ikona vozu: kolečko s „nosem“ ve směru jízdy (kreslené do canvasu, 2× hustota). */
function vehicleIcon(color: string): { width: number; height: number; data: Uint8ClampedArray } {
  const S = 56;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const r = 17;
  g.translate(S / 2, S / 2);
  // nos (špička nahoru = sever, rotuje se podle směru)
  g.beginPath();
  g.moveTo(0, -r - 9);
  g.lineTo(9, -r + 5);
  g.lineTo(-9, -r + 5);
  g.closePath();
  g.fillStyle = "#fff";
  g.fill();
  g.beginPath();
  g.moveTo(0, -r - 5.5);
  g.lineTo(6, -r + 4);
  g.lineTo(-6, -r + 4);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = "#fff";
  g.fill();
  g.beginPath();
  g.arc(0, 0, r - 3, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  const img = g.getImageData(0, 0, S, S);
  return { width: S, height: S, data: img.data };
}

const ICONS = { tram: MODE_COLOR.tram, trolleybus: MODE_COLOR.trolleybus, bus: MODE_COLOR.bus, night: NIGHT_COLOR } as const;
const iconFor = (v: StreamVehicle) => (/^N/i.test(v.line) ? "voz-night" : `voz-${v.mode === "tram" || v.mode === "trolleybus" ? v.mode : "bus"}`);

export interface LiveLayerOptions {
  /** jen tyto linky (jinak všechny městské) */
  lines?: string[];
  /** zvýrazněný vůz (např. ten, kterým pojedeš) */
  highlightId?: number | null;
  /** od jakého přiblížení vozy ukazovat */
  minzoom?: number;
}

/** odhlášení vrstvy + přepnutí na 3D modely vozů (při 3D pohledu mapy) */
export interface LiveHandle {
  (): void;
  set3d(on: boolean, variant: MapVariant): void;
  /** kamera jede s vozem (null = přestat); onEnd se zavolá, když sledování skončí (uživatel posune mapu, vůz zmizí) */
  follow(id: number | null, onEnd?: () => void): void;
  /** pohled při jízdě: zvenku (3. osoba), z místa řidiče, zevnitř mezi cestujícími (jen ve 3D) */
  setRideView(v: RideView): void;
  /** přiblížení / oddálení pohledu zvenku při jízdě (+1 / −1) */
  rideZoom(delta: number): void;
  /** rozhlížení natáčením telefonu (jen pohled řidiče / zevnitř); oprávnění musí vyžádat UI */
  setGyro(on: boolean): void;
  /** simulátor řidiče: každý snímek dostane dt a živé vozy, vrátí vlastní vůz (null = vypnout) */
  setSim(step: ((dt: number, frames: MotionFrame[]) => MotionFrame | null) | null): void;
}

/**
 * Přidá do mapy vrstvu živých poloh vozů MHD. Vozy se mezi aktualizacemi (~10 s) plynule
 * přesouvají. Vrací funkci, která vrstvu odhlásí.
 */
export function attachLiveVehicles(map: MlMap, opts: LiveLayerOptions = {}): LiveHandle {
  const lines = opts.lines?.length ? new Set(opts.lines.map((l) => l.toUpperCase())) : null;
  for (const [k, color] of Object.entries(ICONS)) if (!map.hasImage(`voz-${k}`)) map.addImage(`voz-${k}`, vehicleIcon(color), { pixelRatio: 2 });
  map.addSource("vozy", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  const minzoom = opts.minzoom ?? 11;
  const hl = opts.highlightId ?? -1;
  map.addLayer({
    id: "vozy-hl",
    type: "circle",
    source: "vozy",
    minzoom,
    filter: ["==", ["get", "id"], hl],
    paint: { "circle-radius": 19, "circle-color": "#FFD400", "circle-opacity": 0.45, "circle-stroke-color": "#FFD400", "circle-stroke-width": 2 },
  });
  map.addLayer({
    id: "vozy",
    type: "symbol",
    source: "vozy",
    minzoom,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-rotate": ["get", "bearing"],
      "icon-rotation-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.55, 14, 0.8, 17, 1],
      "symbol-sort-key": ["case", ["==", ["get", "id"], hl], 1, 0],
      "text-field": ["get", "line"],
      "text-font": FONT_B,
      "text-size": ["interpolate", ["linear"], ["zoom"], 11, 8, 14, 10.5, 17, 12],
      "text-allow-overlap": true,
      "text-ignore-placement": true,
      "text-rotation-alignment": "viewport",
    },
    paint: { "text-color": "#fff" },
  });

  // plynulý pohyb po trase (viz liveMotion), ikony ~12× za sekundu, 3D modely každý snímek
  const model = new MotionModel();
  loadMotionData(model);
  void loadLineSnap();
  let raf = 0;
  let sleepT = 0;
  let stopped = false;
  /** probuď smyčku hned (začátek sledování, zapnutí 3D) */
  const kick = () => {
    if (!sleepT || stopped) return;
    window.clearTimeout(sleepT);
    sleepT = 0;
    raf = requestAnimationFrame(frame);
  };
  let last = performance.now();
  let lastDraw = 0;
  /** naposledy nakreslené polohy vozů (id → [lon, lat, směr]) */
  const drawn = new Map<number, [number, number, number]>();
  let lastFull = 0;
  let three: Vehicles3D | null = null;
  let want3d = false;
  // sledování vozu kamerou („Jedu s vozem“)
  let followId: number | null = null;
  let followStart = 0;
  let followEnd: (() => void) | undefined;
  let followMissing = 0;
  /** jak dlouho čekáme na výšku terénu pod vozem (dlaždice se nemusí nikdy načíst) */
  let terrainWait = 0;
  let camBearing = 0;
  let rideView: RideView = "third";
  let simStep: ((dt: number, frames: MotionFrame[]) => MotionFrame | null) | null = null;
  const OVERLAYS = ["tramvaje", "linky-lem", "linky", "linky-cisla", "zastavky", "zastavky-nazvy", "vozy-hl", "jizda", "jizda-halo", "jizda-cislo", "pesky", "ja", "ja-halo"];
  const hidden: Record<string, string> = {};
  let limits: { pitch: number; zoom: number; fov: number; pad: ReturnType<MlMap["getPadding"]> } | null = null;
  // rozhlížení při jízdě: tažení prstem otáčí pohledem kolem vozu (vztažný bod zůstává ve voze)
  let yawOff = 0;
  let zoomTarget: number | null = null;
  // natočení telefonu: směr pohledu (° od severu) a výška nad obzorem; při zapnutí se vynuluje
  const gyro = { on: false, yaw0: null as number | null, yaw: 0, elev: 0, sYaw: 0, sElev: 0, got: false };
  const onOrient = (e: DeviceOrientationEvent) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const r = Math.PI / 180;
    const sA = Math.sin(e.alpha * r), cA = Math.cos(e.alpha * r);
    const sB = Math.sin(e.beta * r), cB = Math.cos(e.beta * r);
    const sG = Math.sin(e.gamma * r), cG = Math.cos(e.gamma * r);
    // směr, kterým se „díváš skrz telefon“ (záporná osa z zařízení) v souřadnicích východ/sever/nahoru
    const fx = -(cG * sA * sB + cA * sG), fy = -(sA * sG - cA * cG * sB), fz = -cB * cG;
    const yaw = (Math.atan2(fx, fy) / r + 360) % 360;
    const elev = Math.asin(Math.max(-1, Math.min(1, fz))) / r;
    if (gyro.yaw0 === null) {
      gyro.yaw0 = yaw;
      gyro.sYaw = 0;
      gyro.sElev = elev;
    }
    gyro.yaw = ((yaw - gyro.yaw0 + 540) % 360) - 180;
    gyro.elev = elev;
    gyro.got = true;
  };
  const setGyro = (on: boolean) => {
    if (on === gyro.on) return;
    gyro.on = on;
    gyro.yaw0 = null;
    gyro.got = false;
    if (on) window.addEventListener("deviceorientation", onOrient);
    else window.removeEventListener("deviceorientation", onOrient);
  };
  let pitchOff = 0;
  /** z očí řidiče potřebuje mapa větší sklon a přiblížení než běžně */
  const applyLimits = (close: boolean) => {
    if (close && !limits) {
      limits = { pitch: map.getMaxPitch(), zoom: map.getMaxZoom(), fov: map.getVerticalFieldOfView(), pad: map.getPadding() };
      // odsazení (panel úvodní obrazovky) by posunulo bod, kam se řidič dívá
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
      map.setMaxPitch(110);
      map.setMaxZoom(24);
      // řidič vidí šířeji než mapová kamera (pult i boční okna)
      closeFov = 64;
      map.setVerticalFieldOfView(closeFov);
      map.setCenterClampedToGround(false);
    } else if (!close && limits) {
      const l = limits;
      limits = null;
      map.setVerticalFieldOfView(l.fov);
      map.setCenterClampedToGround(true);
      map.setPadding(l.pad);
      map.jumpTo({ zoom: Math.min(map.getZoom(), 18.3), pitch: Math.min(map.getPitch(), 66) });
      map.setMaxPitch(l.pitch);
      map.setMaxZoom(l.zoom);
    }
  };
  const stopFollow = () => {
    if (followId === null) return;
    followId = null;
    applyLimits(false);
    lockHandlers(false);
    setGyro(false);
    pointers.clear();
    if (rideView !== "third") {
      const v = rideView;
      handle.setRideView("third");
      rideView = v;
    }
    three?.setView("third");
    if (map.getLayer("vozy")) map.setFilter("vozy", null);
    const cb = followEnd;
    followEnd = undefined;
    cb?.();
  };
  // během jízdy mapa neposouvá ani neotáčí sama – tažení prstem/myší jen rozhlíží kolem vozu;
  // přiblížení (kolečko, dva prsty) zůstává u pohledu zvenku. Sledování ukončí tlačítko.
  let handlersSaved: { pan: boolean; rot: boolean; zoom: boolean; touch: boolean } | null = null;
  const lockHandlers = (lock: boolean, close = false) => {
    if (lock) {
      handlersSaved ??= { pan: map.dragPan.isEnabled(), rot: map.dragRotate.isEnabled(), zoom: map.scrollZoom.isEnabled(), touch: map.touchZoomRotate.isEnabled() };
      map.dragPan.disable();
      map.dragRotate.disable();
      // přiblížení řeší vlastní gesto níže – jumpTo v každém snímku by mapové gesto přerušilo
      map.scrollZoom.disable();
      map.touchZoomRotate.disable();
      // bez mapových gest by prohlížeč dva prsty bral jako zvětšení celé stránky
      map.getCanvas().style.touchAction = "none";
      void close;
    } else if (handlersSaved) {
      const h = handlersSaved;
      handlersSaved = null;
      map.getCanvas().style.touchAction = "";
      if (h.pan) map.dragPan.enable();
      if (h.rot) map.dragRotate.enable();
      if (h.zoom) map.scrollZoom.enable();
      if (h.touch) {
        map.touchZoomRotate.enable();
        map.touchZoomRotate.enableRotation();
      }
    }
  };
  const onZoomStart = (e: { originalEvent?: unknown }) => {
    if (e.originalEvent) zoomTarget = null;
  };
  map.on("zoomstart", onZoomStart);
  const el = map.getCanvasContainer();
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;
  // zorný úhel v pohledu řidiče / uvnitř (dva prsty = „dalekohled“)
  let closeFov = 64;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  /** přiblížení o d úrovní: zvenku mění vzdálenost kamery, zevnitř zorný úhel */
  const zoomBy = (d: number) => {
    if (followId === null || !d) return;
    if (rideView === "third") {
      zoomTarget = Math.max(15.5, Math.min(map.getMaxZoom(), (zoomTarget ?? map.getZoom()) + d));
    } else if (limits) {
      closeFov = Math.max(22, Math.min(80, closeFov / Math.pow(2, d)));
      map.setVerticalFieldOfView(closeFov);
    }
  };
  const onWheel = (e: WheelEvent) => {
    if (followId === null) return;
    e.preventDefault();
    zoomBy(-e.deltaY / (e.deltaMode ? 6 : 300));
  };
  const onDown = (e: PointerEvent) => {
    if (followId === null) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) pinchDist = spread();
  };
  const onMove = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p || followId === null) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 2) {
      // dva prsty od sebe = přiblížit, k sobě = oddálit
      const dd = spread();
      if (pinchDist > 0 && dd > 0) {
        const d = Math.log2(dd / pinchDist);
        if (rideView === "third" && zoomTarget === null) zoomTarget = map.getZoom();
        zoomBy(d);
      }
      pinchDist = dd;
      return;
    }
    if (pointers.size !== 1) return;
    // pohled jde za prstem (jako ve hrách): tah doprava = pohled doprava, nahoru = nahoru
    yawOff = (yawOff + dx * 0.3 + 540) % 360 - 180;
    pitchOff = Math.max(-45, Math.min(25, pitchOff - dy * 0.2));
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    pinchDist = 0;
  };
  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  const frame = (ts: number) => {
    raf = 0;
    if (stopped) return;
    const live3d = want3d && three && !three.failed();
    // jak často překreslit vozy: zblízka plynule, zdálky se vůz posune o zlomek pixelu –
    // stačí řidčeji; v úsporném režimu ještě řidčeji (každé setData = práce pro mapu i GPU)
    const z = map.getZoom();
    const every = (followId !== null ? 80 : z >= 16 ? 90 : z >= 15 ? 120 : z >= 13.5 ? 220 : z >= 12 ? 400 : 800) * (isEco() && followId === null ? 2.5 : 1);
    const due = ts - lastDraw >= every;
    // další snímek: při sledování vozu / živém 3D každý snímek, jinak se smyčka uspí až do
    // dalšího překreslení (prázdné requestAnimationFrame by drželo telefon v 60 snímcích/s)
    if (live3d || followId !== null || simStep) raf = requestAnimationFrame(frame);
    else {
      const wait = Math.max(0, (due ? every : every - (ts - lastDraw)) - 10);
      sleepT = window.setTimeout(() => {
        sleepT = 0;
        raf = requestAnimationFrame(frame);
      }, wait);
    }
    if (!live3d && !due && followId === null) return;
    const dt = Math.min(2, (ts - last) / 1000);
    last = ts;
    const frames: MotionFrame[] = model.step(dt);
    // vůz bez vlastní trasy přichyť na nakreslenou trasu jeho linky (jinak stojí vedle koleje)
    for (const x of frames) {
      if (x.track) continue;
      const p = snapToLine(x.v.line, x.lat, x.lon, x.bearing);
      if (!p) continue;
      x.lat = p.lat;
      x.lon = p.lon;
      x.bearing = p.bearing;
      x.snapped = true;
    }
    if (simStep) {
      const own = simStep(dt, frames);
      if (own) frames.push(own);
    }
    if (followId !== null) {
      const f = frames.find((x) => x.id === followId);
      if (!f) {
        // vůz chvíli není ve streamu – po ~8 s sledování ukonči
        if ((followMissing += dt) > 8) stopFollow();
      } else {
        followMissing = 0;
        // kamera kousek za vozem, dívá se ve směru jízdy; plynulé natáčení
        const db = ((f.bearing - camBearing + 540) % 360) - 180;
        camBearing = (camBearing + db * Math.min(1, dt * 2.5) + 360) % 360;
        const k = Math.min(1, (ts - followStart) / 1200);
        let pose = null;
        if (rideView !== "third" && live3d) {
          three!.setFrames(frames, followId);
          three!.sync();
          pose = three!.poseOf(followId);
        }
        if (pose) {
          // kamera v hlavě řidiče (u čela vozu) nebo v zadní části vozu, dívá se dopředu
          const b = pose.bearing;
          const dbb = ((b - camBearing + 540) % 360) - 180;
          camBearing = (camBearing + dbb * Math.min(1, dt * 4) + 360) % 360;
          const rad = (camBearing * Math.PI) / 180;
          const cosLat = Math.cos((pose.front[1] * Math.PI) / 180);
          const off = (base: [number, number], fwd: number, right: number): [number, number] => [
            base[0] + (Math.sin(rad) * fwd + Math.cos(rad) * right) / (111_320 * cosLat),
            base[1] + (Math.cos(rad) * fwd - Math.sin(rad) * right) / 111_320,
          ];
          const driver = rideView === "driver";
          // uvnitř: hned za kabinou řidiče, pohled dozadu do vozu na sedící a stojící cestující
          const at = driver ? off(pose.front, -1.45, pose.driverX) : off(pose.front, -2.7, 0.2);
          const alt = pose.z + pose.floor + (driver ? 1.6 : 1.85);
          // telefon: plynulé dotahování (senzor trochu šumí)
          let gYaw = 0;
          let pitchBase = driver ? 81 : 77;
          if (gyro.on && gyro.got) {
            const d = ((gyro.yaw - gyro.sYaw + 540) % 360) - 180;
            gyro.sYaw += d * Math.min(1, dt * 12);
            gyro.sElev += (gyro.elev - gyro.sElev) * Math.min(1, dt * 12);
            gYaw = gyro.sYaw;
            // sklon mapy 90° = pohled k obzoru
            pitchBase = 90 + gyro.sElev;
          }
          const pitch = Math.max(45, Math.min(gyro.on ? 110 : 85, pitchBase + pitchOff));
          // výška středu se předává přímo (přichycení středu k terénu je vypnuté), jinak by
          // mapa kameru posunula po paprsku pohledu o rozdíl mezi terénem a vozem
          const look = ((driver ? camBearing : camBearing + 180) + yawOff + gYaw + 720) % 360;
          // bod, kam se díváš: 12 m po směru pohledu (i nad obzor – sklon nad 90°)
          const pr = (pitch * Math.PI) / 180, lr = (look * Math.PI) / 180;
          const horiz = 12 * Math.sin(pr), altTo = alt - 12 * Math.cos(pr);
          const to: [number, number] = [at[0] + (Math.sin(lr) * horiz) / (111_320 * cosLat), at[1] + (Math.cos(lr) * horiz) / 111_320];
          // terén pod vozem ještě není načtený (výška 0) – snímek přeskoč, ale nejdéle 3 s:
          // když se dlaždice terénu nenačte (slabá síť), kamera by jinak zůstala viset nad městem
          const waitTerrain = map.getTerrain() && pose.z === 0 && (terrainWait += dt) < 3;
          if (pose.z !== 0) terrainWait = 0;
          if (!waitTerrain)
            try {
              const o = map.calculateCameraOptionsFromTo({ lng: at[0], lat: at[1] } as LngLat, alt, { lng: to[0], lat: to[1] } as LngLat, altTo);
              map.jumpTo({ center: o.center, zoom: o.zoom, bearing: o.bearing, pitch: o.pitch, elevation: altTo });
            } catch {
              /* mimo platný rozsah – snímek přeskoč */
            }
        }
        const ahead = 18; // m před vozem – vůz je ve spodní části obrazu
        const view = (camBearing + yawOff + 360) % 360;
        const rad = (view * Math.PI) / 180;
        const lat = f.lat + (Math.cos(rad) * ahead) / 111_320;
        const lon = f.lon + (Math.sin(rad) * ahead) / (111_320 * Math.cos((f.lat * Math.PI) / 180));
        const c = map.getCenter();
        const z = map.getZoom(), p = map.getPitch();
        const wantP = Math.max(20, Math.min(78, 66 + pitchOff));
        if (!pose) map.jumpTo({
          center: k < 1 ? [c.lng + (lon - c.lng) * k, c.lat + (lat - c.lat) * k] : [lon, lat],
          bearing: view,
          zoom: k < 1 ? z + (18.3 - z) * k * 0.25 : zoomTarget !== null ? z + (zoomTarget - z) * Math.min(1, dt * 12) : z,
          pitch: k < 1 ? p + (wantP - p) * k * 0.25 : p + (wantP - p) * Math.min(1, dt * 6),
        });
      }
    }
    if (live3d) {
      three!.setFrames(frames, followId ?? hl);
      if (map.getZoom() >= 15) map.triggerRepaint();
    }
    if (!due) return;
    lastDraw = ts;
    // ve 3D: vůz odsunutý ve frontě na zastávce – číslo linky jede s modelem
    if (live3d && map.getZoom() >= 15)
      for (const x of frames) {
        const b = three!.backOf(x.id);
        if (b > 0.3 && x.track) {
          const p = pointAt(x.track, x.s - b);
          x.lat = p.lat;
          x.lon = p.lon;
        }
      }
    // jen vozy ve výřezu (s okrajem) – ze ~700 vozů jich je na obrazovce obvykle pár desítek
    const bb = map.getBounds();
    const padLat = (bb.getNorth() - bb.getSouth()) * 0.25, padLon = (bb.getEast() - bb.getWest()) * 0.25;
    const s0 = bb.getSouth() - padLat, n0 = bb.getNorth() + padLat, w0 = bb.getWest() - padLon, e0 = bb.getEast() + padLon;
    const inView = map.getPitch() > 60 ? frames : frames.filter((x) => x.lat >= s0 && x.lat <= n0 && x.lon >= w0 && x.lon <= e0);
    // nic se viditelně nepohnulo (vozy stojí, zdálky se posunou o zlomek pixelu) → mapu
    // nepřekreslovat; překreslí se, až se některý vůz posune aspoň o půl pixelu
    const mPerPx = (40_075_016 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / (512 * Math.pow(2, z));
    const tol = (mPerPx * 0.5) / 111_320;
    let changed = inView.length !== drawn.size || live3d || followId !== null || ts - lastFull > 5000;
    if (!changed)
      for (const x of inView) {
        const o = drawn.get(x.id);
        if (!o || Math.abs(o[0] - x.lon) > tol * 1.5 || Math.abs(o[1] - x.lat) > tol || Math.abs(o[2] - x.bearing) > 4) {
          changed = true;
          break;
        }
      }
    if (!changed) return;
    drawn.clear();
    lastFull = ts;
    for (const x of inView) drawn.set(x.id, [x.lon, x.lat, x.bearing]);
    const features: GeoJSON.Feature[] = inView.map((x) => ({
      type: "Feature",
      properties: { id: x.id, line: x.v.line, icon: iconFor(x.v), bearing: x.bearing, t: x.track || x.snapped ? 1 : 0, color: ICONS[iconFor(x.v).slice(4) as keyof typeof ICONS] },
      geometry: { type: "Point", coordinates: [x.lon, x.lat] },
    }));
    (map.getSource("vozy") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
  };
  raf = requestAnimationFrame(frame);

  const jamTimer = setInterval(() => loadMotionData(model), 2 * 60_000);
  const unsubscribe = subscribeVehicles((all) => {
    model.update([...all.values()].filter((v) => !lines || lines.has(v.line.toUpperCase())));
  });

  /** 3D: od přiblížení 15 místo ikon modely vozů (three.js se načte až při prvním zapnutí) */
  const show3d = (on: boolean) => {
    if (!map.getLayer("vozy")) return;
    const z = 15;
    // ve 3D je místo ikony model – jen u vozů, které už jedou po své trase (t = 1)
    const modeled = ["==", ["get", "t"], 1];
    map.setPaintProperty("vozy", "icon-opacity", on ? ["step", ["zoom"], 1, z, ["case", modeled, 0, 1]] : 1);
    // číslo linky zůstane nad vozem, jen s obrysem v barvě linky místo ikony
    map.setPaintProperty("vozy", "text-halo-color", on ? ["step", ["zoom"], "rgba(0,0,0,0)", z, ["case", modeled, ["get", "color"], "rgba(0,0,0,0)"]] : "rgba(0,0,0,0)");
    map.setPaintProperty("vozy", "text-halo-width", on ? ["step", ["zoom"], 0, z, ["case", modeled, 2.2, 0]] : 0);
    map.setPaintProperty("vozy-hl", "circle-opacity", on ? ["step", ["zoom"], 0.45, z, 0] : 0.45);
    map.setPaintProperty("vozy-hl", "circle-stroke-opacity", on ? ["step", ["zoom"], 1, z, 0] : 1);
    if (three && map.getLayer("vozy-3d")) map.setLayoutProperty("vozy-3d", "visibility", on ? "visible" : "none");
    if (map.getLayer("mesto-3d")) map.setLayoutProperty("mesto-3d", "visibility", on ? "visible" : "none");
  };
  let loading: Promise<void> | null = null;
  // 3D modely (three.js) si stáhni dopředu, ať je přepnutí do 3D okamžité
  const prefetch = window.setTimeout(() => void import("./vehicles3d").catch(() => {}), 4000);
  let disposed = false;
  const handle = (() => {
    disposed = true;
    clearTimeout(prefetch);
    clearInterval(jamTimer);
    map.off("zoomstart", onZoomStart);
    setGyro(false);
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("wheel", onWheel);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    lockHandlers(false);
    followId = null;
    applyLimits(false);
    unsubscribe();
    if (raf) cancelAnimationFrame(raf);
    if (sleepT) window.clearTimeout(sleepT);
    stopped = true; // po odpojení už nic neplánovat
    if (three) {
      if (map.getLayer("vozy-3d")) map.removeLayer("vozy-3d");
      if (map.getLayer("mesto-3d")) map.removeLayer("mesto-3d");
      three.dispose();
    }
  }) as LiveHandle;
  handle.set3d = (on, variant) => {
    want3d = on;
    kick();
    if (on && window.location.search.includes("mapdebug")) Object.assign(window, { __live: handle });
    if (on && !three) {
      loading ??= import("./vehicles3d").then(({ createVehicles3D }) => {
        if (disposed || !map.getLayer("vozy")) return;
        three = createVehicles3D(map, sceneVariant());
        if (rideView !== "third" && followId !== null) handle.setRideView(rideView);
        map.addLayer(three.layer, "vozy-hl");
        // živé město pod popisky mapy (názvy ulic zůstanou čitelné nad silnicemi)
        if (three.city && !map.getLayer("mesto-3d")) {
          const layers = map.getStyle().layers;
          const from = Math.max(0, layers.findIndex((l) => l.id === "budovy-strechy" || l.id === "budovy-3d"));
          const before = layers.slice(from).find((l) => l.type === "symbol")?.id;
          map.addLayer(three.city.layer, before);
        }
        show3d(want3d);
      });
      return;
    }
    three?.setVariant(sceneVariant());
    show3d(on && !!three && !three.failed());
  };
  // ladění: ?mapdebug zpřístupní sledování a polohy vozů v konzoli
  if (window.location.search.includes("mapdebug")) Object.assign(window, { __live: handle, __liveIds: () => model.step(0).map((f) => ({ id: f.id, lat: f.lat, lon: f.lon, t: !!f.track, line: f.v.line })) });
  handle.follow = (id, onEnd) => {
    if (id === null) {
      stopFollow();
      return;
    }
    followEnd = onEnd;
    followId = id;
    kick();
    followStart = performance.now();
    followMissing = 0;
    camBearing = map.getBearing();
    yawOff = 0;
    pitchOff = 0;
    zoomTarget = null;
    handle.setRideView(rideView);
  };
  handle.setSim = (step) => {
    simStep = step;
    kick();
  };
  handle.setGyro = (on) => {
    setGyro(on && followId !== null && rideView !== "third");
    yawOff = 0;
    pitchOff = 0;
  };
  handle.rideZoom = (d) => {
    if (followId === null || rideView !== "third") return;
    zoomTarget = Math.max(15.5, Math.min(map.getMaxZoom(), (zoomTarget ?? map.getZoom()) + d));
  };
  handle.setRideView = (v) => {
    rideView = v;
    const close = v !== "third" && followId !== null;
    applyLimits(close);
    if (followId !== null) lockHandlers(true, close);
    if (!close) setGyro(false);
    // nový pohled začíná rovně ve směru jízdy
    yawOff = 0;
    pitchOff = 0;
    three?.setView(close ? v : "third");
    // z vozu jsou čáry linek a zastávek přes ulici rušivé (nejsou „na světě“) – skrýt
    for (const id of OVERLAYS) {
      if (!map.getLayer(id)) continue;
      if (close) {
        if (!(id in hidden)) hidden[id] = (map.getLayoutProperty(id, "visibility") as string) ?? "visible";
        map.setLayoutProperty(id, "visibility", "none");
      } else if (id in hidden) {
        map.setLayoutProperty(id, "visibility", hidden[id] as "visible" | "none");
        delete hidden[id];
      }
    }
    hideMe(map, close);
    // číslo linky sledovaného vozu by viselo přímo před kamerou
    if (map.getLayer("vozy")) map.setFilter("vozy", close ? ["!=", ["get", "id"], followId] : null);
    if (!close && followId !== null) followStart = performance.now();
  };
  return handle;
}
