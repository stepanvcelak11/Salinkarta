/**
 * Záložní data pro „Brno do kapsy“ – použijí se, pokud datové vrstvy data.brno.cz nejsou
 * dostupné nebo nejsou nakonfigurované. Souřadnice a údaje jsou orientační.
 */
import type { Amenity, ParkingLot, ParkingZone } from "../types";

export const FALLBACK_PARKING: ParkingLot[] = [
  { id: "domini-park", name: "Domini Park (Hybešova)", kind: "garage", lat: 49.18932, lon: 16.59722, capacity: 470, free: null, updatedAt: null },
  { id: "jd-parking", name: "JD Parking (Janáčkovo divadlo)", kind: "garage", lat: 49.20028, lon: 16.61202, capacity: 600, free: null, updatedAt: null },
  { id: "pinki-park", name: "Pinki Park (Vlhká)", kind: "garage", lat: 49.19352, lon: 16.62102, capacity: 280, free: null, updatedAt: null },
  { id: "velky-spalicek", name: "Parkovací dům Velký Špalíček", kind: "garage", lat: 49.19358, lon: 16.60942, capacity: 600, free: null, updatedAt: null },
  { id: "panenska", name: "Parkovací dům Panenská", kind: "garage", lat: 49.19302, lon: 16.60372, capacity: 220, free: null, updatedAt: null },
  { id: "pr-ustredni-hrbitov", name: "P+R Ústřední hřbitov", kind: "pr", lat: 49.17582, lon: 16.59502, capacity: 120, free: null, updatedAt: null },
  { id: "pr-lisenska", name: "P+R Líšeňská", kind: "pr", lat: 49.20852, lon: 16.66102, capacity: 210, free: null, updatedAt: null },
  { id: "pr-kp-nadrazi", name: "P+R Královo Pole, nádraží", kind: "pr", lat: 49.23452, lon: 16.59202, capacity: 150, free: null, updatedAt: null },
];

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const WORKDAYS = [1, 2, 3, 4, 5];

/** Hranice zón jsou zjednodušené – pro přesné vymezení použij vrstvu data.brno (BRNO_ZONES_URL). */
export const FALLBACK_ZONES: ParkingZone[] = [
  {
    id: "zone-a",
    code: "A",
    name: "Zóna A – centrum",
    rings: [[
      [16.5992, 49.1988], [16.6036, 49.2006], [16.6094, 49.2009], [16.6152, 49.2001], [16.6208, 49.1958],
      [16.6188, 49.1905], [16.6126, 49.1889], [16.6052, 49.1897], [16.5994, 49.1932], [16.5992, 49.1988],
    ]],
    rules: [{ days: ALL_DAYS, fromMin: 0, toMin: 1440, pricePerHour: 60, maxHours: 2 }],
    note: "Historické jádro – parkování jen pro rezidenty a krátkodobě pro návštěvníky přes ParkSimply/automat.",
  },
  {
    id: "zone-b",
    code: "B",
    name: "Zóna B – okolí centra",
    rings: [[
      [16.5902, 49.2068], [16.6052, 49.2102], [16.6196, 49.2082], [16.6302, 49.2012], [16.6302, 49.1902],
      [16.6206, 49.1838], [16.6052, 49.1832], [16.5902, 49.1868], [16.5852, 49.1962], [16.5902, 49.2068],
    ]],
    rules: [
      { days: WORKDAYS, fromMin: 8 * 60, toMin: 18 * 60, pricePerHour: 40, maxHours: 4 },
      { days: WORKDAYS, fromMin: 18 * 60, toMin: 24 * 60, pricePerHour: 20, maxHours: null },
    ],
    note: "Mimo uvedené časy je stání zdarma. Rezidenti a abonenti s platným oprávněním neplatí.",
  },
  {
    id: "zone-c",
    code: "C",
    name: "Zóna C – rezidentní čtvrti",
    rings: [[
      [16.5752, 49.2182], [16.6002, 49.2262], [16.6252, 49.2202], [16.6452, 49.2052], [16.6452, 49.1852],
      [16.6302, 49.1752], [16.6002, 49.1742], [16.5752, 49.1802], [16.5652, 49.1982], [16.5752, 49.2182],
    ]],
    rules: [{ days: WORKDAYS, fromMin: 8 * 60, toMin: 18 * 60, pricePerHour: 20, maxHours: null }],
    note: "Rezidentní oblast – návštěvníci platí přes ParkSimply nebo automat. Vždy se řiď dopravním značením.",
  },
];

