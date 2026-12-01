/**
 * Záložní (offline) model sítě brněnské MHD.
 * Používá se, dokud není k dispozici zpracovaný GTFS feed IDS JMK (Kordis).
 * Trasy a intervaly jsou zjednodušené a orientační – vychází z typického provozu DPMB.
 */
import type { Mode } from "../types";

export interface FallbackStop {
  name: string;
  lat: number;
  lon: number;
}

export const FALLBACK_STOPS: FallbackStop[] = [
  { name: "Hlavní nádraží", lat: 49.19072, lon: 16.61255 },
  { name: "Nové sady", lat: 49.18878, lon: 16.60598 },
  { name: "Václavská", lat: 49.18858, lon: 16.59812 },
  { name: "Mendlovo náměstí", lat: 49.19152, lon: 16.59352 },
  { name: "Výstaviště - hlavní vstup", lat: 49.18905, lon: 16.58168 },
  { name: "Pisárky", lat: 49.19212, lon: 16.56862 },
  { name: "Anthropos", lat: 49.19568, lon: 16.56152 },
  { name: "Kamenolom", lat: 49.20108, lon: 16.54688 },
  { name: "Zoologická zahrada", lat: 49.20628, lon: 16.53012 },
  { name: "Ečerova", lat: 49.21632, lon: 16.51025 },
  { name: "Rakovecká", lat: 49.22082, lon: 16.52278 },
  { name: "Přívrat", lat: 49.21352, lon: 16.57308 },
  { name: "Tábor", lat: 49.20982, lon: 16.58762 },
  { name: "Konečného náměstí", lat: 49.20452, lon: 16.59602 },
  { name: "Česká", lat: 49.19868, lon: 16.60512 },
  { name: "Úvoz", lat: 49.19548, lon: 16.59712 },
  { name: "Masarykova čtvrť", lat: 49.19752, lon: 16.58152 },
  { name: "Náměstí Svobody", lat: 49.19512, lon: 16.60822 },
  { name: "Moravské náměstí", lat: 49.19882, lon: 16.60872 },
  { name: "Malinovského náměstí", lat: 49.19648, lon: 16.61432 },
  { name: "Pionýrská", lat: 49.20612, lon: 16.61062 },
  { name: "Štefánikova čtvrť", lat: 49.21108, lon: 16.60812 },
  { name: "Kartouzská", lat: 49.21462, lon: 16.60498 },
  { name: "Hrnčířská", lat: 49.20852, lon: 16.60152 },
  { name: "Kounicova", lat: 49.20328, lon: 16.59872 },
  { name: "Klusáčkova", lat: 49.21252, lon: 16.59718 },
  { name: "Semilasso", lat: 49.22648, lon: 16.59652 },
  { name: "Královo Pole, nádraží", lat: 49.23395, lon: 16.59312 },
  { name: "Řečkovice", lat: 49.24952, lon: 16.58352 },
  { name: "Palackého vrch", lat: 49.22492, lon: 16.58298 },
  { name: "Kolejní", lat: 49.23128, lon: 16.57925 },
  { name: "Technologický park", lat: 49.23016, lon: 16.57622 },
  { name: "Úzká", lat: 49.18758, lon: 16.61552 },
  { name: "Zvonařka", lat: 49.18712, lon: 16.61872 },
  { name: "Komárov", lat: 49.17648, lon: 16.62462 },
  { name: "Křídlovická", lat: 49.18452, lon: 16.60202 },
  { name: "Celní", lat: 49.18098, lon: 16.59452 },
  { name: "Vojenská nemocnice", lat: 49.17812, lon: 16.58198 },
  { name: "Starý Lískovec", lat: 49.17052, lon: 16.56352 },
  { name: "Nemocnice Bohunice", lat: 49.17742, lon: 16.56795 },
  { name: "Osová", lat: 49.17448, lon: 16.56148 },
  { name: "Ústřední hřbitov", lat: 49.17648, lon: 16.59602 },
  { name: "Modřice, smyčka", lat: 49.13952, lon: 16.60702 },
  { name: "Náměstí 28. října", lat: 49.20198, lon: 16.62002 },
  { name: "Merhautova", lat: 49.21402, lon: 16.62202 },
  { name: "Halasovo náměstí", lat: 49.22998, lon: 16.62302 },
  { name: "Lesná, Čertova rokle", lat: 49.23402, lon: 16.62805 },
  { name: "Stará osada", lat: 49.21052, lon: 16.64202 },
  { name: "Maloměřický most", lat: 49.21902, lon: 16.64202 },
  { name: "Obřany", lat: 49.22802, lon: 16.64352 },
  { name: "Tkalcovská", lat: 49.19852, lon: 16.62352 },
  { name: "Životského", lat: 49.19652, lon: 16.64002 },
  { name: "Juliánov", lat: 49.20052, lon: 16.65302 },
  { name: "Jírova", lat: 49.20752, lon: 16.67202 },
  { name: "Líšeň, Mifkova", lat: 49.21068, lon: 16.68356 },
  { name: "Stránská skála", lat: 49.19152, lon: 16.67602 },
  { name: "Letiště Brno-Tuřany", lat: 49.15202, lon: 16.68802 },
];

