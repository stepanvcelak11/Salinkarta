"use client";

import { isEco } from "@/lib/power";
import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, LayerSpecification, Map as MlMap } from "maplibre-gl";
import { roofLayer, scene3d, wallsPaint } from "@/lib/map/buildings3d";
import { Box, RotateCw, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { buildStyle, FONT_B, PALETTES, type MapVariant } from "@/lib/map/style";
import { addLinesLayer, addStopsLayer, addUserDot, GLYPHS_BASE, hasWebGL, loadMapLib, mapVariant, tilesUrl, webgl } from "@/lib/map/runtime";
import { attachLiveVehicles, type LiveHandle, type LiveLayerOptions, type RideView } from "@/lib/map/liveLayer";
import { RideViewSwitch } from "./RideViewSwitch";
import type { LatLon, Stop } from "@/lib/types";
import { LiveSourceBadge } from "./LiveSourceBadge";
import { VehicleCard } from "./VehicleCard";

export type MapLib = typeof import("maplibre-gl");

export interface ReadyCtx {
  map: MlMap;
  lib: MapLib;
  variant: MapVariant;
  /** přepne 2D/3D (volitelně rovnou na daný pohled) */
  set3d: (on: boolean, view?: { center: LatLon; bearing?: number; zoom?: number; pitch?: number }) => void;
  /** kamera jede s vozem ve 3D („Jedu s vozem“); null = přestat */
  follow: (id: number | null, onEnd?: () => void) => void;
  /** pohled při jízdě s vozem (řidič / zvenku / uvnitř) */
  rideView: (v: RideView) => void;
  /** přiblížení pohledu zvenku při jízdě */
  rideZoom: (d: number) => void;
  /** rozhlížení natáčením telefonu */
  rideGyro: (on: boolean) => void;
}

/** Bod na mapě (WC, pítko, parkoviště, vlastní místo…). */
export interface MapPoint extends LatLon {
  id: string;
  /** krátký text do kolečka (např. „WC“, „P“) */
  short: string;
  /** popisek pod bodem */
  label: string;
  color: string;
}

interface Props {
  className?: string;
  /** výchozí pohled (když není `bounds`) */
  center: LatLon;
  zoom: number;
  /** body, na které se mapa po načtení přiblíží */
  bounds?: LatLon[];
  maxBoundsZoom?: number;
  padding?: number;
  /** zastávky MHD jako vrstva */
  stops?: Stop[];
  user?: LatLon | null;
  /** vlastní body (mění se za běhu) */
  points?: MapPoint[];
  /** zvýrazněný bod – mapa na něj přeletí */
  focusId?: string | null;
  onPointClick?: (id: string) => void;
  /** tlačítko 2D/3D (výchozí zapnuto) */
  toggle3d?: boolean;
  /** síť linek MHD: 1 = plně, menší = ztlumeně (např. pod vyznačeným spojem), 0 = vůbec */
  linesOpacity?: number;
  label: string;
  role?: "region" | "application";
  onReady?: (ctx: ReadyCtx) => void | (() => void);
  /** živé polohy vozů MHD (true = všechny městské linky) */
  liveVehicles?: LiveLayerOptions | boolean;
  children?: React.ReactNode;
}

const pointsGeo = (points: MapPoint[], focusId: string | null | undefined): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: points.map((p) => ({ type: "Feature", properties: { id: p.id, short: p.short, label: p.label, color: p.color, focus: p.id === focusId ? 1 : 0 }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } })),
});

/** Budovy do výšky pro režim 3D (stejně jako 3D pohled AR Geodetu). */
function add3dBuildings(map: MlMap, variant: MapVariant) {
  if (map.getLayer("budovy-3d")) return;
  map.addLayer(
    {
      id: "budovy-3d",
      type: "fill-extrusion",
      source: "pm",
      "source-layer": "buildings",
      minzoom: 13,
      layout: { visibility: "none" },
      paint: wallsPaint(variant) as LayerSpecification["paint"],
    } as LayerSpecification,
    map.getLayer("cisla-popisna") ? "cisla-popisna" : undefined,
  );
  map.addLayer(roofLayer(variant, false), map.getLayer("cisla-popisna") ? "cisla-popisna" : undefined);
}

