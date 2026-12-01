"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_SETTINGS, parseSettings, SETTINGS_KEY, settingsSchema, type Settings } from "@/lib/settings";

/** Nastavení v localStorage (validace přes zod, synchronizace mezi záložkami). */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(SETTINGS_KEY);
    } catch {
      raw = null;
    }
    const parsed = parseSettings(raw);
    setSettings(parsed);
    setLoaded(true);
    if (!raw) {
      try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(parsed));
      } catch {
        /* soukromý režim – nastavení jen v paměti */
      }
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === SETTINGS_KEY) setSettings(parseSettings(e.newValue));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const save = useCallback((next: Settings) => {
    const valid = settingsSchema.safeParse(next);
    if (!valid.success) return false;
    setSettings(valid.data);
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(valid.data));
    } catch {
      /* ignore */
    }
    return true;
  }, []);

  const update = useCallback(
    (patch: Partial<Settings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        try {
          window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [],
  );

  return { settings, loaded, save, update };
}
