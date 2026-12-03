/**
 * Budovy ve 3D realističtěji: fasády v odstínech typických pro Brno (omítky starého města –
 * okr, pískovec, krémová, šedá; vysoké moderní domy šedé a modrošedé, jako sklo a beton)
 * a střechy jako samostatná „čepička“ – nižší domy pálené tašky, vysoké ploché šedé střechy.
 * Odstín se volí podle čísla prvku v datech, takže sousední domy nejsou stejné.
 */
import type { ExpressionSpecification, LayerSpecification } from "maplibre-gl";
import type { MapVariant } from "./style";
import { sceneVariant } from "./sun";

const H: ExpressionSpecification = ["coalesce", ["get", "height"], 8];
const BASE: ExpressionSpecification = ["coalesce", ["get", "min_height"], 0];
/** pseudonáhodné číslo 0–9 podle id prvku a výšky */
const PICK: ExpressionSpecification = ["%", ["abs", ["round", ["+", ["*", ["to-number", ["id"], 0], 0.618], ["*", H, 7.31]]]], 10];

const FACADES: Record<MapVariant, { old: string[]; tall: string[]; roofOld: string[]; roofFlat: string }> = {
  den: {
    old: ["#e9dcc0", "#ddc9a3", "#efe5d0", "#d3c4a6", "#e4d2ae", "#cdbb98", "#e8e1d3", "#d8cdb8", "#e6c9a0", "#c9c2b4"],
    tall: ["#b9c0c6", "#a9b4be", "#c6c9c9", "#9fa9b2", "#cfd0cc"],
    roofOld: ["#a4553a", "#9a4b33", "#7f4a3a", "#b0603f", "#6e6a66"],
    roofFlat: "#8f9296",
  },
  noc: {
    old: ["#3f3a32", "#433b30", "#3a3732", "#40382e", "#453d33", "#3b352c", "#3a3935", "#3e3a33", "#463b2f", "#393733"],
    tall: ["#343a40", "#30373e", "#383b3d", "#2d343b", "#3b3c3b"],
    roofOld: ["#4a2a20", "#45261d", "#3b2620", "#50301f", "#33312f"],
    roofFlat: "#2c2e31",
  },
};

const matchPick = (arr: string[]): ExpressionSpecification => {
  const m: unknown[] = ["match", ["%", PICK, arr.length]];
  arr.forEach((c, i) => m.push(i, c));
  m.push(arr[0]);
  return m as ExpressionSpecification;
};

export function buildingColor(variant: MapVariant): ExpressionSpecification {
  const F = FACADES[variant];
  return ["case", [">", H, 30], matchPick(F.tall), matchPick(F.old)];
}

export function roofColor(variant: MapVariant): ExpressionSpecification {
  const F = FACADES[variant];
  return ["case", [">", H, 24], F.roofFlat, matchPick(F.roofOld)];
}

/** střechy: tenká vrstva nad budovou (u nízkých domů pálené tašky, u vysokých šedé ploché) */
export function roofLayer(variant: MapVariant, visible = true): LayerSpecification {
  const F = FACADES[variant];
  return {
    id: "budovy-strechy",
    type: "fill-extrusion",
    source: "pm",
    "source-layer": "buildings",
    minzoom: 14.5,
    filter: ["!=", ["get", "kind"], "building_part"],
    layout: { visibility: visible ? "visible" : "none" },
    paint: {
      "fill-extrusion-color": roofColor(variant),
      "fill-extrusion-opacity": 0.95,
      "fill-extrusion-base": H,
      "fill-extrusion-height": ["+", H, ["case", [">", H, 24], 0.5, 1.1]],
      "fill-extrusion-vertical-gradient": false,
    },
  };
}

export function wallsPaint(variant: MapVariant): Record<string, unknown> {
  return {
    "fill-extrusion-color": buildingColor(variant),
    "fill-extrusion-opacity": 0.96,
    "fill-extrusion-height": H,
    "fill-extrusion-base": BASE,
    // bez tmavnutí k zemi – fasády mají jednotný odstín jako ve skutečnosti
    "fill-extrusion-vertical-gradient": false,
  };
}

