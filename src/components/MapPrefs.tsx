"use client";

import { createContext, useContext } from "react";

/** Předvolby map z nastavení (bez protahování přes props do každé mapy). */
export const MapPrefsContext = createContext({ liveVehicles: true, reachMap: false });
export const useMapPrefs = () => useContext(MapPrefsContext);
