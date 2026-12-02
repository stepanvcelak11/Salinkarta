/**
 * Živé sdílení cesty odkazem: cesta (linky, zastávky, časy, čísla vozů) se zabalí do URL.
 * Příjemce nepotřebuje aplikaci ani účet – stránka /cesta si vozy dohledá ve veřejném streamu.
 * Nic se neposílá na server; odkaz po dojetí sám vyprší.
 */
import { z } from "zod";
import type { ActiveTrip } from "./trip";
import type { Mode } from "./types";

const MODE_CODE: Record<Mode, string> = { tram: "t", trolleybus: "r", bus: "b" };
const CODE_MODE: Record<string, Mode> = { t: "tram", r: "trolleybus", b: "bus" };

export interface SharedLeg {
  line: string;
  mode: Mode;
  night: boolean;
  from: { name: string; lat: number; lon: number };
  to: { name: string; lat: number; lon: number };
  dep: number;
  arr: number;
  /** číslo vozu, pokud už je známé */
  vehicleId: number | null;
}
export interface SharedTrip {
  name: string | null;
  /** odhad příchodu do cíle (epoch ms) */
  arrival: number;
  legs: SharedLeg[];
  /** kdy byl odkaz vytvořen */
  at: number;
}

const r5 = (x: number) => Math.round(x * 1e5) / 1e5;
const toMin = (ms: number) => Math.round(ms / 60_000);

const packedLeg = z.tuple([z.string().max(6), z.enum(["t", "r", "b"]), z.string().max(60), z.number(), z.number(), z.number().int(), z.string().max(60), z.number(), z.number(), z.number().int(), z.number().int()]);
const packed = z.object({ v: z.literal(1), n: z.string().max(80).nullable(), a: z.number().int(), t: z.number().int(), L: z.array(packedLeg).min(1).max(5) });

function b64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64(code: string): string {
  const s = code.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function encodeTrip(trip: ActiveTrip, arrivalMs: number, vehicleIds: (number | null)[]): string {
  const legs = trip.connection.legs.map((l, i) => {
    const a = l.path?.[0] ?? null, b = l.path?.[l.path.length - 1] ?? null;
    return [
      l.line,
      MODE_CODE[l.mode],
      l.fromStopName,
      r5(a?.lat ?? l.fromPlatform?.lat ?? 0),
      r5(a?.lon ?? l.fromPlatform?.lon ?? 0),
      toMin(l.departure),
      l.toStopName,
      r5(b?.lat ?? 0),
      r5(b?.lon ?? 0),
      toMin(l.arrival),
      vehicleIds[i] ?? trip.vehicleIds[i] ?? 0,
    ];
  });
  return b64(JSON.stringify({ v: 1, n: trip.target?.name ?? null, a: toMin(arrivalMs), t: toMin(Date.now()), L: legs }));
}

export function decodeTrip(code: string): SharedTrip | null {
  try {
    const p = packed.safeParse(JSON.parse(unb64(code)));
    if (!p.success) return null;
    return {
      name: p.data.n,
      arrival: p.data.a * 60_000,
      at: p.data.t * 60_000,
      legs: p.data.L.map(([line, m, fn, fla, flo, dep, tn, tla, tlo, arr, vid]) => ({
        line,
        mode: CODE_MODE[m],
        night: /^N/i.test(line),
        from: { name: fn, lat: fla, lon: flo },
        to: { name: tn, lat: tla, lon: tlo },
        dep: dep * 60_000,
        arr: arr * 60_000,
        vehicleId: vid || null,
      })),
    };
  } catch {
    return null;
  }
}

export const shareUrl = (code: string) => `${typeof location !== "undefined" ? location.origin : ""}/cesta?c=${code}`;