/** barvy podkladu ve 3D: místo „mapové“ bílé a světle šedé skutečná dlažba, asfalt a tráva */
const GROUND: Record<MapVariant, Record<string, string>> = {
  den: { voda: "#8fb2c6", pozadi: "#c8c4ba", zem: "#c8c4ba", "uziti-zastavba": "#bfbab0", "uziti-prumysl": "#b5b2ac", "uziti-peron": "#b1aca2", silnice: "#86888c", "silnice-hrana": "#6f7175", chodniky: "#a29e95", cesty: "#a89a7c" },
  noc: { voda: "#1b3141", pozadi: "#24272a", zem: "#24272a", "uziti-zastavba": "#222528", "uziti-prumysl": "#212325", "uziti-peron": "#2a2c2e", silnice: "#2e3134", "silnice-hrana": "#1b1d1f", chodniky: "#34373a", cesty: "#3a3529" },
};
const PROP: Record<string, string> = { pozadi: "background-color", silnice: "line-color", "silnice-hrana": "line-color", chodniky: "line-color", cesty: "line-color" };
const saved = new WeakMap<object, Record<string, unknown>>();

/** Ve 3D přebarví podklad mapy na realistické odstíny (tráva podle ročního období); ve 2D vrátí původní. */
export function realGround(map: import("maplibre-gl").Map, on: boolean, variant: MapVariant) {
  let orig = saved.get(map);
  const m = new Date().getMonth();
  const winter = m >= 10 || m <= 1;
  const green = variant === "noc" ? (winter ? "#23291f" : "#1f2c1f") : winter ? "#a3a88a" : "#93ad6f";
  const wood = variant === "noc" ? "#1c241a" : winter ? "#8b8f76" : "#6f8f52";
  const colors: Record<string, unknown> = {
    ...GROUND[variant],
    "uziti-zelen": ["match", ["get", "kind"], ["forest", "wood", "orchard"], wood, green],
    "pokryv-les": wood,
  };
  for (const [id, c] of Object.entries(colors)) {
    if (!map.getLayer(id)) continue;
    const prop = PROP[id] ?? "fill-color";
    if (on) {
      if (!orig) saved.set(map, (orig = {}));
      if (!(id in orig)) orig[id] = map.getPaintProperty(id, prop);
      map.setPaintProperty(id, prop, c);
    } else if (orig && id in orig) {
      map.setPaintProperty(id, prop, orig[id]);
      delete orig[id];
    }
  }
}

const timers = new WeakMap<object, number>();

/**
 * Barvy 3D scény (fasády, střechy, podklad) podle skutečné denní doby – ne podle světlého či
 * tmavého motivu aplikace, aby domy seděly k ulicím, stromům a světlu slunce. Ve 2D (on = false)
 * vrátí původní barvy motivu; 2D mapa se tím nemění. Za soumraku se scéna sama přepne.
 */
export function scene3d(map: import("maplibre-gl").Map, on: boolean, uiVariant: MapVariant) {
  const apply = () => {
    const v = on ? sceneVariant() : uiVariant;
    if (map.getLayer("budovy-3d")) map.setPaintProperty("budovy-3d", "fill-extrusion-color", buildingColor(v));
    if (map.getLayer("budovy-strechy")) map.setPaintProperty("budovy-strechy", "fill-extrusion-color", roofColor(v));
    realGround(map, on, v);
    return v;
  };
  window.clearInterval(timers.get(map));
  timers.delete(map);
  let last = apply();
  if (!on) return;
  map.once("remove", () => window.clearInterval(timers.get(map)));
  timers.set(
    map,
    window.setInterval(() => {
      try {
        if (sceneVariant() === last) return;
        // nová paleta podkladu: nejdřív vrátit původní barvy, pak nastavit nové
        realGround(map, false, last);
        last = apply();
      } catch {
        window.clearInterval(timers.get(map));
      }
    }, 60_000),
  );
}
