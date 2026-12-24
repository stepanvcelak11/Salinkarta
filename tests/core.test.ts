import { describe, expect, it } from "vitest";
import { catchVerdict } from "@/lib/catch";
import { haversine, pointInPolygon, walkMinutes } from "@/lib/geo";
import { rankStops, DEFAULT_WEIGHTS } from "@/lib/scoring";
import { DEFAULT_SETTINGS, parseSettings } from "@/lib/settings";
import { dayTypeFor, pragueMidnight, pragueMinutes, isCzechHoliday } from "@/lib/time";
import { orderDestinations } from "@/lib/timeContext";
import { extractLines, parseDisruptions } from "@/lib/disruptionParser";
import type { Stop } from "@/lib/types";

describe("geo", () => {
  it("haversine Hlavní nádraží → Česká ≈ 1 km", () => {
    const d = haversine({ lat: 49.19072, lon: 16.61255 }, { lat: 49.19868, lon: 16.60512 });
    expect(d).toBeGreaterThan(950);
    expect(d).toBeLessThan(1100);
  });
  it("chůze 4,8 km/h × 1,25: 400 m ≈ 6,25 min", () => {
    expect(walkMinutes(400)).toBeCloseTo(6.25, 2);
  });
  it("bod v polygonu", () => {
    const ring: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    expect(pointInPolygon({ lat: 5, lon: 5 }, [ring])).toBe(true);
    expect(pointInPolygon({ lat: 15, lon: 5 }, [ring])).toBe(false);
  });
});

describe("vážená priorita zastávek", () => {
  const base = { lat: 49.2, lon: 16.6 };
  const mk = (id: string, dLatM: number, modes: Stop["modes"]): Stop => ({ id, name: id, lat: base.lat + dLatM / 111_320, lon: base.lon, modes, lines: [] });
  it("šalina ve 300 m vyhraje nad autobusem ve 200 m", () => {
    const ranked = rankStops([mk("bus", 200, ["bus"]), mk("tram", 300, ["tram", "bus"])], base, { radiusM: 600, weights: DEFAULT_WEIGHTS, walkSpeedKmh: 4.8, detour: 1.25 });
    expect(ranked[0].stop.id).toBe("tram");
  });
  it("trolejbus 1,5× a autobus 1,8×", () => {
    const ranked = rankStops([mk("bus", 100, ["bus"]), mk("trol", 115, ["trolleybus"])], base, { radiusM: 600, weights: DEFAULT_WEIGHTS, walkSpeedKmh: 4.8, detour: 1.25 });
    expect(ranked[0].stop.id).toBe("trol"); // trolejbus 115 × 1,5 = 172,5 < autobus 100 × 1,8 = 180
  });
  it("mimo okruh se nezapočítá", () => {
    expect(rankStops([mk("far", 900, ["tram"])], base, { radiusM: 600, weights: DEFAULT_WEIGHTS, walkSpeedKmh: 4.8, detour: 1.25 })).toHaveLength(0);
  });
});

describe("Stíhám to?", () => {
  const now = 1_000_000_000_000;
  it("zelená při rezervě ≥ 2 min", () => {
    const v = catchVerdict(now + 10 * 60_000, null, 5, now);
    expect(v.status).toBe("relaxed");
    expect(v.label).toBe("Vyraz do 5 min");
  });
  it("oranžová při rezervě 0–2 min", () => {
    const v = catchVerdict(now + 6 * 60_000, null, 5, now);
    expect(v.status).toBe("hurry");
    expect(v.label).toBe("Vyraz hned!");
  });
  it("zpoždění pomůže stihnout", () => {
    expect(catchVerdict(now + 4 * 60_000, 2, 5, now).status).toBe("hurry");
  });
  it("nestíháš", () => {
    expect(catchVerdict(now + 3 * 60_000, null, 5, now).status).toBe("missed");
  });
  it("chybí minuta → jen poklusem", () => {
    expect(catchVerdict(now + 4 * 60_000, null, 5, now).status).toBe("run");
  });
  it("verdikt sedí se zobrazenými minutami (za 7 min, chůze ~8 min)", () => {
    // 7,4 min do odjezdu se ukáže jako „za 7 min“, chůze 7,6 min jako „~8 min“ → poklusem, ne „Vyraz hned“
    expect(catchVerdict(now + 7.4 * 60_000, null, 7.6, now).status).toBe("run");
    // 7,6 min → „za 8 min“, chůze 7,6 → „~8 min“ → vyraz hned
    expect(catchVerdict(now + 7.6 * 60_000, null, 7.6, now).status).toBe("hurry");
  });
});

