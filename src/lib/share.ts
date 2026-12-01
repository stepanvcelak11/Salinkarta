import { z } from "zod";
import type { Amenity } from "./types";

/**
 * Kompaktní sdílení vlastních míst v URL (a QR kódu):
 * JSON pole [druh, název, lat, lon, bezbariérové, poplatek, otevírací doba, poznámka] → base64url.
 */
const KIND_CODE = { toilet: "w", fountain: "p", other: "o" } as const;
const CODE_KIND = { w: "toilet", p: "fountain", o: "other" } as const;

type Packed = [string, string, number, number, 0 | 1 | null, string | null, string | null, string | null];

const packedSchema = z.array(
  z.tuple([
    z.enum(["w", "p", "o"]),
    z.string().min(1).max(60),
    z.number().min(48).max(50.5),
    z.number().min(15).max(18.5),
    z.union([z.literal(0), z.literal(1), z.null()]),
    z.string().max(40).nullable(),
    z.string().max(80).nullable(),
    z.string().max(200).nullable(),
  ]),
).max(40);

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): string {
  const b64 = code.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function encodePlaces(places: Amenity[]): string {
  const packed: Packed[] = places.slice(0, 40).map((p) => [
    KIND_CODE[p.kind],
    p.name,
    Math.round(p.lat * 1e5) / 1e5,
    Math.round(p.lon * 1e5) / 1e5,
    p.accessible === null ? null : p.accessible ? 1 : 0,
    p.fee || null,
    p.openingHours || null,
    p.note || null,
  ]);
  return toBase64Url(JSON.stringify(packed));
}

export function decodePlaces(code: string): Amenity[] | null {
  try {
    const parsed = packedSchema.safeParse(JSON.parse(fromBase64Url(code.trim())));
    if (!parsed.success) return null;
    return parsed.data.map((p, i) => ({
      id: `my-${Date.now().toString(36)}-${i}`,
      kind: CODE_KIND[p[0]],
      name: p[1],
      lat: p[2],
      lon: p[3],
      accessible: p[4] === null ? null : p[4] === 1,
      fee: p[5],
      openingHours: p[6],
      note: p[7] ?? undefined,
      custom: true,
    }));
  } catch {
    return null;
  }
}

export function shareUrl(origin: string, places: Amenity[]): string {
  return `${origin}/?mista=${encodePlaces(places)}`;
}

/** Z odkazu nebo samotného kódu vytáhne kód míst. */
export function extractCode(text: string): string | null {
  const t = text.trim();
  try {
    const u = new URL(t);
    return u.searchParams.get("mista");
  } catch {
    return /^[A-Za-z0-9_-]{10,}$/.test(t) ? t : null;
  }
}
