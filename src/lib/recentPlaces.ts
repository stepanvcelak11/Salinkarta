/** Naposledy hledané cíle (jen v telefonu) – rychlá volba v hledání spojení. */
export interface RecentPlace {
  name: string;
  lat: number;
  lon: number;
  stopId?: string;
}

const KEY = "brnogo.recentTo.v1";
const MAX = 6;

export function loadRecent(): RecentPlace[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((p) => p && typeof p.name === "string" && Number.isFinite(p.lat) && Number.isFinite(p.lon)).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/** Přidá cíl na začátek (bez duplicit podle názvu); body „Moje poloha“ se neukládají. */
export function pushRecent(p: RecentPlace): RecentPlace[] {
  if (p.name === "Moje poloha") return loadRecent();
  const next = [{ name: p.name, lat: p.lat, lon: p.lon, ...(p.stopId ? { stopId: p.stopId } : {}) }, ...loadRecent().filter((x) => x.name !== p.name)].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  return next;
}
