import { describe, expect, it } from "vitest";
import { normName, stopScore } from "@/lib/stopSearch";
import data from "../data/network.gtfs.json";

const names = (data as { stops: { name: string }[] }).stops.map((s) => s.name);
const top = (q: string) =>
  names
    .map((n) => ({ n, s: stopScore(n, normName(q)) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || a.n.localeCompare(b.n, "cs"))
    .slice(0, 5)
    .map((r) => r.n);

describe("hledání zastávek", () => {
  it("bez diakritiky a od začátku", () => {
    expect(top("ceska")[0]).toBe("Česká");
  });
  it("po slovech", () => {
    expect(top("mor nam")).toContain("Moravské náměstí");
    expect(top("hl nadr")).toContain("Hlavní nádraží");
  });
  it("s překlepem", () => {
    expect(top("hlvani nadrazi")).toContain("Hlavní nádraží");
    expect(top("kralovo ploe")).toContain("Královo Pole, nádraží");
    expect(top("mendlovo namesit")).toContain("Mendlovo náměstí");
  });
  it("přesná shoda má přednost před překlepem", () => {
    expect(stopScore("Česká", "ceska")).toBeGreaterThan(stopScore("Česká", "ceksa"));
    expect(stopScore("Semilasso", "xyzq")).toBe(0);
  });
});

describe("přezdívky zastávek", () => {
  it("hlavák, Moravák a Mendlák najdou oficiální název", async () => {
    const { stopScore, normName } = await import("@/lib/stopSearch");
    expect(stopScore("Hlavní nádraží", normName("hlavák"))).toBe(5);
    expect(stopScore("Moravské náměstí", normName("Moravák"))).toBe(5);
    expect(stopScore("Mendlovo náměstí", normName("mendlák"))).toBe(5);
    expect(stopScore("Česká", normName("hlavák"))).toBe(0);
  });
});

describe("přezdívka nepřebije skutečnou zastávku", () => {
  it("„zvonarka“ najde Zvonařku i ÚAN Zvonařka", () => {
    expect(stopScore("Zvonařka", normName("zvonarka"))).toBe(5);
    expect(stopScore("ÚAN Zvonařka", normName("zvonarka"))).toBe(5);
    expect(stopScore("Hlavní", normName("hlavni"))).toBe(5);
  });
});
