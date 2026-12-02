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
export function WeatherBar({ weather, error, loading, compact = false }: { weather: Weather | null; error: string | null; loading: boolean; compact?: boolean }) {
  if (!weather) {
    if (compact)
      return (
        <span className="flex items-center gap-1 whitespace-nowrap px-1.5 text-[11px] text-muted" aria-live="polite">
          <Cloud className="h-3 w-3" /> {loading ? "…" : "–"}
        </span>
      );
    return (
      <div className="flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
        <Cloud className="h-3.5 w-3.5" />
        {loading ? "Načítám počasí…" : error ? "Počasí nedostupné" : "Počasí po zjištění polohy"}
      </div>
    );
  }
  const rainy = weather.precipitationMm >= 0.1 || (weather.precipitationProbability ?? 0) >= 50;
  if (compact) {
    // přes mapu: jen to podstatné, malé – vejde se do jednoho řádku s tlačítky mapy
    const ic = "h-3 w-3";
    const prob = weather.precipitationProbability;
    return (
      <div className="flex items-center gap-2 whitespace-nowrap px-1.5 text-[11px] font-bold" aria-label={`Počasí: ${describeWeather(weather.weatherCode)}, ${fmt(weather.temperatureC)} °C`}>
        <span className="flex items-center gap-0.5 text-ink">
          <WeatherIcon code={weather.weatherCode} isDay={weather.isDay} className={ic} />
          {fmt(weather.temperatureC)}°
        </span>
        <span className={`flex items-center gap-0.5 ${rainy ? "text-bus" : "text-muted"}`} title="Srážky v nejbližší hodině">
          <Umbrella className={ic} />
          {weather.precipitationMm >= 0.1 ? `${fmt(weather.precipitationMm, 1)} mm` : prob !== null ? `${Math.round(prob)} %` : "0 mm"}
        </span>
        <span className="flex items-center gap-0.5 text-muted" title="Vítr">
          <Wind className={ic} />
          {fmt(weather.windMs)} m/s
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap text-xs font-semibold" aria-label={`Počasí: ${describeWeather(weather.weatherCode)}`}>
      <span className="chip bg-card-2 text-ink">
        <WeatherIcon code={weather.weatherCode} isDay={weather.isDay} className="h-3.5 w-3.5" />
        {fmt(weather.temperatureC)} °C
      </span>
      <span className={`chip ${rainy ? "bg-bus/15 text-bus" : "bg-card-2 text-muted"}`} title="Srážky v nejbližší hodině">
        <Umbrella className="h-3.5 w-3.5" />
        {fmt(weather.precipitationMm, 1)} mm{weather.precipitationProbability !== null ? ` · ${Math.round(weather.precipitationProbability)} %` : ""}
      </span>
      <span className="chip bg-card-2 text-muted" title="Vítr">
        <Wind className="h-3.5 w-3.5" />
        {fmt(weather.windMs)} m/s
      </span>
    </div>
  );
}
