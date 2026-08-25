'use client';

import { useEffect, useState } from 'react';
import type { ElementType } from 'react';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  RefreshCw,
  Sun,
  Wind,
} from 'lucide-react';

// WMO weather interpretation codes (https://open-meteo.com/en/docs), mapped to
// a simple icon + French label — good enough for a demo widget, not meant to
// cover every nuance of the spec.
const WEATHER_CODES: Record<number, { label: string; Icon: ElementType }> = {
  0: { label: 'Ciel dégagé', Icon: Sun },
  1: { label: 'Plutôt dégagé', Icon: CloudSun },
  2: { label: 'Partiellement nuageux', Icon: CloudSun },
  3: { label: 'Couvert', Icon: Cloud },
  45: { label: 'Brouillard', Icon: CloudFog },
  48: { label: 'Brouillard givrant', Icon: CloudFog },
  51: { label: 'Bruine légère', Icon: CloudDrizzle },
  53: { label: 'Bruine', Icon: CloudDrizzle },
  55: { label: 'Bruine dense', Icon: CloudDrizzle },
  56: { label: 'Bruine verglaçante', Icon: CloudDrizzle },
  57: { label: 'Bruine verglaçante dense', Icon: CloudDrizzle },
  61: { label: 'Pluie légère', Icon: CloudRain },
  63: { label: 'Pluie', Icon: CloudRain },
  65: { label: 'Pluie forte', Icon: CloudRain },
  66: { label: 'Pluie verglaçante', Icon: CloudRain },
  67: { label: 'Pluie verglaçante forte', Icon: CloudRain },
  71: { label: 'Neige légère', Icon: CloudSnow },
  73: { label: 'Neige', Icon: CloudSnow },
  75: { label: 'Neige forte', Icon: CloudSnow },
  77: { label: 'Grains de neige', Icon: CloudSnow },
  80: { label: 'Averses légères', Icon: CloudRain },
  81: { label: 'Averses', Icon: CloudRain },
  82: { label: 'Averses violentes', Icon: CloudRain },
  85: { label: 'Averses de neige', Icon: CloudSnow },
  86: { label: 'Averses de neige fortes', Icon: CloudSnow },
  95: { label: 'Orage', Icon: CloudLightning },
  96: { label: 'Orage avec grêle', Icon: CloudLightning },
  99: { label: 'Orage violent avec grêle', Icon: CloudLightning },
};

function getWeatherCondition(code: number) {
  return WEATHER_CODES[code] ?? { label: 'Conditions inconnues', Icon: Cloud };
}

type DailyForecast = {
  date: string;
  code: number;
  tempMax: number;
  tempMin: number;
};

type WeatherData = {
  temperature: number;
  windSpeed: number;
  code: number;
  daily: DailyForecast[];
};

type OpenMeteoResponse = {
  current: {
    temperature_2m: number;
    weather_code: number;
    wind_speed_10m: number;
  };
  daily: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
  };
};

function formatDayLabel(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00`);
  const label = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1).replace('.', '');
}

// Calls Open-Meteo directly from the browser (free, no API key, no backend
// round trip needed) with the chantier's coordinates. Renders nothing when
// coordinates are missing (chantier without a geocodable address) or when
// the request fails — the rest of the page must never be blocked by this.
export function WeatherWidget({ lat, lng }: { lat: number | null; lng: number | null }) {
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [isLoading, setIsLoading] = useState(lat !== null && lng !== null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (lat === null || lng === null) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;

    async function load() {
      setIsLoading(true);
      setHasError(false);
      try {
        const url = new URL('https://api.open-meteo.com/v1/forecast');
        url.searchParams.set('latitude', String(lat));
        url.searchParams.set('longitude', String(lng));
        url.searchParams.set('current', 'temperature_2m,weather_code,wind_speed_10m');
        url.searchParams.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min');
        url.searchParams.set('timezone', 'auto');
        url.searchParams.set('forecast_days', '4');

        const response = await fetch(url.toString());
        if (!response.ok) throw new Error('weather request failed');
        const data = (await response.json()) as OpenMeteoResponse;
        if (cancelled) return;

        setWeather({
          temperature: Math.round(data.current.temperature_2m),
          windSpeed: Math.round(data.current.wind_speed_10m),
          code: data.current.weather_code,
          daily: data.daily.time.slice(1, 4).map((date, index) => ({
            date,
            code: data.daily.weather_code[index + 1],
            tempMax: Math.round(data.daily.temperature_2m_max[index + 1]),
            tempMin: Math.round(data.daily.temperature_2m_min[index + 1]),
          })),
        });
      } catch {
        if (!cancelled) setHasError(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [lat, lng]);

  if (lat === null || lng === null || hasError) return null;

  if (isLoading) {
    return (
      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <p className="flex items-center gap-1.5 text-xs text-gray-400">
          <RefreshCw size={12} className="animate-spin" /> Chargement de la météo...
        </p>
      </section>
    );
  }

  if (!weather) return null;

  const current = getWeatherCondition(weather.code);

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h2 className="mb-4 text-sm font-semibold text-gray-900">Météo du chantier</h2>

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-50">
            <current.Icon size={22} strokeWidth={2} className="text-blue-600" />
          </span>
          <div>
            <p className="text-2xl font-semibold leading-none text-gray-900">{weather.temperature}°C</p>
            <p className="mt-1 text-xs text-gray-500">{current.label}</p>
          </div>
        </div>
        <div className="flex items-center gap-1 text-xs text-gray-400">
          <Wind size={13} /> {weather.windSpeed} km/h
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-gray-100 pt-4">
        {weather.daily.map((day) => {
          const condition = getWeatherCondition(day.code);
          return (
            <div
              key={day.date}
              className="flex flex-col items-center gap-1 rounded-lg bg-gray-50 py-2.5 text-center"
            >
              <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
                {formatDayLabel(day.date)}
              </p>
              <condition.Icon size={16} strokeWidth={2} className="text-gray-500" />
              <p className="text-xs text-gray-700">
                <span className="font-medium">{day.tempMax}°</span>{' '}
                <span className="text-gray-400">{day.tempMin}°</span>
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
