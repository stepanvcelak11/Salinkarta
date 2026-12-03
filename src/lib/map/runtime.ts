/** Načtení MapLibre + PMTiles až na požádání (≈1 MB knihoven se nestahuje při startu appky). */
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import type { Mode, Stop } from "@/lib/types";
import { PALETTES, FONT, FONT_B, type MapVariant } from "./style";
import { isDark } from "../appearance";

/**
 * Dlaždice mapy: náš server je čte ze souboru PMTiles AR Geodetu (celé Česko) a posílá
 * ze stejné domény (/api/tiles), CDN je drží. Zdroj jde změnit proměnnou MAP_PMTILES_SOURCE.
 */
export const tilesUrl = () => `${window.location.origin}/api/tiles/{z}/{x}/{y}`;
/** Glyfy písma Noto Sans – vlastní kopie v /public, ať popisky nezávisí na cizím CDN. */
export const GLYPHS_BASE = "/map/fonts";

export const MODE_COLOR: Record<Mode, string> = { tram: "#D8232A", trolleybus: "#00913F", bus: "#0A6CB7" };
export const NIGHT_COLOR = "#24305E";

type MapLib = typeof import("maplibre-gl");
let libPromise: Promise<MapLib> | null = null;

export function loadMapLib(): Promise<MapLib> {
  if (!libPromise) {
    libPromise = import("maplibre-gl")
      .then((ml) => ((ml as unknown as { default?: MapLib }).default ?? ml) as MapLib)
      .catch((e) => {
        libPromise = null;
        throw e;
      });
  }
  return libPromise;
}

export function mapVariant(): MapVariant {
  return isDark() ? "noc" : "den";
}

let webglInfo: { ok: boolean; version: string } | null = null;

/**
 * Umí zařízení WebGL? Zjistí se JEDNOU a zkušební kontext se hned uvolní – iPhone povolí jen
 * pár WebGL kontextů naráz a každý další by tiše „zabil“ ten nejstarší (mapa by zůstala šedá).
 */
export function webgl(): { ok: boolean; version: string } {
  if (webglInfo) return webglInfo;
  try {
    const c = document.createElement("canvas");
    const gl2 = c.getContext("webgl2");
    const gl = gl2 ?? c.getContext("webgl");
    webglInfo = { ok: !!gl, version: gl2 ? "WebGL 2" : gl ? "WebGL 1" : "žádné" };
    (gl as WebGLRenderingContext | null)?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webglInfo = { ok: false, version: "chyba" };
  }
  return webglInfo;
}
export const hasWebGL = () => webgl().ok;

export function primaryMode(modes: Mode[]): Mode {
  return modes.includes("tram") ? "tram" : modes.includes("trolleybus") ? "trolleybus" : "bus";
}

/** Zastávky MHD (z GTFS) jako vrstva: tečka v barvě hlavního druhu dopravy + název. */
export function addStopsLayer(map: MlMap, stops: Stop[], variant: MapVariant, opts: { minzoom?: number; maxzoom?: number; labelMinzoom?: number } = {}) {
  const P = PALETTES[variant];
  const data: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: stops.map((s) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [s.lon, s.lat] },
      properties: { name: s.name, mode: primaryMode(s.modes), lines: s.lines.filter((l) => !l.startsWith("N")).slice(0, 8).join(" · ") },
    })),
  };
  const color = ["match", ["get", "mode"], "tram", MODE_COLOR.tram, "trolleybus", MODE_COLOR.trolleybus, MODE_COLOR.bus] as unknown as string;
  map.addSource("zastavky", { type: "geojson", data });
  map.addLayer({
    id: "zastavky",
    type: "circle",
    source: "zastavky",
    minzoom: opts.minzoom ?? 12,
    maxzoom: opts.maxzoom ?? 24,
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 2.5, 15, 5, 18, 7.5],
      "circle-color": color,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 12, 0.8, 16, 2],
    },
  });
  map.addLayer({
    id: "zastavky-nazvy",
    type: "symbol",
    source: "zastavky",
    minzoom: opts.labelMinzoom ?? 14,
    maxzoom: opts.maxzoom ?? 24,
    layout: {
      "text-field": ["step", ["zoom"], ["get", "name"], 16.5, ["format", ["get", "name"], {}, "\n", {}, ["get", "lines"], { "font-scale": 0.8, "text-font": ["literal", FONT] }]],
      "text-font": FONT_B,
      "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10.5, 18, 13],
      "text-anchor": "top",
      "text-offset": [0, 0.7],
      "text-max-width": 10,
      "text-padding": 2,
      "text-optional": true,
    },
    paint: { "text-color": color, "text-halo-color": P.textHalo, "text-halo-width": 1.6 },
  });
}

