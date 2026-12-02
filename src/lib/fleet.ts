/**
 * Typy vozů DPMB podle evidenčního čísla (orientačně – číselné řady se občas překrývají).
 * Slouží pro kartu vozu, 3D modely a bezbariérový režim.
 */
import type { StreamVehicle } from "./liveVehicles";

export type FleetType = "13T" | "45T" | "KT8" | "K3" | "Vario2" | "EVO2" | "03T" | "T3" | "TR18" | "TR12" | "BUS18" | "BUS12";

export interface FleetInfo {
  type: FleetType;
  /** název pro lidi */
  name: string;
  /** od kdy v Brně jezdí (přibližně) */
  since?: string;
  lengthM: number;
  /** nízká podlaha: celý vůz / jen část (dveře uprostřed) / žádná */
  floor: "full" | "partial" | "none";
  /** klimatizace pro cestující */
  ac: boolean | null;
  /** zajímavost */
  note?: string;
}

const INFO: Record<FleetType, Omit<FleetInfo, "type">> = {
  "13T": { name: "Škoda 13T ForCity Alfa", since: "2008", lengthM: 31.4, floor: "full", ac: true, note: "Nejpočetnější moderní brněnská šalina – přezdívka „Drak“." },
  "45T": { name: "Škoda 45T ForCity Smart", since: "2022", lengthM: 31, floor: "full", ac: true, note: "Nejnovější šaliny v Brně." },
  KT8: { name: "Tatra KT8D5", since: "1986", lengthM: 31.2, floor: "partial", ac: false, note: "Obousměrná trojčlánková klasika, po modernizaci má nízkopodlažní střední článek." },
  K3: { name: "Tatra K3R-N", since: "2003", lengthM: 29.4, floor: "partial", ac: false, note: "Vzniklo přestavbou starších tramvají K2, nízkopodlažní střední článek." },
  Vario2: { name: "Pragoimex VarioLF2R.E", since: "2008", lengthM: 23.7, floor: "partial", ac: false },
  EVO2: { name: "Pragoimex EVO2", since: "2019", lengthM: 23.4, floor: "full", ac: true },
  "03T": { name: "Škoda 03T Anitra", since: "2001", lengthM: 20.1, floor: "partial", ac: false, note: "Brněnská přezdívka „Anitra“." },
  T3: { name: "Tatra T3 / T6", since: "1960–1990", lengthM: 15.2, floor: "none", ac: false, note: "Legendární česká šalina, uvnitř jsou schody." },
  TR18: { name: "Kloubový trolejbus (Škoda 27Tr / 31Tr)", lengthM: 18, floor: "full", ac: null },
  TR12: { name: "Trolejbus 12 m (Škoda 26Tr / 32Tr, SOR TNS 12)", lengthM: 12, floor: "full", ac: null },
  BUS18: { name: "Kloubový autobus", lengthM: 18, floor: "full", ac: null },
  BUS12: { name: "Autobus 12 m", lengthM: 12, floor: "full", ac: null },
};

/** Typ vozu z evidenčního čísla, druhu dopravy a příznaku nízké podlahy ze streamu. */
export function fleetType(mode: StreamVehicle["mode"], fleetNo: number, lowFloor: boolean): FleetType {
  const id = fleetNo;
  if (mode === "tram") {
    if (id >= 1901 && id <= 1999) return "13T";
    if (id >= 1755 && id <= 1800) return "45T";
    if (id >= 1751 && id <= 1754) return "K3";
    if (id >= 1701 && id <= 1750) return "KT8";
    if (id >= 1850 && id <= 1899) return "EVO2";
    if (id >= 1801 && id <= 1849) return lowFloor ? "03T" : "T3";
    if (id >= 1001 && id <= 1199) return "Vario2";
    if (id >= 1500 && id <= 1699) return "T3";
    return lowFloor ? "13T" : "T3";
  }
  if (mode === "trolleybus") return id >= 3600 && id <= 3899 ? "TR18" : "TR12";
  // DPMB čísluje kloubové autobusy řadou 2xxx
  return id >= 2000 && id <= 2999 ? "BUS18" : "BUS12";
}

export function fleetInfo(v: Pick<StreamVehicle, "mode" | "id" | "fleet" | "lowFloor">): FleetInfo {
  const type = fleetType(v.mode, v.fleet ?? v.id, v.lowFloor);
  const base = INFO[type];
  // stream říká přímo, jestli je vůz nízkopodlažní – má přednost před odhadem z čísla
  const floor = v.mode === "tram" ? (v.lowFloor ? (base.floor === "none" ? "partial" : base.floor) : "none") : v.lowFloor ? "full" : "none";
  return { type, ...base, floor };
}

export const FLOOR_TEXT: Record<FleetInfo["floor"], string> = {
  full: "Celý nízkopodlažní",
  partial: "Nízkopodlažní část (prostřední dveře)",
  none: "Vysoká podlaha – schody",
};
