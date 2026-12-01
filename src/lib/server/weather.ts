import "server-only";
import { z } from "zod";
import type { Weather } from "../types";
import { cached, fetchJson } from "./cache";

const schema = z.object({
  current: z.object({
    temperature_2m: z.number(),
    precipitation: z.number().nullable().optional(),
    wind_speed_10m: z.number(),
    weather_code: z.number(),
    is_day: z.number(),
  }),
  hourly: z
    .object({
      time: z.array(z.string()),
      precipitation: z.array(z.number().nullable()),
      precipitation_probability: z.array(z.number().nullable()).optional(),
    })
    .optional(),
});

/** Mikro-počasí z Open-Meteo pro přesnou polohu (zaokrouhleno na ~1 km kvůli cache). */
export async function getWeather(lat: number, lon: number): Promise<Weather> {
  const rlat = Math.round(lat * 100) / 100;
  const rlon = Math.round(lon * 100) / 100;
  return cached(`weather:${rlat},${rlon}`, 10 * 60_000, async () => {
    const params = new URLSearchParams({
      latitude: String(rlat),
      longitude: String(rlon),
      current: "temperature_2m,precipitation,wind_speed_10m,weather_code,is_day",
      hourly: "precipitation,precipitation_probability",
      forecast_hours: "2",
      wind_speed_unit: "ms",
      timezone: "Europe/Prague",
    });
    const json = await fetchJson(`https://api.open-meteo.com/v1/forecast?${params}`, 6000);
    const data = schema.parse(json);
    // nejbližší hodina = první hodinová hodnota
    const precipNextHour = data.hourly?.precipitation?.[0] ?? data.current.precipitation ?? 0;
    const prob = data.hourly?.precipitation_probability?.[0] ?? null;
    return {
      temperatureC: data.current.temperature_2m,
      precipitationMm: Math.max(0, precipNextHour ?? 0),
      precipitationProbability: prob,
      windMs: data.current.wind_speed_10m,
      weatherCode: data.current.weather_code,
      isDay: data.current.is_day === 1,
      fetchedAt: new Date().toISOString(),
    };
  });
}
