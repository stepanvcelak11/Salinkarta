/**
 * Styl vektorové mapy BrnoGo.
 *
 * Podklad je převzatý 1:1 z appky AR Geodet (js/mapa-styl.js, styl „stavba“): stejná data
 * (Protomaps Basemap v4 v souboru PMTiles; dlaždice posílá náš server /api/tiles), stejné palety den/noc, stejné šířky silnic
 * s hranou, budovy, chodníky, vodstvo i popisky. Pro MHD je doladěný:
 *   • tramvajové koleje v barvě šalin,
 *   • nástupiště a peróny,
 *   • vybraná místa (úřady, školy, kultura, nákupy, parky, nádraží) s barevnou tečkou a názvem,
 *   • WC a pítka z OpenStreetMap od velkého přiblížení,
 *   • názvy čtvrtí a ulic dřív než u geodetů.
 * Zastávky MHD se kreslí z vlastních dat (GTFS) – viz ./layers.ts.
 */
import type { StyleSpecification, ExpressionSpecification, LayerSpecification } from "maplibre-gl";

export type MapVariant = "den" | "noc";

export interface Palette {
  zem: string; voda: string; vodaCara: string; les: string; pole: string; trava: string; zastavba: string; prumysl: string; kolej: string;
  budova: string; budovaHrana: string; silnice: string; silniceHrana: string; dalnice: string; cesta: string; hranice: string; text: string;
  textHalo: string; cislo: string; chodnik: string;
  /* MHD doplňky */
  tram: string; peron: string; poi: { urad: string; kultura: string; nakupy: string; zelen: string; doprava: string; sluzby: string };
}

/** Palety z AR Geodetu (den, noc) + barvy pro MHD vrstvy. */
export const PALETTES: Record<MapVariant, Palette> = {
  den: {
    zem: "#f1f2ee", voda: "#a8c8dc", vodaCara: "#7fb0cc", les: "#c6d9b3", pole: "#efeedb", trava: "#d9e6c4", zastavba: "#e9e8e2", prumysl: "#e2e0e0", kolej: "#8a8a8a",
    budova: "#d8d3c6", budovaHrana: "#a89f8c", silnice: "#ffffff", silniceHrana: "#b9b4a8", dalnice: "#f6d58a", cesta: "#c9b99a", hranice: "#9a7ab8", text: "#2f3530",
    textHalo: "#f1f2ee", cislo: "#5b4e3a", chodnik: "#8f8a7c",
    tram: "#d8232a", peron: "#cfc9bb",
    poi: { urad: "#4a5d8a", kultura: "#9b3d8a", nakupy: "#c0622a", zelen: "#3f8a4a", doprava: "#0a6cb7", sluzby: "#1c8bb0" },
  },
  noc: {
    zem: "#151a19", voda: "#173040", vodaCara: "#2a5570", les: "#1a2820", pole: "#1b1f1a", trava: "#1c2a1e", zastavba: "#1c2120", prumysl: "#212524", kolej: "#6a6f6d",
    budova: "#2a312f", budovaHrana: "#4c5754", silnice: "#39423f", silniceHrana: "#1a1f1e", dalnice: "#6b5a2a", cesta: "#4a4335", hranice: "#6f5a8a", text: "#d5ddd8",
    textHalo: "#151a19", cislo: "#c9b98f", chodnik: "#6e7672",
    tram: "#ff6b6b", peron: "#3a4240",
    poi: { urad: "#9fb2e0", kultura: "#e39bd3", nakupy: "#f0a46e", zelen: "#8fd29a", doprava: "#6fb6f0", sluzby: "#7fd3ee" },
  },
};

export const FONT = ["Noto Sans Regular"];
export const FONT_B = ["Noto Sans Medium"];

/** Šířky silnic podle kind_detail (z AR Geodetu) – px na z12 a z18. */
const SIRKY: Record<string, [number, number]> = {
  motorway: [3, 22], trunk: [2.5, 18], primary: [2, 16], secondary: [1.6, 13], tertiary: [1.3, 11],
  residential: [0.9, 9], unclassified: [0.9, 8], service: [0.5, 5], living_street: [0.8, 7], pedestrian: [0.6, 6],
  track: [0.4, 3], path: [0.3, 2], footway: [0.3, 2], cycleway: [0.3, 2.5], steps: [0.3, 2], bridleway: [0.3, 2],
  sidewalk: [0.2, 1.6], crossing: [0.2, 1.6], corridor: [0.2, 1.4], pier: [0.3, 2], driveway: [0.3, 2.5],
};
const CHODNIKY = ["sidewalk", "crossing"];