export const FALLBACK_TOILETS: Amenity[] = [
  { id: "wc-hlavak", kind: "toilet", name: "WC Hlavní nádraží (hala)", lat: 49.19052, lon: 16.61282, accessible: true, fee: "15 Kč", openingHours: "denně 4:00–24:00" },
  { id: "wc-svobodak", kind: "toilet", name: "WC náměstí Svobody (podzemní)", lat: 49.19502, lon: 16.60832, accessible: false, fee: "10 Kč", openingHours: "denně 8:00–22:00" },
  { id: "wc-zelnak", kind: "toilet", name: "WC Zelný trh", lat: 49.19222, lon: 16.60862, accessible: true, fee: "10 Kč", openingHours: "Po–So 7:00–19:00" },
  { id: "wc-moravak", kind: "toilet", name: "WC Moravské náměstí", lat: 49.19852, lon: 16.60852, accessible: true, fee: "10 Kč", openingHours: "denně 8:00–20:00" },
  { id: "wc-mendlak", kind: "toilet", name: "WC Mendlovo náměstí", lat: 49.19172, lon: 16.59392, accessible: true, fee: "10 Kč", openingHours: "denně 6:00–22:00" },
  { id: "wc-luzanky", kind: "toilet", name: "WC park Lužánky", lat: 49.20582, lon: 16.60902, accessible: true, fee: "zdarma", openingHours: "denně 8:00–20:00" },
  { id: "wc-spilberk", kind: "toilet", name: "WC Špilberk (park)", lat: 49.19442, lon: 16.59922, accessible: false, fee: "10 Kč", openingHours: "Duben–Říjen 9:00–19:00" },
  { id: "wc-zvonarka", kind: "toilet", name: "WC autobusové nádraží Zvonařka", lat: 49.18702, lon: 16.61842, accessible: true, fee: "10 Kč", openingHours: "denně 5:00–23:00" },
  { id: "wc-kp", kind: "toilet", name: "WC Královo Pole, nádraží", lat: 49.23382, lon: 16.59282, accessible: true, fee: "10 Kč", openingHours: "denně 6:00–20:00" },
];

export const FALLBACK_FOUNTAINS: Amenity[] = [
  { id: "p-svobodak", kind: "fountain", name: "Pítko náměstí Svobody", lat: 49.19532, lon: 16.60792, accessible: true, fee: "zdarma", openingHours: "sezónně duben–říjen" },
  { id: "p-moravak", kind: "fountain", name: "Pítko Moravské náměstí", lat: 49.19902, lon: 16.60902, accessible: true, fee: "zdarma", openingHours: "sezónně duben–říjen" },
  { id: "p-zelnak", kind: "fountain", name: "Pítko Zelný trh", lat: 49.19242, lon: 16.60822, accessible: true, fee: "zdarma", openingHours: "sezónně duben–říjen" },
  { id: "p-jakubak", kind: "fountain", name: "Pítko Jakubské náměstí", lat: 49.19702, lon: 16.60822, accessible: true, fee: "zdarma", openingHours: "sezónně duben–říjen" },
  { id: "p-mendlak", kind: "fountain", name: "Pítko Mendlovo náměstí", lat: 49.19132, lon: 16.59412, accessible: true, fee: "zdarma", openingHours: "sezónně duben–říjen" },
  { id: "p-luzanky", kind: "fountain", name: "Pítko park Lužánky", lat: 49.20532, lon: 16.60982, accessible: true, fee: "zdarma", openingHours: "sezónně duben–říjen" },
  { id: "p-spilberk", kind: "fountain", name: "Pítko Špilberk", lat: 49.19482, lon: 16.60002, accessible: false, fee: "zdarma", openingHours: "sezónně duben–říjen" },
  { id: "p-kravak", kind: "fountain", name: "Pítko Kraví hora", lat: 49.20182, lon: 16.58902, accessible: false, fee: "zdarma", openingHours: "sezónně duben–říjen" },
  { id: "p-malinak", kind: "fountain", name: "Pítko Malinovského náměstí", lat: 49.19632, lon: 16.61392, accessible: true, fee: "zdarma", openingHours: "sezónně duben–říjen" },
];
