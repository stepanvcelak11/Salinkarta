"use client";

import { useSyncExternalStore } from "react";
import { isMoving, subscribeMoving } from "@/lib/motion";

/** Jsem na cestě (GPS ukazuje pohyb)? */
export function useMoving(): boolean {
  return useSyncExternalStore(subscribeMoving, () => isMoving(), () => false);
}
