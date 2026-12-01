import type { LatLon } from "./types";

export interface Place extends LatLon {
  id: string;
  name: string;
}

/** Simulované brněnské polohy pro testování na desktopu. */
export const SIMULATED_PLACES: Place[] = [
  { id: "ceska", name: "Česká", lat: 49.19857, lon: 16.60535 },
  { id: "mendlak", name: "Mendlovo náměstí", lat: 49.19165, lon: 16.59372 },
  { id: "hlavak", name: "Hlavní nádraží", lat: 49.19072, lon: 16.61255 },
  { id: "svobodak", name: "Náměstí Svobody", lat: 49.19517, lon: 16.60812 },
  { id: "moravak", name: "Moravské náměstí", lat: 49.19873, lon: 16.60922 },
  { id: "kp", name: "Královo Pole, nádraží", lat: 49.23395, lon: 16.59312 },
  { id: "tp", name: "Technologický park", lat: 49.23016, lon: 16.57622 },
  { id: "lisen", name: "Líšeň, Mifkova", lat: 49.21068, lon: 16.68356 },
];

/** Předvolené cíle pro výběr v nastavení. */
export const PRESET_TARGETS: Place[] = [
  { id: "t-hlavak", name: "Hlavní nádraží", lat: 49.19072, lon: 16.61255 },
  { id: "t-ceska", name: "Česká (centrum)", lat: 49.19857, lon: 16.60535 },
  { id: "t-tp", name: "Technologický park", lat: 49.23016, lon: 16.57622 },
  { id: "t-kp", name: "Královo Pole, nádraží", lat: 49.23395, lon: 16.59312 },
  { id: "t-vut", name: "VUT – Kolejní", lat: 49.23128, lon: 16.57925 },
  { id: "t-muni", name: "MUNI – Kampus Bohunice", lat: 49.17742, lon: 16.56795 },
  { id: "t-vankovka", name: "Galerie Vaňkovka", lat: 49.18961, lon: 16.61613 },
  { id: "t-olympia", name: "OC Olympia (Modřice)", lat: 49.13962, lon: 16.61338 },
  { id: "t-vystaviste", name: "Výstaviště", lat: 49.18935, lon: 16.58012 },
  { id: "t-lisen", name: "Líšeň, Mifkova", lat: 49.21068, lon: 16.68356 },
  { id: "t-bystrc", name: "Bystrc, Ečerova", lat: 49.21632, lon: 16.51025 },
  { id: "t-lesna", name: "Lesná, Čertova rokle", lat: 49.23402, lon: 16.62805 },
];
