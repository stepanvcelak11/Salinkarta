"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import type { Amenity } from "@/lib/types";

const KEY = "brnogo.places.v1";

export const myPlaceSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["toilet", "fountain", "other"]),
  name: z.string().trim().min(1).max(60),
  lat: z.number().min(48).max(50.5),
  lon: z.number().min(15).max(18.5),
  accessible: z.boolean().nullable(),
  fee: z.string().max(40).nullable(),
  openingHours: z.string().max(80).nullable(),
  note: z.string().max(200).optional(),
});

const listSchema = z.array(myPlaceSchema).max(200);

function read(): Amenity[] {
  try {
    const parsed = listSchema.safeParse(JSON.parse(window.localStorage.getItem(KEY) ?? "[]"));
    return parsed.success ? parsed.data.map((p) => ({ ...p, custom: true })) : [];
  } catch {
    return [];
  }
}

/** Vlastní místa uživatele (WC, pítka, cokoliv dalšího) uložená v localStorage. */
export function useMyPlaces() {
  const [places, setPlaces] = useState<Amenity[]>([]);

  useEffect(() => {
    setPlaces(read());
    const onStorage = (e: StorageEvent) => e.key === KEY && setPlaces(read());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const persist = useCallback((next: Amenity[]) => {
    setPlaces(next);
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next.map(({ custom: _c, ...rest }) => rest)));
    } catch {
      /* soukromý režim – jen v paměti */
    }
  }, []);

  const upsert = useCallback(
    (place: Amenity): string | null => {
      const parsed = myPlaceSchema.safeParse(place);
      if (!parsed.success) return parsed.error.issues[0]?.path[0] === "name" ? "Zadej název místa." : "Zkontroluj údaje místa.";
      const item = { ...parsed.data, custom: true };
      const exists = places.some((p) => p.id === item.id);
      persist(exists ? places.map((p) => (p.id === item.id ? item : p)) : [...places, item]);
      return null;
    },
    [places, persist],
  );

  const remove = useCallback((id: string) => persist(places.filter((p) => p.id !== id)), [places, persist]);

  /** hromadné přidání (import sdílených míst) – neplatné položky přeskočí */
  const addMany = useCallback(
    (items: Amenity[]) => {
      const valid = items.map((p) => myPlaceSchema.safeParse(p)).filter((r) => r.success).map((r) => ({ ...r.data!, custom: true }));
      persist([...places, ...valid].slice(0, 200));
      return valid.length;
    },
    [places, persist],
  );

  return { places, upsert, remove, addMany };
}

export type MyPlaces = ReturnType<typeof useMyPlaces>;
