"use client";

import { createContext, useContext } from "react";

/** Předvolby map z nastavení (bez protahování přes props do každé mapy). */
export const MapPrefsContext = createContext({ liveVehicles: true, reachMap: false, walkSpeedKmh: 4.8, detour: 1.25, accessible: false, learnDelays: true });
export const useMapPrefs = () => useContext(MapPrefsContext);
