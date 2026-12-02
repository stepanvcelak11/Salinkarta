/* BrnoGo service worker – offline cache statických souborů a posledních dat */
const VERSION = "brnogo-v10";
/**
 * Offline data (jízdní řád, zastávky, tvary tras) a podklad mapy: vlastní mezipaměti mimo verzi
 * aplikace – při aktualizaci se nemažou a nic je nevytlačí (dřív je vytlačila hledání spojů).
 */
const OFFLINE_CACHE = "brnogo-offline-v1";
const STATIC_CACHE = `${VERSION}-static`;
const DATA_CACHE = `${VERSION}-data`;
const PRECACHE = ["/", "/manifest.json", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon.svg", "/icons/favicon-32.png"];
// jízdní řád, zastávky a tvary tras pro offline režim: z mezipaměti hned, na pozadí obnovit
// spoje, odjezdy, noční rozjezd a dojezdová mapa se bez signálu počítají v telefonu – neukládat
const COMPUTED_API = /^\/api\/(connections|departures|night|reach)/;
const SWR_API = ["/api/stops", "/api/platforms", "/api/zones", "/api/amenities", "/api/offline/network", "/api/offline/shapes", "/api/shelters"];
const MAX_DATA_ENTRIES = 80;
const TILE_CACHE = "brnogo-tiles-v1";
const MAX_TILES = 1500;

/** Dlaždice mapy: z mezipaměti hned, jinak ze sítě a uložit (mapa pak jde i bez signálu). */
async function tileFirst(request) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.status === 200) cache.put(request, response.clone()).then(() => trim(TILE_CACHE, MAX_TILES));
  return response;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then(async (keys) => {
        // převzít offline data ze starých verzí (ať je uživatel neztratí), pak staré smazat
        const off = await caches.open(OFFLINE_CACHE);
        const tiles = await caches.open(TILE_CACHE);
        for (const k of keys) {
          if (k.startsWith(VERSION) || k === OFFLINE_CACHE || k === TILE_CACHE) continue;
          const old = await caches.open(k);
          for (const req of await old.keys()) {
            const path = new URL(req.url).pathname;
            const target = SWR_API.includes(path) ? off : path.startsWith("/api/tiles/") ? tiles : null;
            if (target && !(await target.match(req))) {
              const res = await old.match(req);
              if (res) await target.put(req, res);
            }
          }
          await caches.delete(k);
        }
      })
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

function markOffline(response) {
  const headers = new Headers(response.headers);
  headers.set("X-BrnoGo-Offline", "1");
  return response.blob().then((body) => new Response(body, { status: response.status, statusText: response.statusText, headers }));
}

async function networkFirst(request, cacheName, timeoutMs) {
  const cache = await caches.open(cacheName);
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), timeoutMs)),
    ]);
    if (response.ok) {
      cache.put(request, response.clone()).then(() => trim(cacheName, MAX_DATA_ENTRIES));
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return markOffline(cached);
    throw err;
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  const response = await network;
  if (response) return response;
  return new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "Content-Type": "application/json" } });
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // síť linek se při nové verzi mění – z mezipaměti hned, na pozadí aktualizovat
  if (url.pathname === "/map/linky.json" || url.pathname === "/map/pohyb.json") {
    event.respondWith(staleWhileRevalidate(request, OFFLINE_CACHE));
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/map/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.pathname.startsWith("/api/tiles/")) {
    event.respondWith(tileFirst(request));
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    if (SWR_API.includes(url.pathname)) {
      event.respondWith(staleWhileRevalidate(request, OFFLINE_CACHE));
    } else if (COMPUTED_API.test(url.pathname)) {
      // jen síť (s časovým limitem); bez signálu odpoví telefon z uloženého jízdního řádu
      event.respondWith(
        Promise.race([fetch(request), new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 4500))]).catch(
          () => new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "Content-Type": "application/json" } }),
        ),
      );
    } else {
      event.respondWith(
        networkFirst(request, DATA_CACHE, 7000).catch(
          () => new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "Content-Type": "application/json" } }),
        ),
      );
    }
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(
      networkFirst(request, STATIC_CACHE, 5000).catch(async () => (await caches.match("/")) || Response.error()),
    );
  }
});

/* klepnutí na upozornění z cesty („Vyraz teď“, budík na výstup) – otevře / přepne do aplikace */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) return c.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