export type ScheduleProfile = "tram" | "trolleybus" | "bus" | "airport" | "night";

export interface FallbackLine {
  line: string;
  mode: Mode;
  profile: ScheduleProfile;
  stops: string[];
}

export const FALLBACK_LINES: FallbackLine[] = [
  // Šaliny
  {
    line: "1",
    mode: "tram",
    profile: "tram",
    stops: ["Řečkovice", "Semilasso", "Kartouzská", "Štefánikova čtvrť", "Pionýrská", "Moravské náměstí", "Malinovského náměstí", "Hlavní nádraží", "Nové sady", "Václavská", "Mendlovo náměstí", "Výstaviště - hlavní vstup", "Pisárky", "Anthropos", "Kamenolom", "Zoologická zahrada", "Ečerova"],
  },
  {
    line: "2",
    mode: "tram",
    profile: "tram",
    stops: ["Stará osada", "Náměstí 28. října", "Malinovského náměstí", "Hlavní nádraží", "Nové sady", "Křídlovická", "Ústřední hřbitov", "Modřice, smyčka"],
  },
  {
    line: "3",
    mode: "tram",
    profile: "tram",
    stops: ["Rakovecká", "Přívrat", "Tábor", "Konečného náměstí", "Česká", "Moravské náměstí", "Malinovského náměstí", "Hlavní nádraží", "Úzká", "Komárov"],
  },
  {
    line: "4",
    mode: "tram",
    profile: "tram",
    stops: ["Obřany", "Maloměřický most", "Stará osada", "Náměstí 28. října", "Malinovského náměstí", "Náměstí Svobody", "Česká", "Úvoz", "Masarykova čtvrť"],
  },
  {
    line: "5",
    mode: "tram",
    profile: "tram",
    stops: ["Ústřední hřbitov", "Křídlovická", "Nové sady", "Hlavní nádraží", "Malinovského náměstí", "Moravské náměstí", "Pionýrská", "Štefánikova čtvrť"],
  },
  {
    line: "6",
    mode: "tram",
    profile: "tram",
    stops: ["Královo Pole, nádraží", "Semilasso", "Kartouzská", "Štefánikova čtvrť", "Pionýrská", "Moravské náměstí", "Malinovského náměstí", "Hlavní nádraží", "Nové sady", "Křídlovická", "Celní", "Vojenská nemocnice", "Starý Lískovec"],
  },
  {
    line: "8",
    mode: "tram",
    profile: "tram",
    stops: ["Starý Lískovec", "Vojenská nemocnice", "Celní", "Křídlovická", "Nové sady", "Hlavní nádraží", "Malinovského náměstí", "Tkalcovská", "Juliánov", "Jírova", "Líšeň, Mifkova"],
  },
  {
    line: "9",
    mode: "tram",
    profile: "tram",
    stops: ["Lesná, Čertova rokle", "Halasovo náměstí", "Merhautova", "Náměstí 28. října", "Malinovského náměstí", "Hlavní nádraží", "Úzká", "Životského", "Juliánov"],
  },
  {
    line: "10",
    mode: "tram",
    profile: "tram",
    stops: ["Stránská skála", "Životského", "Úzká", "Hlavní nádraží", "Nové sady", "Václavská", "Mendlovo náměstí", "Výstaviště - hlavní vstup", "Pisárky"],
  },
  {
    line: "12",
    mode: "tram",
    profile: "tram",
    stops: ["Komárov", "Úzká", "Hlavní nádraží", "Malinovského náměstí", "Moravské náměstí", "Česká", "Konečného náměstí", "Klusáčkova", "Palackého vrch", "Kolejní", "Technologický park"],
  },
  // Trolejbusy
  {
    line: "25",
    mode: "trolleybus",
    profile: "trolleybus",
    stops: ["Osová", "Nemocnice Bohunice", "Vojenská nemocnice", "Mendlovo náměstí", "Úvoz", "Kounicova", "Hrnčířská", "Kartouzská"],
  },
  {
    line: "30",
    mode: "trolleybus",
    profile: "trolleybus",
    stops: ["Ečerova", "Rakovecká", "Přívrat", "Tábor", "Konečného náměstí", "Kounicova", "Hrnčířská", "Kartouzská", "Semilasso", "Královo Pole, nádraží"],
  },
  {
    line: "32",
    mode: "trolleybus",
    profile: "trolleybus",
    stops: ["Česká", "Konečného náměstí", "Klusáčkova", "Palackého vrch", "Kolejní", "Technologický park"],
  },
  // Autobusy
  {
    line: "44",
    mode: "bus",
    profile: "bus",
    stops: ["Mendlovo náměstí", "Václavská", "Celní", "Vojenská nemocnice", "Nemocnice Bohunice", "Starý Lískovec"],
  },
  {
    line: "53",
    mode: "bus",
    profile: "bus",
    stops: ["Technologický park", "Kolejní", "Palackého vrch", "Semilasso", "Královo Pole, nádraží", "Řečkovice"],
  },
  {
    line: "76",
    mode: "bus",
    profile: "airport",
    stops: ["Hlavní nádraží", "Zvonařka", "Komárov", "Letiště Brno-Tuřany"],
  },
  // Noční linky (rozjezd z Hlavního nádraží)
  { line: "N89", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Česká", "Konečného náměstí", "Tábor", "Přívrat", "Rakovecká", "Ečerova"] },
  { line: "N90", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Úzká", "Zvonařka", "Komárov", "Letiště Brno-Tuřany"] },
  { line: "N91", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Malinovského náměstí", "Náměstí 28. října", "Merhautova", "Halasovo náměstí", "Lesná, Čertova rokle"] },
  { line: "N92", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Nové sady", "Křídlovická", "Celní", "Vojenská nemocnice", "Nemocnice Bohunice", "Starý Lískovec", "Osová"] },
  { line: "N93", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Malinovského náměstí", "Tkalcovská", "Juliánov", "Jírova", "Líšeň, Mifkova"] },
  { line: "N94", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Malinovského náměstí", "Moravské náměstí", "Pionýrská", "Štefánikova čtvrť", "Kartouzská", "Semilasso", "Královo Pole, nádraží", "Řečkovice"] },
  { line: "N95", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Nové sady", "Mendlovo náměstí", "Výstaviště - hlavní vstup", "Pisárky", "Anthropos", "Kamenolom", "Zoologická zahrada"] },
  { line: "N96", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Česká", "Konečného náměstí", "Klusáčkova", "Palackého vrch", "Kolejní", "Technologický park"] },
  { line: "N97", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Úzká", "Životského", "Stránská skála"] },
  { line: "N98", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Malinovského náměstí", "Náměstí 28. října", "Stará osada", "Maloměřický most", "Obřany"] },
  { line: "N99", mode: "bus", profile: "night", stops: ["Hlavní nádraží", "Nové sady", "Křídlovická", "Ústřední hřbitov", "Modřice, smyčka"] },
];

/** Intervaly: [od min, do min (exkl.), interval min]. Časy > 1440 = po půlnoci (styl GTFS). */
export const SCHEDULE_PROFILES: Record<ScheduleProfile, Record<"wd" | "sat" | "sun", [number, number, number][]>> = {
  tram: {
    wd: [[285, 330, 15], [330, 360, 10], [360, 540, 6], [540, 840, 8], [840, 1080, 6], [1080, 1200, 8], [1200, 1381, 15]],
    sat: [[300, 420, 15], [420, 1200, 10], [1200, 1381, 15]],
    sun: [[300, 480, 20], [480, 1200, 12], [1200, 1381, 15]],
  },
  trolleybus: {
    wd: [[300, 360, 12], [360, 540, 8], [540, 840, 10], [840, 1080, 8], [1080, 1381, 15]],
    sat: [[315, 1200, 15], [1200, 1381, 20]],
    sun: [[330, 1200, 20], [1200, 1381, 20]],
  },
  bus: {
    wd: [[300, 360, 15], [360, 1200, 10], [1200, 1381, 20]],
    sat: [[320, 1200, 20], [1200, 1381, 30]],
    sun: [[340, 1381, 30]],
  },
  airport: {
    wd: [[300, 1381, 30]],
    sat: [[300, 1381, 30]],
    sun: [[300, 1381, 30]],
  },
  night: {
    wd: [[1380, 1711, 30]],
    sat: [[1380, 1711, 30]],
    sun: [[1380, 1711, 30]],
  },
};

/** Průměrná cestovní rychlost (km/h) včetně zastavení. */
export const PROFILE_SPEED: Record<ScheduleProfile, number> = {
  tram: 18,
  trolleybus: 19,
  bus: 21,
  airport: 26,
  night: 27,
};