describe("Stíhám to? – stojím na zastávce", () => {
  const now = Date.UTC(2026, 0, 1, 12);
  it("vůz právě odjíždí nebo měl odjet před minutou → naskoč", () => {
    expect(catchVerdict(now, null, 0.5, now)).toMatchObject({ status: "run", label: "Odjíždí – naskoč!" });
    expect(catchVerdict(now - 60_000, null, 1, now).status).toBe("run");
  });
  it("čekám na zastávce → žádné „vyraz“, jen kdy to přijede", () => {
    expect(catchVerdict(now + 60_000, null, 0, now)).toMatchObject({ status: "run", label: "Za minutu je tu" });
    expect(catchVerdict(now + 6 * 60_000, null, 0, now)).toMatchObject({ status: "relaxed", label: "Je tu za 6 min" });
    expect(catchVerdict(now + 2.5 * 60_000, 1, 0, now).label).toBe("Je tu za 4 min");
  });
  it("dávno odjetý nebo daleko → nestihneš", () => {
    expect(catchVerdict(now - 3 * 60_000, null, 1, now).status).toBe("missed");
    expect(catchVerdict(now - 60_000, null, 4, now).status).toBe("missed");
  });
});

describe("čas", () => {
  it("pražské minuty v zimě (UTC+1)", () => {
    expect(pragueMinutes(Date.UTC(2026, 0, 15, 7, 30))).toBe(8 * 60 + 30);
  });
  it("pražské minuty v létě (UTC+2)", () => {
    expect(pragueMinutes(Date.UTC(2026, 6, 15, 7, 30))).toBe(9 * 60 + 30);
  });
  it("půlnoc", () => {
    const m = pragueMidnight(Date.UTC(2026, 6, 15, 7, 30));
    expect(m).toBe(Date.UTC(2026, 6, 14, 22, 0));
  });
  it("svátky a typ dne", () => {
    expect(isCzechHoliday(2026, 4, 6)).toBe(true); // Velikonoční pondělí 2026
    expect(dayTypeFor(Date.UTC(2026, 11, 25, 10))).toBe("sun");
    expect(dayTypeFor(Date.UTC(2026, 11, 2, 10))).toBe("wd");
    expect(dayTypeFor(Date.UTC(2026, 11, 5, 10))).toBe("sat");
  });
});

describe("kontextové řazení cílů", () => {
  const ds = DEFAULT_SETTINGS.destinations;
  it("ráno první Práce", () => expect(orderDestinations(ds, 7 * 60)[0].role).toBe("work"));
  it("odpoledne první Domů", () => expect(orderDestinations(ds, 17 * 60)[0].role).toBe("home"));
  it("v poledne podle priority", () => expect(orderDestinations(ds, 12 * 60).map((d) => d.id)).toEqual(ds.map((d) => d.id)));
});

describe("nastavení", () => {
  it("poškozený JSON → výchozí", () => expect(parseSettings("{oops")).toEqual(DEFAULT_SETTINGS));
  it("validní nastavení projde", () => expect(parseSettings(JSON.stringify(DEFAULT_SETTINGS))).toEqual(DEFAULT_SETTINGS));
});

