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
export const DOCK_ITEMS = ["ticket", "rescue", "parking", "traffic", "night", "disruptions", "map", "brno3d"] as const;
export type DockItem = (typeof DOCK_ITEMS)[number];
export const DOCK_MAX = 4;
export const DEFAULT_DOCK: DockItem[] = ["parking", "traffic", "rescue", "ticket"];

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
  /** živé polohy vozů v mapách */
  liveVehicles: z.boolean().default(true),
  /** dojezdová mapa „Kam to stihnu?“ ve velké mapě */
  reachMap: z.boolean().default(false),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  destinations: [
    { id: "home", label: "Domů", icon: "home", role: "home", placeName: "Královo Pole, nádraží", lat: 49.22986, lon: 16.59559, priority: 0, stops: [] },
    { id: "work", label: "Práce / Škola", icon: "work", role: "work", placeName: "Technologický park", lat: 49.23156, lon: 16.5769, priority: 1, stops: [] },
    { id: "station", label: "Hlavní nádraží", icon: "station", role: "other", placeName: "Hlavní nádraží", lat: 49.19179, lon: 16.61286, priority: 2, stops: [] },
    { id: "shop", label: "Nákup", icon: "shop", role: "other", placeName: "Česká (centrum)", lat: 49.19794, lon: 16.60592, priority: 3, stops: [] },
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
  liveVehicles: true,
  reachMap: false,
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