/**
 * Vektorová mapa (MapLibre, dlaždice z /api/tiles) ve stylu AR Geodetu, doladěná pro MHD.
 * Den/noc podle motivu systému, přepínač 2D/3D, vlastní body (WC, pítka, parkoviště…).
 */
export function VectorMap({ className = "h-64", center, zoom, bounds, maxBoundsZoom = 17, padding = 32, stops, user, points, focusId, onPointClick, toggle3d = true, linesOpacity = 1, label, role = "region", onReady, liveVehicles = false, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tilesProblem, setTilesProblem] = useState(false);
  const [noTilesOffline, setNoTilesOffline] = useState(false);
  /** diagnostika pro případ, že se mapa nevykreslí (text, který jde poslat jako screenshot) */
  const [diag, setDiag] = useState<string | null>(null);
  const [is3d, setIs3d] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [cardId, setCardId] = useState<number | null>(null);
  const [view, setView] = useState<RideView>("third");
  /** jízda spuštěná z karty vozu přímo v téhle mapě (má vlastní lištu) */
  const [riding, setRiding] = useState<number | null>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const liveHandleRef = useRef<LiveHandle | null>(null);
  const variantRef = useRef<MapVariant>("den");
  const liveRef = useRef(liveVehicles);
  liveRef.current = liveVehicles;
  const onPointClickRef = useRef(onPointClick);
  onPointClickRef.current = onPointClick;
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const focusRef = useRef(focusId);
  focusRef.current = focusId;

  useEffect(() => {
    if (!hasWebGL()) {
      setFailed("Tenhle prohlížeč neumí WebGL, mapu nejde vykreslit.");
      return;
    }
    let disposed = false;
    let map: MlMap | null = null;
    let cleanupReady: void | (() => void);
    let cleanupLive: LiveHandle | null = null;
    let tileErrors = 0;
    let lastError = "";
    let tilesOk = 0;
    let styleOk = false;
    let contextLost = false;
    let watchdog = 0;
    setLoading(true);
    setTilesProblem(false);
    setDiag(null);
    setReady(false);
    loadMapLib()
      .then((lib) => {
        if (disposed || !ref.current) return;
        const variant = mapVariant();
        map = new lib.Map({
          container: ref.current,
          style: buildStyle(variant, tilesUrl(), new URL(GLYPHS_BASE, window.location.origin).href),
          center: [center.lon, center.lat],
          zoom,
          maxZoom: 19.5,
          minZoom: 9,
          maxPitch: 70,
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          // bez prolínání popisků: jinak každá aktualizace vozů (několikrát za s) spustí
          // ~150 ms animace a mapa se překresluje prakticky pořád
          fadeDuration: 0,
          // telefony s 3× displejem: kreslit ve 2× (úspora ~55 % pixelů, ostrost téměř stejná)
          pixelRatio: Math.min(window.devicePixelRatio || 1, isEco() ? 1.5 : 2),
        });
        mapRef.current = map;
        // ladění: ?mapdebug v adrese zpřístupní mapu v konzoli (window.__map)
        if (window.location.search.includes("mapdebug")) (window as unknown as { __map?: MlMap }).__map = map;
        // pro automatické testy (Playwright) – poslední otevřená mapa
        (window as unknown as { __brnogoMap?: MlMap }).__brnogoMap = map;
        map.touchZoomRotate.disableRotation();
        map.addControl(new lib.NavigationControl({ showCompass: false }), "bottom-right");
        map.getCanvas().addEventListener("webglcontextlost", () => {
          // starou mapu jsme zrušili sami (přestavba po změně motivu) – to není chyba
          if (disposed) return;
          contextLost = true;
          lastError = "WebGL kontext ztracen";
          setTilesProblem(true);
        });
        map.once("style.load", () => {
          styleOk = true;
          if (disposed || !map) return;
          add3dBuildings(map, variant);
          if (linesOpacity > 0) addLinesLayer(map, variant, { opacity: linesOpacity });
          if (stops?.length) addStopsLayer(map, stops, variant);
          // vlastní body: barevné kolečko se zkratkou + název
          map.addSource("body", { type: "geojson", data: pointsGeo(pointsRef.current ?? [], focusRef.current) });
          map.addLayer({ id: "body", type: "circle", source: "body", paint: { "circle-radius": ["case", ["==", ["get", "focus"], 1], 15, 11], "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": ["case", ["==", ["get", "focus"], 1], 3.5, 2] } });
          map.addLayer({
            id: "body-zkratka",
            type: "symbol",
            source: "body",
            layout: { "text-field": ["get", "short"], "text-font": FONT_B, "text-size": ["case", ["==", ["get", "focus"], 1], 11, 9], "text-allow-overlap": true, "text-ignore-placement": true },
            paint: { "text-color": "#fff" },
          });
          map.addLayer({
            id: "body-nazev",
            type: "symbol",
            source: "body",
            minzoom: 14.5,
            layout: { "text-field": ["get", "label"], "text-font": FONT_B, "text-size": 11.5, "text-anchor": "top", "text-offset": [0, 1.3], "text-max-width": 10, "text-optional": true },
            paint: { "text-color": ["get", "color"], "text-halo-color": PALETTES[variant].textHalo, "text-halo-width": 1.6 },
          });
          map.on("click", "body", (e) => {
            const id = e.features?.[0]?.properties?.id;
            if (id) onPointClickRef.current?.(String(id));
          });
          map.on("mouseenter", "body", () => map && (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", "body", () => map && (map.getCanvas().style.cursor = ""));
          if (user) addUserDot(map, user);
          if (bounds && bounds.length > 1) {
            const b = new lib.LngLatBounds();
            bounds.forEach((p) => b.extend([p.lon, p.lat]));
            map.fitBounds(b, { padding, maxZoom: maxBoundsZoom, duration: 0 });
          }
          const live = liveRef.current;
          variantRef.current = variant;
          if (live) {
            liveHandleRef.current = cleanupLive = attachLiveVehicles(map, live === true ? {} : live);
            // klepnutí na vůz → karta vozu (typ, nízká podlaha, zpoždění)
            map.on("click", "vozy", (e) => {
              const id = Number(e.features?.[0]?.properties?.id);
              if (id) setCardId(id);
            });
            map.on("mouseenter", "vozy", () => map && (map.getCanvas().style.cursor = "pointer"));
            map.on("mouseleave", "vozy", () => map && (map.getCanvas().style.cursor = ""));
          }
          cleanupReady = onReadyRef.current?.({ map, lib, variant, set3d: (on, view) => set3dRef.current(on, view), follow: (id, onEnd) => followRef.current(id, onEnd), rideView: (v) => rideViewRef.current(v), rideZoom: (d) => liveHandleRef.current?.rideZoom(d), rideGyro: (on) => liveHandleRef.current?.setGyro(on) });
          setLoading(false);
          setReady(true);
        });
        map.on("error", (e) => {
          const msg = String(e?.error?.message ?? e?.error ?? "neznámá chyba");
          console.warn("[mapa]", msg);
          tileErrors++;
          lastError = msg.slice(0, 160);
        });
        map.on("data", (e) => {
          if ((e as { sourceId?: string; tile?: unknown }).sourceId === "pm" && (e as { tile?: unknown }).tile) tilesOk++;
        });
        // hlídač: když se do 10 s nevykreslí ani jedna dlaždice, ukaž co se děje (místo šedé plochy)
        watchdog = window.setTimeout(() => {
          if (disposed || !map) return;
          const el = map.getContainer();
          // bez signálu a bez uloženého podkladu: mapa ukáže aspoň linky a vozy, jen s malou poznámkou
          if (tilesOk === 0 && !contextLost && navigator.onLine === false) {
            setNoTilesOffline(true);
            return;
          }
          if (tilesOk === 0 || contextLost) {
            setTilesProblem(true);
            setDiag(
              [
                `styl: ${styleOk ? "ano" : "ne"}`,
                `dlaždice: ${tilesOk}`,
                `chyby: ${tileErrors}`,
                webgl().version,
                `plocha ${el.clientWidth}×${el.clientHeight}`,
                lastError && `poslední: ${lastError}`,
                navigator.userAgent.match(/OS [\d_]+|Android [\d.]+|Chrome\/\d+|Version\/[\d.]+/g)?.join(" "),
              ]
                .filter(Boolean)
                .join(" · "),
            );
          }
        }, 10_000);
      })
      .catch(() => !disposed && setFailed("Mapu se nepodařilo spustit."));
    return () => {
      disposed = true;
      window.clearTimeout(watchdog);
      if (typeof cleanupReady === "function") cleanupReady();
      cleanupLive?.();
      liveHandleRef.current = null;
      map?.remove();
      mapRef.current = null;
    };
    // mapa se staví jednou (a znovu po „Zkusit znovu“); změny bodů řeší efekt níže
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // změna motivu (světlý/tmavý v Nastavení nebo v telefonu) → mapu postavit znovu v novém stylu
  useEffect(() => {
    const check = () => {
      if (mapRef.current && mapVariant() !== variantRef.current) setAttempt((a) => a + 1);
    };
    const mo = new MutationObserver(check);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", check);
    return () => {
      mo.disconnect();
      mq.removeEventListener("change", check);
    };
  }, []);

  // změna bodů / zvýrazněného bodu za běhu
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("body") as GeoJSONSource | undefined)?.setData(pointsGeo(points ?? [], focusId));
    const f = focusId ? points?.find((p) => p.id === focusId) : null;
    if (f) map.flyTo({ center: [f.lon, f.lat], zoom: Math.max(map.getZoom(), 16.5), duration: 900 });
  }, [ready, points, focusId]);

  // poloha uživatele: GPS obvykle odpoví až po načtení mapy a pak se mění za chůze
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    addUserDot(map, user ?? null);
  }, [ready, user?.lat, user?.lon]);

  const set3d = (on: boolean, view?: { center: LatLon; bearing?: number; zoom?: number; pitch?: number } | "keep") => {
    const map = mapRef.current;
    if (!map) return;
    if (!on) liveHandleRef.current?.follow(null);
    setIs3d(on);
    map.setLayoutProperty("budovy-3d", "visibility", on ? "visible" : "none");
    if (map.getLayer("budovy-strechy")) map.setLayoutProperty("budovy-strechy", "visibility", on ? "visible" : "none");
    // 3D má barvy podle skutečné denní doby; 2D zůstává v barvách motivu
    scene3d(map, on, variantRef.current);
    // ve 3D bez čísel popisných – jen by zahlcovala pohled
    if (map.getLayer("cisla-popisna")) map.setLayoutProperty("cisla-popisna", "visibility", on ? "none" : "visible");
    // 3D modely vozů a cestující na zastávkách
    liveHandleRef.current?.set3d(on, variantRef.current);
    if (on) {
      map.dragRotate.enable();
      map.touchZoomRotate.enableRotation();
      map.touchPitch.enable();
      if (view === "keep") {
        /* kameru řídí sledování vozu */
      } else if (view) map.flyTo({ center: [view.center.lon, view.center.lat], pitch: view.pitch ?? 62, bearing: view.bearing ?? map.getBearing(), zoom: view.zoom ?? 17.6, duration: 1400 });
      else map.easeTo({ pitch: 58, bearing: map.getBearing() || -18, zoom: Math.max(map.getZoom(), 16), duration: 700 });
    } else {
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();
      map.touchPitch.disable();
      map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
    }
  };

  const set3dRef = useRef(set3d);
  set3dRef.current = set3d;

  const follow = (id: number | null, onEnd?: () => void) => {
    const h = liveHandleRef.current;
    if (!h) return;
    if (id !== null && !is3d) set3d(true, "keep");
    h.follow(id, onEnd);
    if (id !== null) h.setRideView(view);
  };
  const followRef = useRef(follow);
  followRef.current = follow;
  const rideView = (v: RideView) => {
    setView(v);
    liveHandleRef.current?.setRideView(v);
  };
  const rideViewRef = useRef(rideView);
  rideViewRef.current = rideView;

  if (failed) return <p className="rounded-xl bg-card-2 p-3 text-sm text-muted">{failed}</p>;

  return (
    <div className={`vector-map relative w-full overflow-hidden bg-card-2 ${className}`}>
      {/* poloha přímo ve style – CSS MapLibre (načtené později) by třídu .absolute přebilo na relative a mapa by měla výšku 0 */}
      <div ref={ref} style={{ position: "absolute", inset: 0 }} role={role} aria-label={label} />
      {loading && <div className="pointer-events-none absolute inset-0 animate-pulse bg-card-2" aria-hidden />}
      {tilesProblem && (
        <div className="absolute inset-x-3 top-1/2 z-20 -translate-y-1/2 rounded-2xl bg-card p-3 text-center text-sm shadow-card">
          <p className="font-semibold">Mapa se nevykreslila.</p>
          <p className="mt-0.5 text-xs text-muted">Zkontroluj připojení, případně pošli screenshot téhle zprávy.</p>
          {diag && <p className="mt-1.5 break-words rounded-lg bg-card-2 p-1.5 text-left font-mono text-[10px] leading-snug text-muted">{diag}</p>}
          <button type="button" className="btn-soft mx-auto mt-2 min-h-9 px-4 text-sm" onClick={() => setAttempt((a) => a + 1)}>
            <RotateCw className="h-4 w-4" /> Zkusit znovu
          </button>
        </div>
      )}
      {noTilesOffline && (
        <span className="absolute inset-x-2 top-2 z-10 rounded-xl bg-card/95 px-2.5 py-1.5 text-center text-[11px] font-semibold text-muted shadow-card">
          Bez signálu – podklad mapy tady v telefonu není, linky a vozy ano.
        </span>
      )}
      {toggle3d && !loading && (
        <button
          type="button"
          onClick={() => set3d(!is3d)}
          className="absolute bottom-2 left-2 z-10 flex h-9 items-center gap-1 rounded-full bg-card/95 px-3 text-xs font-extrabold shadow-card active:scale-95"
          aria-pressed={is3d}
          aria-label={is3d ? "3D – přepnout mapu do 2D" : "2D – přepnout mapu do 3D"}
        >
          <Box className={`h-4 w-4 ${is3d ? "text-accent" : "text-muted"}`} /> {is3d ? "3D" : "2D"}
        </button>
      )}
      {liveVehicles && !loading && <LiveSourceBadge className="absolute bottom-2 right-12 z-10" />}
      {cardId !== null && (
        <VehicleCard
          id={cardId}
          className="absolute inset-x-2 top-[max(0.5rem,env(safe-area-inset-top))] z-20 mx-auto max-w-sm"
          onClose={() => setCardId(null)}
          onFollow={() => {
            const id = cardId;
            setRiding(id);
            followRef.current(id, () => setRiding((r) => (r === id ? null : r)));
            setCardId(null);
          }}
        />
      )}
      {riding !== null && (
        // nahoře pod řádkem ovládání – dole by lištu zakryl panel s odjezdy
        <div className="absolute inset-x-2 top-[calc(max(0.5rem,env(safe-area-inset-top))+2.75rem)] z-20 mx-auto flex max-w-md flex-col gap-1.5 rounded-2xl bg-card/95 p-2 pl-3 text-xs font-bold shadow-card">
          <div className="flex items-center gap-2">
            <Video className="h-4 w-4 shrink-0 text-accent" />
            <span className="min-w-0 flex-1">
              <span className="block truncate">Jedeš s vozem č. {riding}</span>
              <span className="block truncate text-[10px] font-semibold text-muted">Táhni = rozhlížení · dva prsty = zoom</span>
            </span>
            <button type="button" className="btn-soft min-h-8 shrink-0 px-2.5 text-xs" onClick={() => followRef.current(null)}>
              <X className="h-3.5 w-3.5" /> Vystoupit
            </button>
          </div>
          <RideViewSwitch value={view} onChange={rideView} onGyro={(on) => liveHandleRef.current?.setGyro(on)} />
        </div>
      )}
      {children}
    </div>
  );
}
