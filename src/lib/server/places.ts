import "server-only";
import { FALLBACK_FOUNTAINS, FALLBACK_PARKING, FALLBACK_TOILETS, FALLBACK_ZONES } from "../data/fallback-places";
import type { Amenity, AmenitiesResponse, ParkingLot, ParkingResponse, ParkingZone, ZonesResponse } from "../types";
import { fetchFeatures, pickBool, pickNumber, pickString, type GeoFeature } from "./arcgis";
import { cached, env } from "./cache";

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
      updatedAt: toIso(pickString(f.props, ["aktualizace", "last_update", "lastupdate", "updated", "cas", "timestamp", "datum"])),
    });
  });
  return lots;
}

export async function getParking(): Promise<ParkingResponse> {
  const url = env("BRNO_PARKING_URL");
  if (!url) return { source: "fallback", lots: FALLBACK_PARKING };
  try {
    const lots = await cached("parking", 60_000, async () => mapParking(await fetchFeatures(url)));
    if (lots.length === 0) throw new Error("prázdná vrstva");
    return { source: "data.brno", lots };
  } catch {
    return { source: "fallback", lots: FALLBACK_PARKING };
  }
}

export function mapZones(features: GeoFeature[]): ParkingZone[] {
  const zones: ParkingZone[] = [];
  features.forEach((f, i) => {
    if (f.rings.length === 0) return;
    const raw = pickString(f.props, ["zona", "zóna", "kod", "code", "oznaceni", "nazev", "name", "typ"]) ?? "";
    const code = (/\b([ABC])\b/i.exec(raw)?.[1] ?? raw.slice(0, 3)).toUpperCase() || "?";
    const template = FALLBACK_ZONES.find((z) => z.code === code) ?? FALLBACK_ZONES[FALLBACK_ZONES.length - 1];
    zones.push({
      id: `zone-${i}`,
      code,
      name: raw ? (raw.toLowerCase().includes("zóna") || raw.toLowerCase().includes("zona") ? raw : `Zóna ${raw}`) : template.name,
      rings: f.rings,
      rules: template.rules,
      note: template.note,
    });
  });
  return zones;
}

export async function getZones(): Promise<ZonesResponse> {
  const url = env("BRNO_ZONES_URL");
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
    const name = pickString(f.props, ["nazev", "název", "name", "popis", "lokalita", "umisteni", "adresa"]) ?? (kind === "toilet" ? "Veřejné WC" : "Pítko");
    const feeRaw = pickString(f.props, ["poplatek", "cena", "fee", "zpoplatneno", "placene"]);
    const feeBool = pickBool(f.props, ["zpoplatneno", "placene", "fee"]);
    out.push({
      id: `${kind}-${pickString(f.props, ["objectid", "id", "fid"]) ?? i}`,
      kind,
      name,
      lat: f.point.lat,
      lon: f.point.lon,
      accessible: pickBool(f.props, ["bezbarierove", "bezbariérové", "bezbarierovost", "wheelchair", "imobilni", "pristupnost"]),
      fee: feeRaw && !/^(ano|ne|true|false|0|1)$/i.test(feeRaw) ? feeRaw : feeBool === null ? null : feeBool ? "placené" : "zdarma",
      openingHours: pickString(f.props, ["oteviraci_doba", "otevírací_doba", "provozni_doba", "opening_hours", "provoz", "doba"]),
    });
  });
  return out;
}

async function loadLayer(envName: string, kind: Amenity["kind"], fallback: Amenity[]): Promise<{ items: Amenity[]; live: boolean }> {
  const url = env(envName);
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
    loadLayer("BRNO_FOUNTAINS_URL", "fountain", FALLBACK_FOUNTAINS),
  ]);
  const source = toilets.live && fountains.live ? "data.brno" : toilets.live || fountains.live ? "mixed" : "fallback";
  return { source, items: [...toilets.items, ...fountains.items] };
}
