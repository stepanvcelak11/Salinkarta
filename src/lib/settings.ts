import { z } from "zod";
import { DEFAULT_WEIGHTS } from "./scoring";
import { URBAN_DETOUR, WALK_SPEED_KMH } from "./geo";
import { TRAVEL_STYLES } from "./travelStyle";

export const DESTINATION_ICONS = ["home", "work", "school", "station", "shop", "heart", "star", "sport"] as const;
export type DestinationIcon = (typeof DESTINATION_ICONS)[number];

const coord = z.number().finite();

export const destinationSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(32),
  icon: z.enum(DESTINATION_ICONS),
  role: z.enum(["home", "work", "other"]),
  placeName: z.string().max(80),
  lat: coord.min(48).max(50.5),
  lon: coord.min(15).max(18.5),
  priority: z.number().int(),
  /** konkrétní zastávky pro tento cíl (např. šalina a autobus s různými názvy) */
  stops: z.array(z.object({ id: z.string().min(1).max(120), name: z.string().max(80) })).max(4).default([]),
  /** kdy má být cíl na úvodní obrazovce první (dny 0 = neděle … 6 = sobota, minuty dne) */
  when: z.array(z.object({ days: z.array(z.number().int().min(0).max(6)).max(7), from: z.number().int().min(0).max(1440), to: z.number().int().min(0).max(1440) })).max(4).default([]),
});

export type Destination = z.infer<typeof destinationSchema>;