/** Modrá tečka polohy uživatele – přidá ji, nebo jen posune (null = schovat). */
export function addUserDot(map: MlMap, p: { lat: number; lon: number } | null) {
  const data: GeoJSON.Geometry | GeoJSON.FeatureCollection = p ? { type: "Point", coordinates: [p.lon, p.lat] } : { type: "FeatureCollection", features: [] };
  const src = map.getSource("ja") as GeoJSONSource | undefined;
  if (src) {
    src.setData(data);
    return;
  }
  if (!p) return;
  map.addSource("ja", { type: "geojson", data });
  map.addLayer({ id: "ja-halo", type: "circle", source: "ja", paint: { "circle-radius": 16, "circle-color": "#1E88E5", "circle-opacity": 0.16 } });
  map.addLayer({ id: "ja", type: "circle", source: "ja", paint: { "circle-radius": 7, "circle-color": "#1E88E5", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
}

/** Štítek (pilulka) nad bodem – HTML prvek pro maplibregl.Marker. */
export function pillElement(text: string, color: string, arrow = true): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = "display:flex;flex-direction:column;align-items:center;pointer-events:none";
  const pill = document.createElement("div");
  pill.textContent = text;
  pill.style.cssText = `background:${color};color:#fff;font:800 12px/1 system-ui,-apple-system,sans-serif;padding:5px 8px;border-radius:9px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,.35)`;
  el.appendChild(pill);
  if (arrow) {
    const a = document.createElement("div");
    a.style.cssText = `width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid ${color}`;
    el.appendChild(a);
  }
  return el;
}

/** Barvy sítě linek: šaliny červeně, trolejbusy zeleně, autobusy žlutě. */
export const LINE_COLORS = { tram: "#D8232A", trolleybus: "#00913F", bus: "#E8A800" } as const;

/**
 * Síť linek MHD (předpočítané úseky po skutečných kolejích a silnicích, public/map/linky.json).
 * Vidět je i při oddálení na celé Brno; při přiblížení čísla linek podél trasy.
 */
export function addLinesLayer(map: MlMap, variant: MapVariant, opts: { opacity?: number; before?: string } = {}) {
  if (map.getSource("linky")) return;
  const P = PALETTES[variant];
  const op = opts.opacity ?? 1;
  const before = opts.before && map.getLayer(opts.before) ? opts.before : map.getLayer("cisla-popisna") ? "cisla-popisna" : undefined;
  const color = ["match", ["get", "m"], 0, LINE_COLORS.tram, 1, LINE_COLORS.trolleybus, LINE_COLORS.bus] as unknown as string;
  // absolutní adresa: GeoJSON stahuje web worker MapLibre, kde by relativní cesta nefungovala
  map.addSource("linky", { type: "geojson", data: `${window.location.origin}/map/linky.json`, tolerance: 0.5 });
  // druhy dopravy vedle sebe jako koleje: šalina uprostřed, trolejbus a autobus po stranách
  const W: [number, number][] = [[10, 1.3], [13, 2.2], [16, 3.6], [18, 5]];
  const width = ["interpolate", ["linear"], ["zoom"], ...W.flat()] as unknown as number;
  const offset = ["interpolate", ["linear"], ["zoom"], ...W.flatMap(([z, w]) => [z, ["match", ["get", "m"], 0, 0, 1, w + 0.4, -(w + 0.4)]])] as unknown as number;
  map.addLayer(
    {
      id: "linky-lem",
      type: "line",
      source: "linky",
      minzoom: 9,
      layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["-", 2, ["get", "m"]] },
      paint: { "line-color": P.textHalo, "line-opacity": 0.7 * op, "line-width": ["interpolate", ["linear"], ["zoom"], ...W.flatMap(([z, w]) => [z, w + 1.6])] as unknown as number, "line-offset": offset },
    },
    before,
  );
  map.addLayer(
    {
      id: "linky",
      type: "line",
      source: "linky",
      minzoom: 9,
      layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["-", 2, ["get", "m"]] },
      paint: {
        "line-color": color,
        // výraz se zoomem musí být navrchu (MapLibre nedovolí interpolate vnořený do násobení)
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0.95 * op, 16, 0.8 * op],
        "line-width": width,
        "line-offset": offset,
      },
    },
    before,
  );
  if (op >= 0.9) {
    map.addLayer(
      {
        id: "linky-cisla",
        type: "symbol",
        source: "linky",
        minzoom: 14.5,
        layout: {
          "symbol-placement": "line",
          "symbol-spacing": 260,
          "text-field": ["get", "l"],
          "text-font": FONT_B,
          "text-size": ["interpolate", ["linear"], ["zoom"], 14.5, 10.5, 17, 13, 19, 15],
          "text-max-angle": 30,
          "text-padding": 4,
          "text-offset": ["match", ["get", "m"], 0, ["literal", [0, 0]], 1, ["literal", [0, 0.9]], ["literal", [0, -0.9]]],
        },
        paint: { "text-color": color, "text-halo-color": P.textHalo, "text-halo-width": 2.2 },
      },
      before,
    );
  }
}
