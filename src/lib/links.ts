import type { LatLon } from "./types";

export function mapyCzWalkUrl(to: LatLon, from?: LatLon): string {
  const params = new URLSearchParams({ end: `${to.lon},${to.lat}`, routeType: "foot_fast" });
  if (from) params.set("start", `${from.lon},${from.lat}`);
  return `https://mapy.cz/fnc/v1/route?${params.toString()}`;
}

export function mapyCzCarUrl(to: LatLon): string {
  return `https://mapy.cz/fnc/v1/route?${new URLSearchParams({ end: `${to.lon},${to.lat}`, routeType: "car_fast" })}`;
}

export function googleMapsUrl(to: LatLon, mode: "walking" | "driving"): string {
  const params = new URLSearchParams({ api: "1", destination: `${to.lat},${to.lon}`, travelmode: mode });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export type Platform = "ios" | "android" | "other";

export function detectPlatform(ua: string): Platform {
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua))) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

/** SMS odkaz – iOS používá „&body=“, Android a ostatní „?body=“. */
export function smsUrl(number: string, body: string, platform: Platform): string {
  const sep = platform === "ios" ? "&" : "?";
  return `sms:${number}${sep}body=${encodeURIComponent(body)}`;
}

export const BRNOID_WEB = "https://www.brnoid.cz/cs/";

/**
 * Na iPhonu se z nainstalované PWA odkazy otevírají ve vestavěném prohlížeči, který
 * nesdílí přihlášení se Safari. Schéma „x-safari-https“ (iOS 17+) otevře odkaz přímo v Safari.
 */
export function safariUrl(url: string): string {
  return url.replace(/^https:\/\//, "x-safari-https://");
}

/** Dny do konce platnosti (kladné = platí, 0 = poslední den, záporné = propadlá). */
export function daysLeft(validTo: string, nowMs: number): number {
  const [y, m, d] = validTo.split("-").map(Number);
  const end = Date.UTC(y, m - 1, d);
  const now = new Date(nowMs);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((end - today) / 86400_000);
}

/** Android intent – otevře aplikaci, pokud je nainstalovaná, jinak web brnoid.cz. */
export function brnoIdIntentUrl(androidPackage: string): string {
  return `intent://#Intent;scheme=https;package=${androidPackage};S.browser_fallback_url=${encodeURIComponent(BRNOID_WEB)};end`;
}

export interface SmsTicket {
  code: string;
  label: string;
  validity: string;
  priceCzk: number;
}

/** SMS jízdenky IDS JMK pro Brno (zasílá se na 90206). Ceny dle ceníku IDS JMK – mohou se změnit. */
export const SMS_NUMBER = "90206";
export const SMS_TICKETS: SmsTicket[] = [
  { code: "BRNO20", label: "Krátká", validity: "20 minut", priceCzk: 35 },
  { code: "BRNO60", label: "Přestupní", validity: "60 minut", priceCzk: 45 },
  { code: "BRNO24", label: "Celodenní", validity: "24 hodin", priceCzk: 130 },
];
