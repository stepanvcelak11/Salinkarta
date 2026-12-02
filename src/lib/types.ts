/** Sdílené typy mezi klientem a serverem. */

export type Mode = "tram" | "trolleybus" | "bus";

export interface LatLon {
  lat: number;
  lon: number;
}

/** Zastávka (sloučená stanoviště se stejným názvem). */
export interface Stop extends LatLon {
  id: string;
  name: string;
  modes: Mode[];
  lines: string[];
  /** čísla zastávky v systému KORDIS (pro párování živých poloh vozů) */
  u?: number[];
}

/** Nástupiště (stanoviště) zastávky. */
export interface Platform extends LatLon {
  /** označení nástupiště (např. „A“, „2“), pokud ho zdroj uvádí */
  code: string | null;
  /** poloha je jen odhadnutá (záložní model) */
  approximate: boolean;
}

export type DataSource = "gtfs" | "fallback";

export interface StopsResponse {
  source: DataSource;
  generatedAt: string;
  stops: Stop[];
  /** linka -> typ dopravy */
  lineModes: Record<string, Mode>;
}

export interface Leg {
  line: string;
  mode: Mode;
  night: boolean;
  headsign: string;
  fromStopId: string;
  fromStopName: string;
  toStopId: string;
  toStopName: string;
  /** epoch ms – plánovaný odjezd */
  departure: number;
  /** epoch ms – plánovaný příjezd */
  arrival: number;
  /** zpoždění v minutách (odhad z polohy vozů), null = neznámé */
  delayMin: number | null;
  stopsCount: number;
  /** nástupiště, ze kterého spoj odjíždí */
  fromPlatform: Platform | null;
  /** jen u navazujícího spoje: odhad docházky mezi nástupišti při přestupu (min) */
  transferWalkMin?: number;
  /** vzdálenost mezi nástupišti při přestupu (m), pokud je známá */
  transferDistanceM?: number | null;
  /** čas docházky je oficiální údaj IDS JMK (transfers.txt) */
  transferOfficial?: boolean;
  /** zastávky na trase úseku vč. nástupní a výstupní (pro detail a mapu) */
  path?: { name: string; lat: number; lon: number; time: number }[];
  /** vzor trasy a pozice nástupu v něm (pro párování živé polohy vozu) */
  patternId?: string;
  fromPos?: number;
  /** vůz, který tento úsek pojede – živě z polohy vozů */
  vehicle?: LiveVehicle | null;
}

/** Konkrétní vůz na cestě k nástupní zastávce. */
export interface LiveVehicle {
  id: number;
  lat: number;
  lon: number;
  bearing: number;
  delayMin: number;
  /** kolik zastávek před nástupní zastávkou je (0 = už je u ní) */
  stopsAway: number;
  /** poslední zastávka, kterou projel */
  lastStopName: string;
  lowFloor: boolean;
  /** odhad příjezdu na nástupní zastávku (epoch ms) */
  etaMs: number;
  /** čas poslední polohy (epoch ms) */
  updated: number;
}

export interface Connection {
  id: string;
  legs: Leg[];
  /** pěší přesun z výstupní zastávky do cíle v minutách */
  walkToTargetMin: number;
  /** epoch ms – odjezd z výchozí zastávky (plán) */
  departure: number;
  /** epoch ms – odhad příchodu do cíle */
  arrival: number;
  transfers: number;
  /** spoj začíná na jiné (okolní) zastávce – chůze k ní v minutách */
  originWalkMin?: number;
}

export interface ConnectionsResponse {
  source: DataSource;
  now: number;
  fromStop: Stop | null;
  /** pokud je cíl v docházkové vzdálenosti od zastávky */
  walkOnlyMin: number | null;
  connections: Connection[];
  message?: string;
}

export interface NightOption {
  id: string;
  /** zastávka, kde uživatel nastoupí do noční linky */
  boardStop: Stop;
  /** jak se uživatel na nástupní zastávku dostane */
  access:
    | { kind: "walk"; distanceM: number; minutes: number }
    | { kind: "transit"; connection: Connection; walkToOriginM: number };
  /** epoch ms – kdy nejpozději vyrazit */
  leaveBy: number;
  nightLeg: Leg;
  walkToTargetMin: number;
  arrival: number;
}

export interface NightResponse {
  source: DataSource;
  now: number;
  options: NightOption[];
  lastDayConnection: Connection | null;
  message?: string;
}

export interface Weather {
  temperatureC: number;
  precipitationMm: number;
  precipitationProbability: number | null;
  windMs: number;
  weatherCode: number;
  isDay: boolean;
  fetchedAt: string;
}

export interface Disruption {
  id: string;
  title: string;
  description: string;
  lines: string[];
  url: string | null;
  validFrom: string | null;
  validTo: string | null;
  /** ISO začátek / konec platnosti, pokud je zdroj uvádí strukturovaně */
  startsAt?: string | null;
  endsAt?: string | null;
  /** plánovaná – teprve začne */
  upcoming?: boolean;
}

export interface DisruptionsResponse {
  source: "dpmb" | "unavailable";
  fetchedAt: string;
  items: Disruption[];
}

export interface ParkingLot extends LatLon {
  id: string;
  name: string;
  kind: "garage" | "pr";
  capacity: number | null;
  free: number | null;
  updatedAt: string | null;
  note?: string;
}

export interface ParkingResponse {
  source: "data.brno" | "fallback";
  lots: ParkingLot[];
}

export interface ZoneRule {
  /** 0 = neděle … 6 = sobota */
  days: number[];
  fromMin: number;
  toMin: number;
  pricePerHour: number;
  maxHours: number | null;
}

export interface ParkingZone {
  id: string;
  name: string;
  code: string;
  /** Polygon(y) jako pole prstenců [lon, lat] */
  rings: [number, number][][];
  rules: ZoneRule[];
  note: string;
}

export interface ZonesResponse {
  source: "data.brno" | "fallback";
  zones: ParkingZone[];
}

export interface Amenity extends LatLon {
  id: string;
  kind: "toilet" | "fountain" | "other";
  /** místo přidané uživatelem (uložené jen v zařízení) */
  custom?: boolean;
  name: string;
  accessible: boolean | null;
  fee: string | null;
  openingHours: string | null;
  note?: string;
}

export interface AmenitiesResponse {
  source: "data.brno" | "fallback" | "mixed";
  items: Amenity[];
}

export interface DeparturesResponse {
  source: DataSource;
  now: number;
  stop: Stop;
  departures: {
    id: string;
    line: string;
    mode: Mode;
    night: boolean;
    headsign: string;
    departure: number;
    platform: Platform | null;
  }[];
}

export interface TrafficAlert extends LatLon {
  id: string;
  kind: "accident" | "closure" | "hazard";
  label: string;
  street: string | null;
  reportedAt: number;
  reliability: number | null;
}

export interface TrafficJam extends LatLon {
  id: string;
  street: string | null;
  towards: string | null;
  /** 1–5 (5 = stojí) */
  level: number;
  delayMin: number;
  lengthM: number;
  speedKmh: number;
  reportedAt: number;
  /** tvar kolony [lat, lon] ve směru jízdy */
  line?: [number, number][];
}

export interface TrafficResponse {
  source: "data.brno";
  fetchedAt: string;
  alerts: TrafficAlert[];
  jams: TrafficJam[];
}