describe("mimořádnosti", () => {
  it("vytáhne linky", () => {
    expect(extractLines("Výluka linky 1, 4 a N89 v ulici Husova, šaliny 9/10 odkloněny")).toEqual(["1", "4", "9", "10", "N89"]);
  });
  it("RSS", () => {
    const rss = `<?xml version="1.0"?><rss><channel><item><title>Omezení linky 12</title><description><![CDATA[<p>Od 1. 12. 2026 do 31. 12. 2099 jezdí linka 12 odklonem.</p>]]></description><link>https://www.dpmb.cz/x</link></item><item><title>Stará výluka linky 3</title><description>do 1. 1. 2020</description></item></channel></rss>`;
    const items = parseDisruptions(rss, "https://www.dpmb.cz/rss", new Date(Date.UTC(2026, 11, 1)));
    expect(items).toHaveLength(1);
    expect(items[0].lines).toEqual(["12"]);
    expect(items[0].url).toBe("https://www.dpmb.cz/x");
  });
});

describe("DPMB – změny v dopravě (HTML)", () => {
  it("načte strukturované výluky s linkami", async () => {
    const { readFileSync } = await import("node:fs");
    const html = readFileSync(new URL("./fixtures/dpmb-zmeny.html", import.meta.url), "utf8");
    const all = parseDisruptions(html, "https://www.dpmb.cz/zmeny-v-doprave", new Date(Date.UTC(2026, 11, 1, 14, 0)));
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((d) => d.title.length > 0)).toBe(true);
    expect(all.some((d) => d.lines.length > 0)).toBe(true);
    expect(all[0].url).toMatch(/^https:\/\/www\.dpmb\.cz\//);
    // v daleké budoucnosti jsou všechny výluky s koncem platnosti již neaktivní
    const future = parseDisruptions(html, "https://www.dpmb.cz/zmeny-v-doprave", new Date(Date.UTC(2099, 0, 1)));
    expect(future.length).toBeLessThan(all.length);
    expect(all.every((d) => d.upcoming === false || (d.startsAt && Date.parse(d.startsAt) > Date.UTC(2026, 11, 1, 14, 0)))).toBe(true);
  });
});

describe("sdílení míst", () => {
  it("zakóduje a dekóduje místa vč. diakritiky", async () => {
    const { encodePlaces, decodePlaces, extractCode, shareUrl } = await import("@/lib/share");
    const places = [
      { id: "a", kind: "toilet" as const, name: "WC v kavárně Spolek", lat: 49.1956789, lon: 16.6081234, accessible: true, fee: "pro hosty", openingHours: "8–22", note: "heslo na účtence" },
      { id: "b", kind: "fountain" as const, name: "Pítko Žluťoučký kůň", lat: 49.2, lon: 16.6, accessible: null, fee: null, openingHours: null },
    ];
    const url = shareUrl("https://salinkarta.vercel.app", places);
    const decoded = decodePlaces(extractCode(url)!)!;
    expect(decoded).toHaveLength(2);
    expect(decoded[0]).toMatchObject({ kind: "toilet", name: "WC v kavárně Spolek", lat: 49.19568, accessible: true, note: "heslo na účtence" });
    expect(decoded[1]).toMatchObject({ kind: "fountain", name: "Pítko Žluťoučký kůň", accessible: null });
    expect(decodePlaces("nesmysl")).toBeNull();
    expect(encodePlaces(places).length).toBeLessThan(400);
  });
});

describe("poznámka o svátečním provozu", () => {
  it("Štědrý den, svátek, běžný den", async () => {
    const { serviceNote } = await import("@/lib/time");
    expect(serviceNote(Date.UTC(2026, 11, 24, 10))).toMatch(/Štědrý den/);
    expect(serviceNote(Date.UTC(2026, 11, 25, 10))).toMatch(/nedělního/);
    expect(serviceNote(Date.UTC(2027, 2, 29, 10))).toMatch(/nedělního/); // Velikonoční pondělí 2027
    expect(serviceNote(Date.UTC(2026, 11, 22, 10))).toBeNull();
  });
});
