import { describe, expect, it } from "vitest";
import { FALLBACK_ZONES } from "@/lib/data/fallback-places";
import { findZone, zoneStatus } from "@/lib/zones";

describe("rezidentní zóny", () => {
  it("náměstí Svobody je v zóně A", () => {
    expect(findZone({ lat: 49.19512, lon: 16.60822 }, FALLBACK_ZONES)?.code).toBe("A");
  });
  it("Řečkovice jsou mimo zónu", () => {
    expect(findZone({ lat: 49.2495, lon: 16.5835 }, FALLBACK_ZONES)).toBeNull();
  });
  it("zóna B v neděli zdarma, placeno od pondělí 8:00", () => {
    const b = FALLBACK_ZONES.find((z) => z.code === "B")!;
    const st = zoneStatus(b, Date.UTC(2026, 11, 6, 11, 0)); // neděle 12:00
    expect(st.paid).toBe(false);
    expect(st.nextPaid).toBe("zítra od 8:00");
    expect(zoneStatus(b, Date.UTC(2026, 11, 7, 9, 0)).paid).toBe(true); // pondělí 10:00
  });
});
