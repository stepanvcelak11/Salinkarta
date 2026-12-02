/** Živé polohy vozů IDS JMK – společné pro server i prohlížeč (veřejný stream města Brna). */
import type { Mode } from "./types";

export const STREAM_URL = "wss://gis.brno.cz/geoevent/ws/services/Kordis_stream/StreamServer/subscribe";

export interface StreamVehicle {
  /** evidenční číslo vozu */
  id: number;
  line: string;
  mode: Mode | "regional" | "train";
  lat: number;
  lon: number;
  /** směr jízdy ve stupních (0 = sever) */
  bearing: number;
  delayMin: number;
  /** číslo poslední projeté zastávky KORDIS */
  lastU: number | null;
  /** číslo cílové zastávky KORDIS */
  finalU: number | null;
  lowFloor: boolean;
  inactive: boolean;
  /** epoch ms poslední aktualizace */
  updated: number;
  /** vůz podle jízdního řádu (offline), ne živá poloha */
  scheduled?: boolean;
  /** evidenční číslo pro typ vozu (u vozů podle jízdního řádu, kde `id` je jen technické) */
  fleet?: number;
}

const VTYPE: Record<number, StreamVehicle["mode"]> = { 0: "tram", 1: "trolleybus", 2: "bus", 4: "regional", 5: "train" };

export function parseStreamVehicle(raw: unknown): StreamVehicle | null {
  try {
    const j = (typeof raw === "string" ? JSON.parse(raw) : raw) as { attributes?: Record<string, unknown> };
    const a = j?.attributes;
    if (!a) return null;
    const lat = Number(a.Lat), lon = Number(a.Lng), id = Number(a.ID);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !id || !lat) return null;
    const line = String(a.LineName ?? "").trim();
    if (!line) return null;
    const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    // městské linky 24–39 jsou trolejbusy i tam, kde je zdroj vede jako autobus
    let mode = VTYPE[Number(a.VType)] ?? "bus";
    const n = Number(line);
    if (mode === "bus" && Number.isInteger(n) && n >= 24 && n <= 39) mode = "trolleybus";
    return {
      id,
      line,
      mode,
      lat,
      lon,
      bearing: num(a.Bearing) ?? 0,
      delayMin: Math.max(0, Math.round(num(a.Delay) ?? 0)),
      lastU: num(a.LastStopID),
      finalU: num(a.FinalStopID),
      lowFloor: String(a.LF) === "true",
      inactive: String(a.IsInactive) === "true",
      updated: num(a.TimeUpdated) ?? Date.now(),
    };
  } catch {
    return null;
  }
}

/** Vůz městské dopravy v Brně (šalina, trolejbus, městský a noční bus) – bez regionálních linek a vlaků. */
export function isCityVehicle(v: StreamVehicle): boolean {
  return v.mode === "tram" || v.mode === "trolleybus" || v.mode === "bus";
}

export function normHeadsign(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^brno,\s*/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
