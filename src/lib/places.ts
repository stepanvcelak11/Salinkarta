import type { LatLon } from "./types";

export interface Place extends LatLon {
  id: string;
  name: string;
}

/** Simulované brněnské polohy pro testování na desktopu. */
export const SIMULATED_PLACES: Place[] = [
  { id: "ceska", name: "Česká", lat: 49.19794, lon: 16.60592 },
  { id: "mendlak", name: "Mendlovo náměstí", lat: 49.19021, lon: 16.59379 },
  { id: "hlavak", name: "Hlavní nádraží", lat: 49.19179, lon: 16.61286 },
  { id: "svobodak", name: "Náměstí Svobody", lat: 49.19566, lon: 16.608 },
  { id: "moravak", name: "Moravské náměstí", lat: 49.19942, lon: 16.60844 },
  { id: "kp", name: "Královo Pole, nádraží", lat: 49.22986, lon: 16.59559 },
  { id: "tp", name: "Technologický park", lat: 49.23156, lon: 16.5769 },
  { id: "lisen", name: "Líšeň, Mifkova", lat: 49.20726, lon: 16.69238 },
];

/** Předvolené cíle pro výběr v nastavení. */
export const PRESET_TARGETS: Place[] = [
  { id: "t-hlavak", name: "Hlavní nádraží", lat: 49.19179, lon: 16.61286 },
  { id: "t-ceska", name: "Česká (centrum)", lat: 49.19794, lon: 16.60592 },
  { id: "t-tp", name: "Technologický park", lat: 49.23156, lon: 16.5769 },
  { id: "t-kp", name: "Královo Pole, nádraží", lat: 49.22986, lon: 16.59559 },
  { id: "t-vut", name: "VUT – Kolejní", lat: 49.23064, lon: 16.57191 },
  { id: "t-muni", name: "MUNI – Kampus Bohunice", lat: 49.17578, lon: 16.56727 },
  { id: "t-vankovka", name: "Galerie Vaňkovka", lat: 49.18961, lon: 16.61613 },
  { id: "t-olympia", name: "OC Olympia (Modřice)", lat: 49.13935, lon: 16.63403 },
  { id: "t-vystaviste", name: "Výstaviště", lat: 49.18927, lon: 16.58646 },
  { id: "t-lisen", name: "Líšeň, Mifkova", lat: 49.20726, lon: 16.69238 },
  { id: "t-bystrc", name: "Bystrc, Ečerova", lat: 49.21822, lon: 16.50916 },
  { id: "t-lesna", name: "Lesná, Čertova rokle", lat: 49.2264, lon: 16.62327 },
];

/** Známá místa Brna – nabízí se jen při psaní (nejsou v rychlém seznamu); i s přezdívkami. */
export const LANDMARKS: (Place & { alias?: string })[] = [
  { id: "l-spilberk", name: "Hrad Špilberk", lat: 49.19483, lon: 16.59947, alias: "spilas" },
  { id: "l-petrov", name: "Petrov (katedrála)", lat: 49.19103, lon: 16.60754 },
  { id: "l-luzanky", name: "Park Lužánky", lat: 49.2073, lon: 16.6085 },
  { id: "l-kravihora", name: "Kraví hora (hvězdárna)", lat: 49.20416, lon: 16.58388 },
  { id: "l-zelnytrh", name: "Zelný trh", lat: 49.1918, lon: 16.6085, alias: "zelnak" },
  { id: "l-mahenka", name: "Mahenovo divadlo", lat: 49.1945, lon: 16.6115, alias: "mahenka" },
  { id: "l-janacek", name: "Janáčkovo divadlo", lat: 49.1993, lon: 16.6114, alias: "janacek" },
  { id: "l-mendelu", name: "Mendelova univerzita", lat: 49.2105, lon: 16.6155, alias: "mendelu" },
  { id: "l-fnbrno", name: "Fakultní nemocnice Brno (Bohunice)", lat: 49.1767, lon: 16.5706, alias: "fn" },
  { id: "l-anna", name: "Nemocnice u sv. Anny", lat: 49.191, lon: 16.6, alias: "fnusa" },
  { id: "l-prehrada", name: "Brněnská přehrada (přístaviště)", lat: 49.22823, lon: 16.52230, alias: "prehrada" },
  { id: "l-letiste", name: "Letiště Brno-Tuřany", lat: 49.15483, lon: 16.69244, alias: "letiste" },
];
