/**
 * Přenos nastavení do jiného telefonu: celé nastavení (+ vlastní místa) zabalené do odkazu
 * /?nastaveni=… – jde poslat nebo naskenovat jako QR kód. Komprimované (deflate) a base64url.
 */
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import { decodePlaces, encodePlaces } from "./share";
import { parseSettings, type Settings } from "./settings";
import type { Amenity } from "./types";

const b64url = (u8: Uint8Array) => {
  let bin = "";
  u8.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export function encodeBackup(settings: Settings, places: Amenity[]): string {
  // ruční výběr zastávky a simulace jsou vázané na místo, kde zrovna jsem – nepřenášet
  const s = { ...settings, manualStopId: null };
  const payload = JSON.stringify({ v: 1, s, p: places.length ? encodePlaces(places) : null });
  return b64url(deflateSync(strToU8(payload), { level: 9 }));
}

export function decodeBackup(code: string): { settings: Settings; places: Amenity[] } | null {
  try {
    const j = JSON.parse(strFromU8(inflateSync(fromB64url(code.trim())))) as { v?: number; s?: unknown; p?: string | null };
    if (j.v !== 1 || !j.s) return null;
    const settings = parseSettings(JSON.stringify(j.s));
    return { settings, places: j.p ? (decodePlaces(j.p) ?? []) : [] };
  } catch {
    return null;
  }
}

export const backupUrl = (origin: string, code: string) => `${origin}/?nastaveni=${code}`;

/** Z odkazu nebo samotného kódu vytáhne zálohu nastavení. */
export function extractBackup(text: string): string | null {
  const t = text.trim();
  try {
    return new URL(t).searchParams.get("nastaveni");
  } catch {
    return /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : null;
  }
}
