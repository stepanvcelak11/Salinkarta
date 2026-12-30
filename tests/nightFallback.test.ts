import { describe, expect, it } from "vitest";
import data from "../data/network.gtfs.json";
import { indexNetwork } from "@/lib/network/router";
import { connectionsQuery, departuresQuery, runConnections, runDepartures } from "@/lib/network/queries";

const idx = indexNetwork(data as never);
// út 29. 12. 2026 → noc na st 30. 12., 1:00 Praha (= 0:00 UTC)
const night = Date.UTC(2026, 11, 30, 0, 0);
const ceska = (data as { stops: { id: string; lat: number; lon: number }[] }).stops.find((s) => s.id === "ceska")!;

describe("noc bez spojů", () => {
  it("hledání spojů nabídne první ranní spoje s poznámkou", () => {
    const q = connectionsQuery.parse({ from: "kobylnice-na-rybniku", toLat: String(ceska.lat), toLon: String(ceska.lon), at: String(night) });
    const r = runConnections(idx, q, night)!;
    expect(r.connections.length).toBeGreaterThan(0);
    expect(r.connections[0].departure).toBeGreaterThan(night + 2 * 3600e3);
    expect(r.message).toMatch(/^Teď nic nejede – první spoj odjíždí v \d/);
  });

  it("odjezdová tabule ukáže nejbližší ranní odjezdy, ne prázdno", () => {
    const r = runDepartures(idx, departuresQuery.parse({ stop: "kobylnice-na-rybniku" }), night)!;
    expect(r.departures.length).toBeGreaterThan(0);
    expect(r.departures[0].departure).toBeGreaterThan(night + 90 * 60_000);
  });

  it("ve dne poznámka není", () => {
    const day = Date.UTC(2026, 11, 29, 9, 0);
    const q = connectionsQuery.parse({ from: "kobylnice-na-rybniku", toLat: String(ceska.lat), toLon: String(ceska.lon), at: String(day) });
    const r = runConnections(idx, q, day)!;
    expect(r.connections.length).toBeGreaterThan(0);
    expect(r.message).toBeUndefined();
  });
});

describe("Být tam do", () => {
  it("spoje dorazí včas a první má nejpozdější odjezd", () => {
    const arriveBy = Date.UTC(2026, 11, 29, 11, 0); // 12:00 Praha
    const q = connectionsQuery.parse({ from: "kralovo-pole-nadrazi", toLat: String(ceska.lat), toLon: String(ceska.lon), arriveBy: String(arriveBy), at: String(arriveBy - 3 * 3600e3) });
    const r = runConnections(idx, q, arriveBy - 3 * 3600e3)!;
    expect(r.connections.length).toBeGreaterThan(0);
    for (const c of r.connections) expect(c.arrival).toBeLessThanOrEqual(arriveBy);
    // nejpozdější odjezd nejdřív – a nečeká se v cíli půl hodiny
    expect(r.connections[0].departure).toBe(Math.max(...r.connections.map((c) => c.departure)));
    expect(arriveBy - r.connections[0].arrival).toBeLessThan(15 * 60_000);
  });
});
