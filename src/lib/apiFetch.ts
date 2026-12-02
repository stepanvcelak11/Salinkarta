"use client";

import { canAnswerOffline, offlineAnswer } from "./offline/timetable";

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
  try {
    const res = await fetch(url);
    if (res.headers.get("X-BrnoGo-Offline") === "1" || res.status === 503) {
      const l = await local();
      if (l) return l;
    }
    return { body: (await res.json()) as T, offline: false, ok: res.ok };
  } catch (e) {
    const l = await local();
    if (l) return l;
    throw e;
  }
}