export const passSchema = z.object({
  /** konec platnosti Šalinkarty (YYYY-MM-DD) */
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  /** typ jízdenky, např. „Roční · zóny 100+101“ */
  label: z.string().max(60),
  /** nosič, např. „Apple Pay •• 1234“ nebo „Občanka“ */
  carrier: z.string().max(60),
  /** vlastní odkaz na stránku Brno iD (např. přímo sekce se Šalinkartou) */
  url: z.string().max(400).refine((v) => v === "" || /^https:\/\//.test(v), "Odkaz musí začínat https://"),
});

export type SalinkartaPass = z.infer<typeof passSchema>;

export const DEFAULT_PASS: SalinkartaPass = { validTo: null, label: "", carrier: "", url: "" };

/** Nástroje, které si lze dát do spodní lišty (Nastavení je v ní vždy). */
export const DOCK_ITEMS = ["ticket", "rescue", "parking", "traffic", "night", "disruptions", "map", "brno3d", "stats", "sim"] as const;
export type DockItem = (typeof DOCK_ITEMS)[number];
export const DOCK_MAX = 4;
export const DEFAULT_DOCK: DockItem[] = ["parking", "traffic", "rescue", "ticket"];

/** vzhled mé polohy na mapě */
export const ME_STYLES = ["pulse", "radar", "arrow", "neon", "vehicle", "avatar", "heart", "star", "orbit", "pin"] as const;
export type MeStyle = (typeof ME_STYLES)[number];
export const ME_COLORS = { blue: "#1E88E5", red: "#E53935", green: "#16A34A", purple: "#7C3AED", orange: "#F97316", yellow: "#EAB308", pink: "#EC4899", teal: "#0D9488", black: "#1F2937" } as const;
export type MeColor = keyof typeof ME_COLORS;
export const ME_EMOJI = ["😎", "🙂", "🐱", "🐶", "🦊", "🐻", "🐼", "🐸", "🦄", "👻", "🚀", "🧑‍🎓"] as const;
export const ME_SIZES = { s: 0.8, m: 1, l: 1.25 } as const;
export const ME_SPEEDS = ["off", "slow", "normal", "fast"] as const;

const meCustomSchema = z.object({
  color: z.enum(Object.keys(ME_COLORS) as [MeColor, ...MeColor[]]),
  size: z.enum(["s", "m", "l"]),
  speed: z.enum(ME_SPEEDS),
  emoji: z.string().min(1).max(16),
  vehicle: z.enum(["tram", "trolleybus", "bus"]),
  initials: z.string().max(3),
  cone: z.boolean(),
  rainbow: z.boolean(),
});
export type MeCustom = z.infer<typeof meCustomSchema>;
export type MeLook = MeCustom & { style: MeStyle };

const ME_BASE: MeCustom = { color: "blue", size: "m", speed: "normal", emoji: "😎", vehicle: "tram", initials: "JÁ", cone: true, rainbow: true };
/** výchozí úprava každého stylu (vlastní barva apod.) */
export const ME_DEFAULTS: Record<MeStyle, MeCustom> = {
  pulse: { ...ME_BASE },
  radar: { ...ME_BASE, color: "green" },
  arrow: { ...ME_BASE },
  neon: { ...ME_BASE, color: "pink" },
  vehicle: { ...ME_BASE, color: "red" },
  avatar: { ...ME_BASE, color: "orange", emoji: "🦊" },
  heart: { ...ME_BASE, color: "pink" },
  star: { ...ME_BASE, color: "yellow" },
  orbit: { ...ME_BASE, color: "purple" },
  pin: { ...ME_BASE, color: "red" },
};
/** vzhled vybraného stylu včetně mých úprav */
export function resolveMe(me: { style: MeStyle; custom: Partial<Record<MeStyle, Partial<MeCustom>>> }, style: MeStyle = me.style): MeLook {
  return { ...ME_DEFAULTS[style], ...(me.custom[style] ?? {}), style };
}

export const THEMES = ["system", "light", "dark"] as const;
export const ACCENTS = ["red", "blue", "green", "purple", "orange", "pink"] as const;
export type Accent = (typeof ACCENTS)[number];
/** barva zvýraznění: [světlý motiv, tmavý motiv] jako „r g b“ */
export const ACCENT_RGB: Record<Accent, [string, string, string]> = {
  red: ["200 20 31", "255 92 98", "Červená"],
  blue: ["10 108 183", "77 160 235", "Modrá"],
  green: ["0 133 58", "52 199 112", "Zelená"],
  purple: ["110 60 200", "170 130 255", "Fialová"],
  orange: ["184 82 0", "255 159 40", "Oranžová"],
  pink: ["200 30 110", "255 100 170", "Růžová"],
};

/** bloky úvodní obrazovky (pořadí = pořadí na obrazovce) */
export const HOME_BLOCKS = ["search", "alerts", "stop", "destinations", "notices", "stats", "night"] as const;
export type HomeBlock = (typeof HOME_BLOCKS)[number];
export const DEFAULT_HOME: HomeBlock[] = ["search", "alerts", "stop", "destinations", "notices", "night"];

export const settingsSchema = z.object({
  version: z.literal(1),
  destinations: z.array(destinationSchema).max(8),
  weights: z.object({
    tram: z.number().min(0.5).max(5),
    trolleybus: z.number().min(0.5).max(5),
    bus: z.number().min(0.5).max(5),
  }),
  radiusM: z.number().int().min(200).max(2000),
  walkSpeedKmh: z.number().min(2).max(8),
  detour: z.number().min(1).max(2),
  /** minuty navíc na cestu z budovy ven (připočtou se k chůzi) */
  exitBufferMin: z.number().int().min(0).max(15).default(0),
  travelStyle: z.enum(TRAVEL_STYLES).default("balanced"),
  locationMode: z.enum(["gps", "simulated"]),
  simulatedPlaceId: z.string(),
  manualStopId: z.string().nullable(),
  pass: passSchema.default(DEFAULT_PASS),
  /** co je ve spodní liště (pořadí zleva) */
  dock: z.array(z.enum(DOCK_ITEMS)).max(DOCK_MAX).default(DEFAULT_DOCK),
  /** autoškola šaliny už byla jednou nabídnuta ve spodní liště */
  simDock: z.boolean().default(false),
  /** živé polohy vozů v mapách */
  liveVehicles: z.boolean().default(true),
  /** dojezdová mapa „Kam to stihnu?“ ve velké mapě */
  reachMap: z.boolean().default(false),
  /** vzhled aplikace */
  appearance: z
    .object({
      theme: z.enum(THEMES).default("system"),
      accent: z.enum(ACCENTS).default("red"),
      /** velikost písma (1 = výchozí) */
      textScale: z.number().min(0.85).max(1.6).default(1),
      /** bez animací (úvodní obrazovka, částice) */
      reduceMotion: z.boolean().default(false),
      /** vysoký kontrast (výraznější text a okraje) */
      contrast: z.enum(["normal", "high"]).default("normal"),
    })
    .default({}),
  /** úsporný režim baterie: auto = sám při slabé baterii */
  eco: z.enum(["auto", "on", "off"]).catch("auto").default("auto"),
  /** jak vypadá moje poloha na mapě */
  me: z
    .object({
      style: z.enum(ME_STYLES).catch("pulse").default("pulse"),
      /** moje úpravy jednotlivých stylů (každý si pamatuje svoje) */
      custom: z.record(z.enum(ME_STYLES), meCustomSchema.partial()).catch({}).default({}),
    })
    .default({}),
  /** úvodní obrazovka: co a v jakém pořadí ukazovat */
  home: z
    .object({
      blocks: z.array(z.enum(HOME_BLOCKS)).max(HOME_BLOCKS.length).default(DEFAULT_HOME),
      /** velikost dlaždic cílů */
      density: z.enum(["comfy", "compact"]).default("comfy"),
      /** karta Poslední rozjezd: vždy / jen večer a v noci */
      night: z.enum(["always", "evening"]).default("always"),
    })
    .default({}),
  /** úvodní obrazovka se učí, kam kdy jezdíš */
  smartOrder: z.boolean().default(true),
  /** upozornění během cesty („Jedu tímto“) */
  alerts: z
    .object({
      /** kolik minut předem upozornit „Vyraz teď“ */
      leaveLeadMin: z.number().int().min(0).max(10).default(1),
      /** budík zastávku před výstupem */
      alight: z.boolean().default(true),
      /** hlídat přestupy a hledat náhradu */
      transfer: z.boolean().default(true),
      /** nechat displej svítit během cesty (aplikace pak hlídá spolehlivěji) */
      keepAwake: z.boolean().default(false),
    })
    .default({}),
  /** v dešti a mrazu preferovat spoje s kratší chůzí a zastávky s budkou */
  weatherAware: z.boolean().default(true),
  /** bezbariérový režim: víc času na přestupy, upozornění na vozy bez nízké podlahy */
  accessible: z.boolean().default(false),
  /** úvodní rozložení: klasické karty / mapa přes celou obrazovku (zkušební) */
  layout: z.enum(["classic", "map"]).default("classic"),
  /** učit se skutečná zpoždění spojů a počítat s nimi */
  learnDelays: z.boolean().default(true),
  /** úvodní průvodce už proběhl (u dřív uloženého nastavení se bere jako hotový) */
  onboarded: z.boolean().default(true),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  destinations: [
    { id: "home", label: "Domů", icon: "home", role: "home", placeName: "Královo Pole, nádraží", lat: 49.22986, lon: 16.59559, priority: 0, stops: [], when: [] },
    { id: "work", label: "Práce / Škola", icon: "work", role: "work", placeName: "Technologický park", lat: 49.23156, lon: 16.5769, priority: 1, stops: [], when: [] },
    { id: "station", label: "Hlavní nádraží", icon: "station", role: "other", placeName: "Hlavní nádraží", lat: 49.19179, lon: 16.61286, priority: 2, stops: [], when: [] },
    { id: "shop", label: "Nákup", icon: "shop", role: "other", placeName: "Česká (centrum)", lat: 49.19794, lon: 16.60592, priority: 3, stops: [], when: [] },
  ],
  weights: { ...DEFAULT_WEIGHTS },
  radiusM: 600,
  walkSpeedKmh: WALK_SPEED_KMH,
  detour: URBAN_DETOUR,
  exitBufferMin: 0,
  travelStyle: "balanced",
  locationMode: "gps",
  simulatedPlaceId: "ceska",
  manualStopId: null,
  pass: { ...DEFAULT_PASS },
  dock: [...DEFAULT_DOCK],
  simDock: false,
  liveVehicles: true,
  reachMap: false,
  appearance: { theme: "system", accent: "red", textScale: 1, reduceMotion: false, contrast: "normal" },
  eco: "auto",
  me: { style: "pulse", custom: {} },
  home: { blocks: [...DEFAULT_HOME], density: "comfy", night: "always" },
  smartOrder: true,
  alerts: { leaveLeadMin: 1, alight: true, transfer: true, keepAwake: false },
  weatherAware: true,
  accessible: false,
  layout: "classic",
  learnDelays: true,
  onboarded: false,
};

export const SETTINGS_KEY = "brnogo.settings.v1";

/** Načte a zvaliduje nastavení; poškozená data nahradí výchozími hodnotami. */
export function parseSettings(raw: string | null): Settings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  try {
    const parsed = settingsSchema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
    // pokus o částečnou záchranu – spojíme s výchozími hodnotami
    const merged = settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as object), version: 1 });
    return merged.success ? merged.data : structuredClone(DEFAULT_SETTINGS);
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}
