# BrnoGo 🚋 – osobní asistent pro MHD a pohyb po Brně

Progressive Web App (Next.js 15 App Router + React 19 + TypeScript + Tailwind CSS), optimalizovaná pro
ovládání jednou rukou. Tmavý/světlý režim se řídí systémem.

## Co umí

- **Nejlepší výchozí zastávka** – GPS (nebo simulovaná brněnská poloha), zastávky v okruhu 600 m,
  vážená priorita *šalina ×1,0 · trolejbus ×1,5 · autobus ×1,8*, chůze 4,8 km/h × 1,25.
  Tlačítko **Okolí** přepne na 4 další zastávky.
- **1-Click cíle** (Domů, Práce/Škola, Hlavní nádraží, Nákup) s kontextovým řazením podle denní doby,
  3–4 nejbližší spoje vč. přestupu, linky v barvách DPMB.
- **Stíhám to?** – „Vyraz do X min“ / „Vyraz hned!“ / „Nestihneš“ podle odhadu času na zastávku (chůze + nastavitelná rezerva na cestu z budovy) a zpoždění.
- **Vlastní vektorová mapa** – MapLibre + PMTiles (data OpenStreetMap/Protomaps ze souboru AR Geodetu, dlaždice posílá vlastní /api/tiles s cache na CDN i v telefonu), styl „stavba“
  z AR Geodetu (den/noc podle systému) doladěný pro MHD: tramvajové koleje v barvě šalin, zastávky z GTFS, nástupiště,
  úřady, kultura, nákupy, parky, WC a pítka. Zdroj dat jde změnit proměnnou `MAP_PMTILES_SOURCE`. Každá mapa má přepínač 2D/3D; WC, pítka, parkoviště a dopravní události se ukazují přímo v ní (žádné odkazy na Mapy.cz/Google).
- **Brno ve 3D** – budovy do výšky, terén a vymodelované zastávky (ostrůvek, označník, budka jen tam, kde ji podle
  OpenStreetMap opravdu mají), natočené podle skutečné silnice/koleje.
- **Zpřesnění polohy** – když stojíš, GPS měření se průměrují (váhy 1/σ², vyřazení odlehlých nad 2,5σ, střední chyba
  průměru) a Gaussova pravděpodobnost určí, u které zastávky stojíš („Stojíš tady · jistota 92 %“).
- **Hledání výběrem na mapě** – cíl (i start) se dá vybrat špendlíkem v mapě.
- **Mapka nástupiště** – u každého spoje (i nočního) ukáže, ze kterého nástupiště spoj jede, vč. tvé polohy. S GTFS daty přesná poloha a označení stanoviště, v záložním modelu odhad podle směru jízdy.
- **Poslední rozjezd domů** – noční linky N89–N99 z nejbližší zastávky nebo přes Hlavní nádraží,
  velký odpočet „Vyraz za…“, plus poslední denní spoj.
- **Mikro-počasí** (Open-Meteo) a **banner mimořádností DPMB** jen pro tvé linky.
- **Brno do kapsy**: parkování & rezidentní zóny A/B/C, parkovací domy a P+R s volnými místy, vlastní místa (WC, pítka…) uložená v telefonu, Moje Šalinkarta offline,
  nejbližší WC a pítka s navigací, Šalinkarta (Brno iD) a SMS jízdenky (90206).
- **Hledat spojení** odkudkoliv kamkoliv, teď i na později (datum a čas), s posuvníkem stylu cestování
  *V pohodě / Vyváženě / Spěchám* a realistickými přestupy podle oficiálních časů docházky mezi nástupišti (IDS JMK).
- **Odjezdová tabule** zastávky s nástupišti, **více zastávek u jednoho cíle** (volba cílové zastávky při hledání).
- **Doprava** – nehody, uzavírky a kolony v Brně (Waze for Cities přes data.brno.cz).
- **Upozornění do budoucna** – plánované výluky DPMB na tvých linkách a konec platnosti Šalinkarty.
- **Vlastní místa** (WC, pítka…) s výběrem polohy na mapě a **sdílením přes QR kód / odkaz**.
- **Offline** – service worker kešuje aplikaci, zastávky i naposledy stažené spoje.

## Spuštění lokálně

```bash
npm install
npm run dev          # http://localhost:3000
```

Další příkazy:

```bash
npm test             # unit testy (routování, GTFS parser, priority, „Stíhám to?“, zóny…)
npm run typecheck
npm run data:gtfs    # stáhne a zpracuje GTFS IDS JMK → data/network.gtfs.json
npm run build && npm start   # produkční build (vč. pokusu o stažení GTFS) – service worker běží jen v produkci
```

Na desktopu přepni polohu klepnutím na štítek polohy (nebo v Nastavení → Poloha → Simulace).

## Data

| Oblast | Zdroj | Záloha |
|---|---|---|
| Zastávky, jízdní řády, nástupiště | GTFS IDS JMK (Kordis) zpracované při buildu (`scripts/build-gtfs.ts`) nebo za běhu (`GTFS_RUNTIME=1`) | vestavěný orientační model sítě (`src/lib/data/fallback-network.ts`) |
| Upřesnění polohy zastávek | data.brno.cz (`BRNO_STOPS_URL`) | – |
| Zpoždění | polohy vozidel DPMB (gis.brno.cz, `BRNO_VEHICLES_URL`) | bez zpoždění |
| Mimořádnosti | dpmb.cz (RSS / HTML, `DPMB_DISRUPTIONS_URLS`) | banner se nezobrazí |
| Počasí | api.open-meteo.com | „Počasí nedostupné“ |
| Parkování, zóny, WC, pítka | data.brno.cz ArcGIS/GeoJSON (`BRNO_PARKING_URL`, `BRNO_ZONES_URL`, `BRNO_TOILETS_URL`, `BRNO_FOUNTAINS_URL`) | orientační seznamy v `src/lib/data/fallback-places.ts` |

Všechny externí požadavky jdou přes API routes (`src/app/api/*`) – žádné CORS problémy, paměťová cache
s „stale-if-error“ a CDN hlavičky `s-maxage`. Konfigurace viz `.env.example`. Záložní data jsou v UI
vždy označená jako orientační.

## Nasazení zdarma na Vercel

1. Pushni repozitář na GitHub.
2. Na [vercel.com](https://vercel.com) → **Add New… → Project** → importuj repozitář (framework Next.js se rozpozná sám).
3. Volitelně doplň proměnné z `.env.example` (Settings → Environment Variables), např. URL vrstev data.brno.cz.
4. **Deploy.** Build příkaz `npm run build` nejdřív stáhne GTFS IDS JMK a zapeče ho do nasazení;
   když se to nepovede, aplikace jede se záložním modelem. Pro čerstvá data stačí občas udělat redeploy
   (např. Deploy Hook spouštěný jednou denně).
5. Otevři URL v mobilu:
   - **Android / Chrome:** menu ⋮ → *Přidat na plochu / Instalovat aplikaci*,
   - **iPhone / Safari:** Sdílet → *Přidat na plochu*.

Aplikace pak běží jako samostatná PWA (standalone) s vlastní ikonou.
