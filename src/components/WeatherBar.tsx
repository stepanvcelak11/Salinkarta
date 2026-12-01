"use client";

import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Moon, Sun, Umbrella, Wind } from "lucide-react";
import type { Weather } from "@/lib/types";

function WeatherIcon({ code, isDay, className }: { code: number; isDay: boolean; className?: string }) {
  if (code === 0) return isDay ? <Sun className={className} /> : <Moon className={className} />;
  if (code <= 2) return <CloudSun className={className} />;
  if (code === 3) return <Cloud className={className} />;
  if (code === 45 || code === 48) return <CloudFog className={className} />;
  if (code >= 51 && code <= 57) return <CloudDrizzle className={className} />;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return <CloudRain className={className} />;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return <CloudSnow className={className} />;
  if (code >= 95) return <CloudLightning className={className} />;
  return <Cloud className={className} />;
}

export function describeWeather(code: number): string {
  if (code === 0) return "Jasno";
  if (code <= 2) return "Polojasno";
  if (code === 3) return "Zataženo";
  if (code === 45 || code === 48) return "Mlha";
  if (code >= 51 && code <= 57) return "Mrholení";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "Déšť";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "Sněžení";
  if (code >= 95) return "Bouřky";
  return "Oblačno";
}

const fmt = (n: number, d = 0) => n.toFixed(d).replace(".", ",");

/** Kompaktní jednořádkové mikro-počasí pro polohu zastávky. */
export function WeatherBar({ weather, error, loading }: { weather: Weather | null; error: string | null; loading: boolean }) {
  if (!weather) {
    return (
      <div className="flex h-9 items-center gap-2 text-sm text-muted" aria-live="polite">
        <Cloud className="h-4 w-4" />
        {loading ? "Načítám počasí…" : error ? "Počasí nedostupné" : "Počasí po zjištění polohy"}
      </div>
    );
  }
  const rainy = weather.precipitationMm >= 0.1 || (weather.precipitationProbability ?? 0) >= 50;
  return (
    <div className="flex h-9 items-center gap-3 overflow-x-auto whitespace-nowrap text-sm" aria-label={`Počasí: ${describeWeather(weather.weatherCode)}`}>
      <span className="flex items-center gap-1.5 font-semibold">
        <WeatherIcon code={weather.weatherCode} isDay={weather.isDay} className="h-5 w-5" />
        {fmt(weather.temperatureC)} °C
      </span>
      <span className={`flex items-center gap-1 ${rainy ? "font-semibold text-bus" : "text-muted"}`} title="Srážky v nejbližší hodině">
        <Umbrella className="h-4 w-4" />
        {fmt(weather.precipitationMm, 1)} mm
        {weather.precipitationProbability !== null && <span className="text-muted"> · {Math.round(weather.precipitationProbability)} %</span>}
      </span>
      <span className="flex items-center gap-1 text-muted" title="Vítr">
        <Wind className="h-4 w-4" />
        {fmt(weather.windMs)} m/s
      </span>
    </div>
  );
}
