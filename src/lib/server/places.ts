import "server-only";
import { FALLBACK_FOUNTAINS, FALLBACK_PARKING, FALLBACK_TOILETS, FALLBACK_ZONES } from "../data/fallback-places";
import type { Amenity, AmenitiesResponse, ParkingLot, ParkingResponse, ParkingZone, ZonesResponse } from "../types";
import { fetchFeatures, pickBool, pickNumber, pickString, type GeoFeature } from "./arcgis";
import { cached, env } from "./cache";

const BRNO_ARCGIS = "https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services";
/** Výchozí otevřené vrstvy data.brno.cz (lze přepsat proměnnými prostředí). */
export const DEFAULT_LAYERS = {
  parking: `${BRNO_ARCGIS}/carparks_live1/FeatureServer/0`,
  zones: `${BRNO_ARCGIS}/parkovaci_navstevnicke_zony/FeatureServer/0`,
  fountains: `${BRNO_ARCGIS}/DrinkingFountains/FeatureServer/0`,
};

function toIso(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  const d = Number.isFinite(n) && n > 1e11 ? new Date(n) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function mapParking(features: GeoFeature[]): ParkingLot[] {
  const lots: ParkingLot[] = [];
  features.forEach((f, i) => {
    if (!f.point) return;
    const name = pickString(f.props, ["nazev", "název", "name", "parkoviste", "objekt", "title"]);
    if (!name) return;
    const capacity = pickNumber(f.props, ["kapacita", "capacity", "celkem", "total", "pocet_mist"]);
    let free = pickNumber(f.props, ["volno", "volna_mista", "volnych", "volna", "free", "available", "freespaces"]);
    const occupied = pickNumber(f.props, ["obsazeno", "obsazenost", "occupied"]);
    if (free === null && occupied !== null && capacity !== null) free = Math.max(0, capacity - occupied);
    lots.push({
      id: pickString(f.props, ["id", "objectid", "fid"]) ?? `lot-${i}`,
      name,
      kind: /p\s*\+\s*r|záchyt|zachyt/i.test(name) ? "pr" : "garage",
      lat: f.point.lat,
      lon: f.point.lon,
      capacity: capacity !== null ? Math.round(capacity) : null,
      free: free !== null ? Math.round(free) : null,
      updatedAt: toIso(pickString(f.props, ["startdate", "aktualizace", "last_update", "lastupdate", "updated", "cas", "timestamp", "datum"])),
    });
  });
  return lots;
}

export async function getParking(): Promise<ParkingResponse> {
  const url = env("BRNO_PARKING_URL", DEFAULT_LAYERS.parking);
  if (!url) return { source: "fallback", lots: FALLBACK_PARKING };
  try {
    const lots = await cached("parking", 60_000, async () => mapParking(await fetchFeatures(url)));
    if (lots.length === 0) throw new Error("prázdná vrstva");
    return { source: "data.brno", lots };
  } catch {
    return { source: "fallback", lots: FALLBACK_PARKING };
  }
}

function dateOnly(v: string | null): string | null {
  if (!v) return null;
  const n = Number(v);
  const d = Number.isFinite(n) && n > 1e11 ? new Date(n) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export function mapZones(features: GeoFeature[], now = new Date()): ParkingZone[] {
  const today = now.toISOString().slice(0, 10);
  const zones: ParkingZone[] = [];
  features.forEach((f, i) => {
    if (f.rings.length === 0) return;
    // vrstva obsahuje i historické a budoucí verze zón – bereme jen dnes platné
    const from = dateOnly(pickString(f.props, ["platnostod", "platnost_od", "valid_from"]));
    const to = dateOnly(pickString(f.props, ["platnostdo", "platnost_do", "valid_to"]));
    if ((from && from > today) || (to && to < today)) return;
    const raw = pickString(f.props, ["typzony_t", "zona", "zóna", "kod", "code", "oznaceni", "nazev", "name", "typ"]) ?? "";
    const code = (/\b([ABC])\b/i.exec(raw)?.[1] ?? raw.slice(0, 3)).toUpperCase() || "?";
    const template = FALLBACK_ZONES.find((z) => z.code === code) ?? FALLBACK_ZONES[FALLBACK_ZONES.length - 1];
    zones.push({
      id: `zone-${i}`,
      code,
      name: FALLBACK_ZONES.some((z) => z.code === code) ? template.name : raw ? `Zóna ${raw.replace(/^z[óo]na\s*/i, "")}` : template.name,
      rings: f.rings,
      rules: template.rules,
      note: template.note,
    });
  });
  return zones;
}

export async function getZones(): Promise<ZonesResponse> {
  const url = env("BRNO_ZONES_URL", DEFAULT_LAYERS.zones);
  if (!url) return { source: "fallback", zones: FALLBACK_ZONES };
  try {
    const zones = await cached("zones", 24 * 3600_000, async () => mapZones(await fetchFeatures(url, 15000)), 7 * 24 * 3600_000);
    if (zones.length === 0) throw new Error("prázdná vrstva");
    return { source: "data.brno", zones };
  } catch {
    return { source: "fallback", zones: FALLBACK_ZONES };
  }
}

export function mapAmenities(features: GeoFeature[], kind: Amenity["kind"]): Amenity[] {
  const out: Amenity[] = [];
  features.forEach((f, i) => {
    if (!f.point) return;
    const title = pickString(f.props, ["title", "nazev", "název", "name", "lokalita", "umisteni", "adresa"]);
    const name = title ? (kind === "fountain" && !/pítk/i.test(title) ? `Pítko – ${title}` : title) : kind === "toilet" ? "Veřejné WC" : "Pítko";
    const feeRaw = pickString(f.props, ["poplatek", "cena", "fee", "zpoplatneno", "placene"]);
    const feeBool = pickBool(f.props, ["zpoplatneno", "placene", "fee"]);
    out.push({
      id: `${kind}-${pickString(f.props, ["objectid", "id", "fid"]) ?? i}`,
      kind,
      name,
      lat: f.point.lat,
      lon: f.point.lon,
      accessible: pickBool(f.props, ["bezbarierove", "bezbariérové", "bezbarierovost", "wheelchair", "imobilni", "pristupnost"]),
      fee: feeRaw && !/^(ano|ne|true|false|0|1)$/i.test(feeRaw) ? feeRaw : feeBool === null ? (kind === "fountain" ? "zdarma" : null) : feeBool ? "placené" : "zdarma",
      openingHours: pickString(f.props, ["oteviraci_doba", "otevírací_doba", "provozni_doba", "opening_hours", "provoz", "doba"]) ?? (kind === "fountain" ? "sezónně (obvykle duben–říjen)" : null),
      note: pickString(f.props, ["description", "popis"]) ?? undefined,
    });
  });
  return out;
}

async function loadLayer(envName: string, kind: Amenity["kind"], fallback: Amenity[], defaultUrl = ""): Promise<{ items: Amenity[]; live: boolean }> {
  const url = env(envName, defaultUrl);
  if (!url) return { items: fallback, live: false };
  try {
    const items = await cached(`amenities:${kind}`, 24 * 3600_000, async () => mapAmenities(await fetchFeatures(url, 12000), kind), 7 * 24 * 3600_000);
    if (items.length === 0) throw new Error("prázdná vrstva");
    return { items, live: true };
  } catch {
    return { items: fallback, live: false };
  }
}

export async function getAmenities(): Promise<AmenitiesResponse> {
  const [toilets, fountains] = await Promise.all([
    loadLayer("BRNO_TOILETS_URL", "toilet", FALLBACK_TOILETS),
    loadLayer("BRNO_FOUNTAINS_URL", "fountain", FALLBACK_FOUNTAINS, DEFAULT_LAYERS.fountains),
  ]);
  const source = toilets.live && fountains.live ? "data.brno" : toilets.live || fountains.live ? "mixed" : "fallback";
  return { source, items: [...toilets.items, ...fountains.items] };
}