const sirka = (z12: number, z18: number): ExpressionSpecification => ["interpolate", ["exponential", 1.6], ["zoom"], 12, z12, 18, z18];
function sirkaSilnic(nasob: number): ExpressionSpecification {
  const m = (i: 0 | 1) => {
    const x: unknown[] = ["match", ["get", "kind_detail"]];
    for (const k of Object.keys(SIRKY)) x.push(k, SIRKY[k][i] * nasob);
    x.push((i ? 7 : 0.8) * nasob);
    return x as ExpressionSpecification;
  };
  return ["interpolate", ["exponential", 1.6], ["zoom"], 12, m(0), 18, m(1)];
}
const nazev: ExpressionSpecification = ["coalesce", ["get", "name:cs"], ["get", "name"]];

/** Skupiny míst, které dávají smysl pro orientaci v MHD. */
const POI_SKUPINY: { id: keyof Palette["poi"]; kinds: string[]; minzoom: number }[] = [
  { id: "doprava", kinds: ["station", "bus_station", "aerodrome", "ferry_terminal"], minzoom: 12.5 },
  { id: "urad", kinds: ["university", "college", "hospital", "townhall", "courthouse", "library", "school", "clinic", "police", "post_office", "embassy", "fire_station"], minzoom: 15.3 },
  { id: "kultura", kinds: ["museum", "theatre", "cinema", "concert_hall", "arts_centre", "castle", "attraction", "zoo", "viewpoint", "gallery", "planetarium", "place_of_worship", "stadium", "theme_park"], minzoom: 15.3 },
  { id: "nakupy", kinds: ["mall", "supermarket", "department_store", "marketplace", "hypermarket"], minzoom: 15.8 },
  { id: "zelen", kinds: ["park", "garden", "nature_reserve", "swimming_pool", "sports_centre", "water_park", "dog_park"], minzoom: 15.8 },
];

