/**
 * Dlaždice vlastní mapy ze souboru PMTiles (OpenStreetMap / Protomaps, stejný soubor jako AR Geodet).
 * Server čte soubor po kouskách (HTTP Range) a prohlížeči posílá jednotlivé dlaždice ze stejné
 * domény – bez CORS a bez potíží Safari s Range požadavky na cizí doménu. CDN Vercelu si dlaždice drží.
 */
import { PMTiles, type RangeResponse, type Source } from "pmtiles";

export const PMTILES_SOURCE =
  process.env.MAP_PMTILES_SOURCE || "https://github.com/stepanvcelak11/ar-geodet/releases/download/mapa-data/cz.pmtiles";

class HttpRangeSource implements Source {
  constructor(private url: string) {}
  getKey() {
    return this.url;
  }
  async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(this.url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, redirect: "follow", signal, cache: "no-store" });
        if (res.status !== 206 && res.status !== 200) throw new Error(`PMTiles ${res.status}`);
        const buf = await res.arrayBuffer();
        // server, který Range neumí, by poslal celý soubor – vyřízneme si kousek
        const data = res.status === 200 && buf.byteLength > length ? buf.slice(offset, offset + length) : buf;
        return { data, etag: undefined, cacheControl: undefined, expires: undefined };
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
    throw lastErr;
  }
}

let pm: PMTiles | null = null;
export function pmtiles(): PMTiles {
  pm ??= new PMTiles(new HttpRangeSource(PMTILES_SOURCE));
  return pm;
}
