"use client";

import { canAnswerOffline, offlineAnswer } from "./offline/lazy";

/**
 * fetch JSON z API s náhradou bez signálu: spoje, odjezdy a dojezdovou mapu spočítá telefon
 * z uloženého jízdního řádu. Vrací tělo odpovědi a příznak, že je z telefonu.
 */
export async function fetchApi<T>(url: string): Promise<{ body: T; offline: boolean; ok: boolean }> {
  const local = async () => {
    const b = canAnswerOffline(url) ? await offlineAnswer(url).catch(() => null) : null;
    return b ? { body: b as T, offline: true, ok: true } : null;
  };
  if (navigator.onLine === false) {
    const l = await local();
    if (l) return l;
  }
  // pomalá síť: po 10 s to vzdát a spočítat v telefonu (jinak by hledání viselo)
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    // výpadek serveru (5xx) i odpověď z mezipaměti bez signálu → raději spočítat v telefonu
    if (res.headers.get("X-BrnoGo-Offline") === "1" || res.status >= 500) {
      const l = await local();
      if (l) return l;
    }
    const body = (await res.json().catch(() => ({ error: res.ok ? "Neplatná odpověď serveru." : `Server teď neodpovídá (${res.status}). Zkus to za chvíli.` }))) as T;
    return { body, offline: false, ok: res.ok };
  } catch (e) {
    const l = await local();
    if (l) return l;
    throw (e as Error).name === "AbortError" ? new Error("Síť je moc pomalá – zkus to znovu.") : e;
  } finally {
    clearTimeout(timer);
  }
}
