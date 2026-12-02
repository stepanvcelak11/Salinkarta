"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface ApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** odpověď pochází z offline cache service workeru */
  offline: boolean;
  reload: () => void;
}

/**
 * Jednoduchý fetch hook s rušením požadavků a volitelným periodickým obnovováním.
 * `keepKey`: dokud se nemění, ponechá se při změně URL stará data, dokud nedorazí nová
 * (např. když se jen posune GPS poloha) – obrazovka tak neproblikne prázdným stavem.
 */
export function useApi<T>(url: string | null, refreshMs?: number, keepKey?: string): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(false);
  const [nonce, setNonce] = useState(0);
  const lastUrl = useRef<string | null>(null);
  const lastKey = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!url) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    const urlChanged = lastUrl.current !== url;
    if (urlChanged) {
      if (keepKey === undefined || keepKey !== lastKey.current) setData(null);
      lastUrl.current = url;
      lastKey.current = keepKey;
    }
    const ctrl = new AbortController();
    setLoading(true);
    fetch(url, { signal: ctrl.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
        if (!res.ok) throw new Error(body?.error === "offline" ? "Jsi offline a data zatím nejsou v mezipaměti." : (body?.error ?? `Chyba serveru (${res.status})`));
        setData(body as T);
        setError(null);
        setOffline(res.headers.get("X-BrnoGo-Offline") === "1");
      })
      .catch((err: Error) => {
        if (err.name === "AbortError") return;
        setError(err.message === "Failed to fetch" ? "Nepodařilo se spojit se serverem." : err.message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
    // keepKey se čte jen při změně URL, proto není v závislostech
  }, [url, nonce]);

  useEffect(() => {
    if (!url || !refreshMs) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") setNonce((n) => n + 1);
    }, refreshMs);
    return () => window.clearInterval(id);
  }, [url, refreshMs]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading, offline, reload };
}
