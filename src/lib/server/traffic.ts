import "server-only";
import { inBrno } from "../geo";
import type { TrafficAlert, TrafficJam, TrafficResponse } from "../types";
import { cached, env, fetchJson } from "./cache";

const BASE = "https://gis.brno.cz/ags1/rest/services/Hosted";

interface EsriResponse {
  features?: { attributes: Record<string, unknown>; geometry?: { x?: number; y?: number; paths?: number[][][] } }[];
  error?: unknown;
}

/** Popis události v češtině (typy Waze). Hlášení policie záměrně nezobrazujeme. */
export function describeAlert(type: string, subtype: string): { kind: TrafficAlert["kind"]; label: string } | null {
  if (type === "POLICE") return null;
  if (type === "ACCIDENT") return { kind: "accident", label: subtype.includes("MAJOR") ? "Vážná nehoda" : "Nehoda" };
  if (type === "ROAD_CLOSED") return { kind: "closure", label: "Uzavřená silnice" };
  if (type === "HAZARD") {
    const map: Record<string, string> = {
      HAZARD_ON_ROAD_CONSTRUCTION: "Práce na silnici",
      HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT: "Nefunkční semafor",
      HAZARD_ON_ROAD_POT_HOLE: "Výmol",
      HAZARD_ON_ROAD_OBJECT: "Předmět na silnici",
      HAZARD_ON_ROAD_CAR_STOPPED: "Stojící auto na silnici",
      HAZARD_ON_SHOULDER_CAR_STOPPED: "Stojící auto na krajnici",
      HAZARD_ON_ROAD_ICE: "Náledí",
      HAZARD_WEATHER_FOG: "Mlha",
      HAZARD_WEATHER_FLOOD: "Voda na silnici",
      HAZARD_ON_ROAD_LANE_CLOSED: "Zúžení / uzavřený pruh",
    };
    return { kind: "hazard", label: map[subtype] ?? "Nebezpečí na silnici" };
  }
  return null;
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v));
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Dopravní události (Waze for Cities přes data.brno.cz) za posledních 30 minut. */
export async function getTraffic(): Promise<TrafficResponse> {
  const alertsUrl = env("BRNO_TRAFFIC_ALERTS_URL", `${BASE}/WazeAlerts/FeatureServer/0`);
  const jamsUrl = env("BRNO_TRAFFIC_JAMS_URL", `${BASE}/WazeJams/FeatureServer/0`);
  return cached("traffic", 2 * 60_000, async () => {
    const since = Date.now() - 30 * 60_000;
    const q = (url: string, fields: string, geometry: boolean) =>
      `${url}/query?${new URLSearchParams({ where: `pubMillis > ${since}`, outFields: fields, returnGeometry: String(geometry), outSR: "4326", f: "json", resultRecordCount: "2000" })}`;
    const [a, j] = await Promise.all([
      fetchJson<EsriResponse>(q(alertsUrl, "uuid,type,subtype,street,city,pubMillis,reliability,nThumbsUp,latitude,longitude", false), 8000),
      fetchJson<EsriResponse>(q(jamsUrl, "uuid,street,endNode,level,delay,length,speedKMH,pubMillis", true), 8000),
    ]);
    if (a.error || j.error) throw new Error("ArcGIS chyba");

    const alerts = new Map<string, TrafficAlert>();
    for (const f of a.features ?? []) {
      const p = f.attributes;
      const d = describeAlert(String(p.type ?? ""), String(p.subtype ?? ""));
      const lat = num(p.latitude);
      const lon = num(p.longitude);
      if (!d || !Number.isFinite(lat) || !inBrno({ lat, lon })) continue;
      const id = String(p.uuid);
      const at = num(p.pubMillis);
      const prev = alerts.get(id);
      if (prev && prev.reportedAt >= at) continue;
      alerts.set(id, { id, kind: d.kind, label: d.label, street: str(p.street), lat, lon, reportedAt: at, reliability: num(p.reliability) || null });
    }

    const jams = new Map<string, TrafficJam>();
    for (const f of j.features ?? []) {
      const p = f.attributes;
      const path = f.geometry?.paths?.[0];
      if (!path || path.length === 0) continue;
      const mid = path[Math.floor(path.length / 2)];
      const lat = mid[1];
      const lon = mid[0];
      if (!inBrno({ lat, lon })) continue;
      const id = String(p.uuid);
      const at = num(p.pubMillis);
      const prev = jams.get(id);
      if (prev && prev.reportedAt >= at) continue;
      jams.set(id, {
        id,
        street: str(p.street),
        towards: str(p.endNode),
        level: num(p.level) || 0,
        delayMin: Math.round((num(p.delay) || 0) / 60),
        lengthM: Math.round(num(p.length) || 0),
        speedKmh: Math.round(num(p.speedKMH) || 0),
        lat,
        lon,
        reportedAt: at,
        // tvar kolony ve směru jízdy (pro zpomalení vozů MHD v mapě)
        line: path.map(([x, y]) => [Math.round(y * 1e5) / 1e5, Math.round(x * 1e5) / 1e5] as [number, number]),
      });
    }
    return {
      source: "data.brno" as const,
      fetchedAt: new Date().toISOString(),
      alerts: [...alerts.values()].sort((x, y) => y.reportedAt - x.reportedAt),
      jams: [...jams.values()].filter((x) => x.level >= 2 && x.delayMin >= 1).sort((x, y) => y.delayMin - x.delayMin),
    };
  });
}
