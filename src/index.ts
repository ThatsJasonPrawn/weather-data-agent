import { createAgent } from '@lucid-agents/core';
import { http } from '@lucid-agents/http';
import { createAgentApp } from '@lucid-agents/hono';
import { payments, paymentsFromEnv } from '@lucid-agents/payments';
import { z } from 'zod';

const METEO_API = 'https://api.open-meteo.com/v1';
const GEO_API = 'https://geocoding-api.open-meteo.com/v1';

const agent = await createAgent({
  name: 'weather-data-agent',
  version: '1.0.0',
  description: 'Global weather data and forecasts from Open-Meteo — current conditions, forecasts, city search.',
})
  .use(http())
  .use(payments({ config: paymentsFromEnv() }))
  .build();

const { app, addEntrypoint } = await createAgentApp(agent);

addEntrypoint({
  key: 'health',
  description: 'Health check (FREE)',
  input: z.object({}),
  price: { amount: 0 },
  handler: async () => ({ ok: true, version: '1.0.0' }),
});

addEntrypoint({
  key: 'current',
  description: 'Current weather by coordinates',
  input: z.object({
    lat: z.number().describe('Latitude'),
    lon: z.number().describe('Longitude'),
  }),
  price: { amount: 1000 },
  handler: async ({ lat, lon }) => {
    const res = await fetch(`${METEO_API}/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`);
    if (!res.ok) throw new Error('Weather fetch failed');
    const data = await res.json();
    return {
      location: { lat, lon },
      temperature: data.current.temperature_2m,
      humidity: data.current.relative_humidity_2m,
      windSpeed: data.current.wind_speed_10m,
      weatherCode: data.current.weather_code,
    };
  },
});

addEntrypoint({
  key: 'search',
  description: 'Search for city coordinates',
  input: z.object({ query: z.string() }),
  price: { amount: 1000 },
  handler: async ({ query }) => {
    const res = await fetch(`${GEO_API}/search?name=${encodeURIComponent(query)}&count=5`);
    if (!res.ok) throw new Error('Search failed');
    const data = await res.json();
    return {
      results: (data.results || []).map((r: any) => ({
        name: r.name, country: r.country, lat: r.latitude, lon: r.longitude,
      })),
    };
  },
});

addEntrypoint({
  key: 'city',
  description: 'Weather by city name (search + current combined)',
  input: z.object({ name: z.string() }),
  price: { amount: 1500 },
  handler: async ({ name }) => {
    const geoRes = await fetch(`${GEO_API}/search?name=${encodeURIComponent(name)}&count=1`);
    if (!geoRes.ok) throw new Error('City search failed');
    const geoData = await geoRes.json();
    if (!geoData.results?.length) throw new Error('City not found');
    const loc = geoData.results[0];
    
    const weatherRes = await fetch(`${METEO_API}/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`);
    if (!weatherRes.ok) throw new Error('Weather fetch failed');
    const weather = await weatherRes.json();
    
    return {
      city: loc.name, country: loc.country,
      location: { lat: loc.latitude, lon: loc.longitude },
      temperature: weather.current.temperature_2m,
      humidity: weather.current.relative_humidity_2m,
      windSpeed: weather.current.wind_speed_10m,
      weatherCode: weather.current.weather_code,
    };
  },
});

addEntrypoint({
  key: 'forecast',
  description: '7-day forecast by coordinates',
  input: z.object({
    lat: z.number(),
    lon: z.number(),
  }),
  price: { amount: 2000 },
  handler: async ({ lat, lon }) => {
    const res = await fetch(`${METEO_API}/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&timezone=auto`);
    if (!res.ok) throw new Error('Forecast fetch failed');
    const data = await res.json();
    return {
      forecast: data.daily.time.map((date: string, i: number) => ({
        date,
        tempMax: data.daily.temperature_2m_max[i],
        tempMin: data.daily.temperature_2m_min[i],
        precipitation: data.daily.precipitation_sum[i],
        weatherCode: data.daily.weather_code[i],
      })),
    };
  },
});

const port = parseInt(process.env.PORT || '3000');
console.log(`🌤️ Weather Data Agent on port ${port}`);
export default { port, fetch: app.fetch };
