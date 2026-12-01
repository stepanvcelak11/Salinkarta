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

/** Jednoduchý fetch hook s rušením požadavků a volitelným periodickým obnovováním. */
export function useApi<T>(url: string | null, refreshMs?: number): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(false);
  const [nonce, setNonce] = useState(0);
  const lastUrl = useRef<string | null>(null);

  useEffect(() => {
    if (!url) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    if (lastUrl.current !== url) {
      setData(null);
      lastUrl.current = url;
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
