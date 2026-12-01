/**
 * Zpřesnění polohy průměrováním GPS – zjednodušená verze z AR Geodetu.
 *
 * Když stojíš na místě, každé další měření z GPS se přidá do váženého průměru:
 *   • váha měření w = 1/σ², kde σ ≈ accuracy/2 (prohlížeč hlásí poloměr ~95% jistoty),
 *   • měření dál než 2,5σ od průměru se vyřadí jako odlehlá (Gaussova křivka – takové
 *     odchylky mají pravděpodobnost pod 2 %),
 *   • střední chyba průměru m = m₀ / √n_ef, kde m₀ je střední chyba jednoho měření
 *     (větší z udané přesnosti a ze skutečného rozptylu) a n_ef je počet „nezávislých“ měření
 *     – sousední polohy z GPS jsou silně svázané, nezávislé je zhruba jedno za 8 s.
 * Jakmile se pohneš (nová poloha je mimo 3σ), průměr se zahodí a začne se znovu.
 */
import type { LatLon } from "./types";

export interface GpsFix extends LatLon {
  /** udaná přesnost v metrech (poloměr ~95 %) */
  accuracy: number;
  /** čas v ms */
  t: number;
  /** rychlost v m/s, pokud ji zařízení zná */
  speed?: number | null;
}

export interface GpsAverage extends LatLon {
  /** střední chyba zpřesněné polohy (1σ) v metrech */
  sigmaM: number;
  /** počet měření v průměru (po vyřazení odlehlých) */
  n: number;
  /** vyřazená odlehlá měření */
  rejected: number;
  /** jak dlouho se průměruje (s) */
  spanS: number;
  /** průměr je z více měření (stojíš) */
  averaging: boolean;
}

const M_PER_DEG = 111_320;
const WINDOW_MS = 180_000;
const MAX_FIXES = 90;
const DECORRELATION_S = 8;
const MIN_SIGMA = 1.5;

const sigmaOf = (f: GpsFix) => Math.max(f.accuracy, 3) / 2;

export class GpsAverager {
  private fixes: GpsFix[] = [];
  private last: GpsAverage | null = null;

  reset() {
    this.fixes = [];
    this.last = null;
  }

  add(fix: GpsFix): GpsAverage {
    // velmi nepřesné měření (např. jen z Wi-Fi/BTS) do průměru nepouštíme, pokud už máme lepší
    if (this.last && fix.accuracy > 4 * Math.max(this.last.sigmaM * 2, 10)) return this.last;
    const moving = (fix.speed ?? 0) > 1.2;
    if (this.last && !moving) {
      const d = distM(this.last, fix);
      const limit = 3 * Math.hypot(sigmaOf(fix), this.last.sigmaM) + 3;
      if (d > limit) this.fixes = [];
    } else if (moving) {
      this.fixes = [];
    }
    this.fixes.push(fix);
    const cutoff = fix.t - WINDOW_MS;
    this.fixes = this.fixes.filter((f) => f.t >= cutoff).slice(-MAX_FIXES);
    this.last = average(this.fixes);
    return this.last;
  }
}

function distM(a: LatLon, b: LatLon): number {
  const kx = Math.cos((a.lat * Math.PI) / 180) * M_PER_DEG;
  return Math.hypot((b.lon - a.lon) * kx, (b.lat - a.lat) * M_PER_DEG);
}

function weightedMean(fixes: GpsFix[]) {
  let sw = 0, lat = 0, lon = 0;
  for (const f of fixes) {
    const w = 1 / sigmaOf(f) ** 2;
    sw += w;
    lat += w * f.lat;
    lon += w * f.lon;
  }
  return { lat: lat / sw, lon: lon / sw, sw };
}

/** Vážený průměr s vyřazením odlehlých měření a střední chybou. */
export function average(all: GpsFix[]): GpsAverage {
  if (all.length === 1) {
    const f = all[0];
    return { lat: f.lat, lon: f.lon, sigmaM: sigmaOf(f), n: 1, rejected: 0, spanS: 0, averaging: false };
  }
  let used = all;
  let mean = weightedMean(used);
  if (all.length >= 4) {
    // Gauss: zahodit měření dál než 2,5σ (jejich σ i nejistota průměru), pak přepočítat
    const formal = Math.sqrt(1 / mean.sw);
    const kept = all.filter((f) => distM(mean, f) <= 2.5 * Math.hypot(sigmaOf(f), formal));
    if (kept.length >= 2 && kept.length < all.length) {
      used = kept;
      mean = weightedMean(used);
    }
  }
  const n = used.length;
  // a priori: typická σ jednoho měření (vážená)
  const sigmaPrior = Math.sqrt(n / mean.sw);
  // a posteriori: skutečný rozptyl měření kolem průměru (střední chyba jednotková)
  let vv = 0;
  for (const f of used) vv += distM(mean, f) ** 2 / sigmaOf(f) ** 2;
  const m0 = n > 1 ? Math.sqrt(vv / (n - 1)) * sigmaPrior : sigmaPrior;
  const spanS = (used[used.length - 1].t - used[0].t) / 1000;
  const nEff = Math.max(1, Math.min(n, 1 + spanS / DECORRELATION_S));
  const sigmaM = Math.max(MIN_SIGMA, Math.max(sigmaPrior, m0) / Math.sqrt(nEff));
  return { lat: mean.lat, lon: mean.lon, sigmaM, n, rejected: all.length - n, spanS, averaging: n >= 3 };
}

export interface StopChance<T> {
  item: T;
  distanceM: number;
  /** pravděpodobnost (0–1), že stojíš právě tady */
  p: number;
}

/**
 * U které zastávky stojím: pro každou zastávku vzdálenost k nejbližšímu nástupišti
 * a Gaussova věrohodnost exp(−d²/2σ²), kde σ = √(σ_polohy² + σ_nástupiště²).
 * Normováno mezi kandidáty v okolí + „nikde“ (stojíš mimo zastávku).
 */
export function stopChances<T>(candidates: { item: T; points: LatLon[] }[], pos: LatLon, sigmaM: number, platformSigmaM = 8, maxM = 250): StopChance<T>[] {
  const s2 = sigmaM ** 2 + platformSigmaM ** 2;
  const scored = candidates
    .map(({ item, points }) => {
      const d = Math.min(...points.map((p) => distM(pos, p)));
      return { item, distanceM: d, l: Math.exp(-(d * d) / (2 * s2)) };
    })
    .filter((c) => c.distanceM <= maxM);
  // „mimo zastávku“: věrohodnost jako bys byl 35 m od nástupiště (dál už u zastávky nestojíš)
  const outside = Math.exp(-(35 * 35) / (2 * s2));
  const total = scored.reduce((a, c) => a + c.l, outside);
  return scored
    .map((c) => ({ item: c.item, distanceM: c.distanceM, p: c.l / total }))
    .sort((a, b) => b.p - a.p);
}
