# Data

`network.gtfs.json` (verzovaný snapshot jako záloha) vzniká skriptem `npm run data:gtfs` (spouští se i automaticky v `npm run build`)
z GTFS feedu IDS JMK (Kordis). Soubor není verzovaný – pokud chybí, aplikace použije záložní model sítě
ze `src/lib/data/fallback-network.ts`.
