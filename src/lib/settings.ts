import { z } from "zod";
import { DEFAULT_WEIGHTS } from "./scoring";
import { URBAN_DETOUR, WALK_SPEED_KMH } from "./geo";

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
});

export type Destination = z.infer<typeof destinationSchema>;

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
  locationMode: z.enum(["gps", "simulated"]),
  simulatedPlaceId: z.string(),
  manualStopId: z.string().nullable(),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  destinations: [
    { id: "home", label: "Domů", icon: "home", role: "home", placeName: "Královo Pole, nádraží", lat: 49.23395, lon: 16.59312, priority: 0 },
    { id: "work", label: "Práce / Škola", icon: "work", role: "work", placeName: "Technologický park", lat: 49.23016, lon: 16.57622, priority: 1 },
    { id: "station", label: "Hlavní nádraží", icon: "station", role: "other", placeName: "Hlavní nádraží", lat: 49.19072, lon: 16.61255, priority: 2 },
    { id: "shop", label: "Nákup", icon: "shop", role: "other", placeName: "Česká (centrum)", lat: 49.19857, lon: 16.60535, priority: 3 },
  ],
  weights: { ...DEFAULT_WEIGHTS },
  radiusM: 600,
  walkSpeedKmh: WALK_SPEED_KMH,
  detour: URBAN_DETOUR,
  locationMode: "gps",
  simulatedPlaceId: "ceska",
  manualStopId: null,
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