export function buildStyle(variant: MapVariant, tilesUrl: string, glyphsBase: string): StyleSpecification {
  const P = PALETTES[variant];
  const notRail: ExpressionSpecification = ["all", ["!=", ["get", "kind"], "rail"], ["!=", ["get", "kind"], "ferry"], ["!=", ["get", "kind"], "aerialway"]];

  const layers: LayerSpecification[] = [
    { id: "pozadi", type: "background", paint: { "background-color": P.zem } },
    { id: "zem", type: "fill", source: "pm", "source-layer": "earth", paint: { "fill-color": P.zem } },
    { id: "pokryv-les", type: "fill", source: "pm", "source-layer": "landcover", filter: ["in", ["get", "kind"], ["literal", ["forest", "wood", "scrub"]]], paint: { "fill-color": P.les } },
    { id: "pokryv-pole", type: "fill", source: "pm", "source-layer": "landcover", filter: ["in", ["get", "kind"], ["literal", ["farmland", "grassland", "barren"]]], paint: { "fill-color": ["match", ["get", "kind"], "farmland", P.pole, "grassland", P.trava, P.zem] } },
    { id: "uziti-zastavba", type: "fill", source: "pm", "source-layer": "landuse", filter: ["in", ["get", "kind"], ["literal", ["residential", "commercial", "neighbourhood", "university", "college", "school", "hospital"]]], paint: { "fill-color": P.zastavba } },
    { id: "uziti-prumysl", type: "fill", source: "pm", "source-layer": "landuse", filter: ["in", ["get", "kind"], ["literal", ["industrial", "railway", "quarry", "military", "aerodrome", "landfill"]]], paint: { "fill-color": P.prumysl } },
    { id: "uziti-zelen", type: "fill", source: "pm", "source-layer": "landuse", filter: ["in", ["get", "kind"], ["literal", ["park", "garden", "grass", "cemetery", "golf_course", "pitch", "playground", "allotments", "forest", "wood", "orchard", "farmland", "meadow", "village_green", "recreation_ground", "nature_reserve", "protected_area", "dog_park"]]], paint: { "fill-color": ["match", ["get", "kind"], "forest", P.les, "wood", P.les, "farmland", P.pole, "orchard", P.les, P.trava] } },
    // MHD: nástupiště a pěší zóny jako světlejší plocha – je vidět, kde se nastupuje
    { id: "uziti-peron", type: "fill", source: "pm", "source-layer": "landuse", minzoom: 15, filter: ["in", ["get", "kind"], ["literal", ["platform", "pedestrian"]]], paint: { "fill-color": P.peron, "fill-opacity": 0.75 } },
    { id: "voda", type: "fill", source: "pm", "source-layer": "water", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": P.voda } },
    { id: "voda-cary", type: "line", source: "pm", "source-layer": "water", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": P.vodaCara, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 12, ["match", ["get", "kind"], "river", 1.2, 0.6], 18, ["match", ["get", "kind"], "river", 6, 2.5]] } },
    { id: "silnice-hrana", type: "line", source: "pm", "source-layer": "roads", minzoom: 11, filter: notRail, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": P.silniceHrana, "line-width": sirkaSilnic(1.35) } },
    { id: "silnice", type: "line", source: "pm", "source-layer": "roads", minzoom: 11, filter: ["all", notRail, ["!=", ["get", "kind"], "path"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["match", ["get", "kind"], "highway", P.dalnice, P.silnice], "line-width": sirkaSilnic(1) } },
    { id: "cesty", type: "line", source: "pm", "source-layer": "roads", minzoom: 13, filter: ["all", ["==", ["get", "kind"], "path"], ["!", ["in", ["get", "kind_detail"], ["literal", CHODNIKY]]]], paint: { "line-color": P.cesta, "line-width": sirkaSilnic(1), "line-dasharray": [3, 2] } },
    { id: "chodniky", type: "line", source: "pm", "source-layer": "roads", minzoom: 15, filter: ["all", ["==", ["get", "kind"], "path"], ["in", ["get", "kind_detail"], ["literal", CHODNIKY]]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": P.chodnik, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 15, 0.6, 19, 2.4] } },
    { id: "prechody", type: "line", source: "pm", "source-layer": "roads", minzoom: 16, filter: ["all", ["==", ["get", "kind"], "path"], ["==", ["get", "kind_detail"], "crossing"]], paint: { "line-color": P.zem, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 16, 0.4, 19, 1.4], "line-dasharray": [1.5, 1.5] } },
    // železnice (bez tramvají)
    { id: "koleje", type: "line", source: "pm", "source-layer": "roads", minzoom: 11, filter: ["all", ["==", ["get", "kind"], "rail"], ["!", ["in", ["get", "kind_detail"], ["literal", ["tram", "disused", "abandoned"]]]]], paint: { "line-color": P.kolej, "line-width": sirka(0.8, 3) } },
    { id: "koleje-prazce", type: "line", source: "pm", "source-layer": "roads", minzoom: 14, filter: ["all", ["==", ["get", "kind"], "rail"], ["!", ["in", ["get", "kind_detail"], ["literal", ["tram", "disused", "abandoned"]]]]], paint: { "line-color": P.zem, "line-width": sirka(0.5, 2), "line-dasharray": [4, 4] } },
    // MHD: tramvajové koleje v barvě šalin
    { id: "tramvaje", type: "line", source: "pm", "source-layer": "roads", minzoom: 11, filter: ["all", ["==", ["get", "kind"], "rail"], ["==", ["get", "kind_detail"], "tram"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": P.tram, "line-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.35, 15, 0.6], "line-width": sirka(0.7, 2.6) } },
    { id: "budovy", type: "fill", source: "pm", "source-layer": "buildings", minzoom: 13, paint: { "fill-color": P.budova, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0.55, 16, 0.95] } },
    { id: "budovy-hrana", type: "line", source: "pm", "source-layer": "buildings", minzoom: 14, paint: { "line-color": P.budovaHrana, "line-width": ["interpolate", ["linear"], ["zoom"], 14, 0.4, 18, 1.4] } },
    { id: "hranice", type: "line", source: "pm", "source-layer": "boundaries", filter: ["<=", ["get", "kind_detail"], 4], paint: { "line-color": P.hranice, "line-width": ["match", ["get", "kind_detail"], 2, 2, 1], "line-dasharray": [4, 2] } },
    // popisky
    { id: "cisla-popisna", type: "symbol", source: "pm", "source-layer": "buildings", minzoom: 17, filter: ["has", "addr_housenumber"], layout: { "text-field": ["get", "addr_housenumber"], "text-font": FONT, "text-size": 10, "text-padding": 2 }, paint: { "text-color": P.cislo, "text-halo-color": P.textHalo, "text-halo-width": 1 } },
    { id: "ulice-nazvy", type: "symbol", source: "pm", "source-layer": "roads", minzoom: 14, filter: ["all", ["has", "name"], ["!=", ["get", "kind"], "rail"]], layout: { "symbol-placement": "line", "text-field": nazev, "text-font": FONT, "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10, 18, 13], "symbol-spacing": 350 }, paint: { "text-color": P.text, "text-halo-color": P.textHalo, "text-halo-width": 1.2 } },
    { id: "voda-nazvy", type: "symbol", source: "pm", "source-layer": "water", minzoom: 13, filter: ["has", "name"], layout: { "symbol-placement": "line", "text-field": nazev, "text-font": FONT, "text-size": 10 }, paint: { "text-color": P.vodaCara, "text-halo-color": P.textHalo, "text-halo-width": 1 } },
  ];

  // MHD: vybraná místa – barevná tečka + název (pro orientaci „kde co je“)
  for (const g of POI_SKUPINY) {
    const filter: ExpressionSpecification = ["all", ["in", ["get", "kind"], ["literal", g.kinds]], ["has", "name"]];
    const color = P.poi[g.id];
    layers.push(
      { id: `poi-${g.id}-tecka`, type: "circle", source: "pm", "source-layer": "pois", minzoom: g.minzoom, filter, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 14, 2.5, 18, 4.5], "circle-color": color, "circle-stroke-color": P.textHalo, "circle-stroke-width": 1.2 } },
      {
        id: `poi-${g.id}`, type: "symbol", source: "pm", "source-layer": "pois", minzoom: g.minzoom, filter,
        layout: { "text-field": nazev, "text-font": g.id === "doprava" ? FONT_B : FONT, "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10, 18, 12.5], "text-anchor": "top", "text-offset": [0, 0.5], "text-max-width": 9, "text-padding": 3, "text-optional": true },
        paint: { "text-color": color, "text-halo-color": P.textHalo, "text-halo-width": 1.4 },
      },
    );
  }

  // WC a pítka z OSM (doplněk k záložce WC & pítka)
  layers.push(
    { id: "poi-wc-pitka", type: "circle", source: "pm", "source-layer": "pois", minzoom: 16, filter: ["in", ["get", "kind"], ["literal", ["toilets", "drinking_water"]]], paint: { "circle-radius": 4, "circle-color": ["match", ["get", "kind"], "toilets", "#7c4dff", "#1c8bb0"], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } },
    { id: "poi-wc-pitka-text", type: "symbol", source: "pm", "source-layer": "pois", minzoom: 17, filter: ["in", ["get", "kind"], ["literal", ["toilets", "drinking_water"]]], layout: { "text-field": ["match", ["get", "kind"], "toilets", "WC", "pítko"], "text-font": FONT_B, "text-size": 10, "text-anchor": "left", "text-offset": [0.7, 0], "text-optional": true }, paint: { "text-color": ["match", ["get", "kind"], "toilets", "#7c4dff", "#1c8bb0"], "text-halo-color": P.textHalo, "text-halo-width": 1.2 } },
    // sídla a čtvrti
    { id: "sidla", type: "symbol", source: "pm", "source-layer": "places", maxzoom: 16, filter: ["in", ["get", "kind"], ["literal", ["locality", "neighbourhood", "macrohood", "region", "country"]]], layout: { "text-field": nazev, "text-font": FONT_B, "text-size": ["interpolate", ["linear"], ["zoom"], 6, 11, 14, 15], "text-max-width": 8, "text-transform": ["match", ["get", "kind"], "neighbourhood", "none", "macrohood", "uppercase", "none"], "text-letter-spacing": ["match", ["get", "kind"], "macrohood", 0.08, 0] }, paint: { "text-color": P.text, "text-halo-color": P.textHalo, "text-halo-width": 1.5, "text-opacity": 0.85 } },
  );

  return {
    version: 8,
    name: `BrnoGo · ${variant}`,
    glyphs: `${glyphsBase}/{fontstack}/{range}.pbf`,
    sources: { pm: { type: "vector", tiles: [tilesUrl], minzoom: 0, maxzoom: 15, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Protomaps' } },
    layers,
  };
}
