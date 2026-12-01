import "server-only";

interface Entry<T> {
  value: T;
  expires: number;
  staleUntil: number;
}

const store = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

/**
 * Paměťová cache s TTL a „stale-if-error“: když zdroj selže, vrátí poslední známou hodnotu
 * (až po dobu staleMs). Souběžné požadavky na stejný klíč sdílí jeden fetch.
 */
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>, staleMs = 6 * 3600_000): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && hit.expires > now) return hit.value;
  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const p = (async () => {
    try {
      const value = await fn();
      store.set(key, { value, expires: Date.now() + ttlMs, staleUntil: Date.now() + ttlMs + staleMs });
      return value;
    } catch (err) {
      if (hit && hit.staleUntil > Date.now()) return hit.value;
      throw err;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

const UA = "BrnoGo/1.0 (+https://github.com/; PWA asistent MHD Brno)";

export async function fetchWithTimeout(url: string, timeoutMs = 8000, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: ctrl.signal,
      headers: { "User-Agent": UA, Accept: "application/json, application/xml, text/html;q=0.9, */*;q=0.5", ...(init?.headers ?? {}) },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} pro ${url}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson<T = unknown>(url: string, timeoutMs = 8000): Promise<T> {
  const res = await fetchWithTimeout(url, timeoutMs);
  return (await res.json()) as T;
}

export async function fetchText(url: string, timeoutMs = 8000): Promise<string> {
  const res = await fetchWithTimeout(url, timeoutMs);
  return res.text();
}

/** Standardní hlavičky pro CDN (Vercel) – s-maxage + stale-while-revalidate. */
export function cacheHeaders(sMaxAge: number, swr = sMaxAge * 10): HeadersInit {
  return { "Cache-Control": `public, max-age=0, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}` };
}

export function env(name: string, fallback = ""): string {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : fallback;
}
