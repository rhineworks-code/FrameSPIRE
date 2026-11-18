// Wetter über Open-Meteo (kostenlos, kein API-Key nötig). Ergebnisse werden 15 min gecacht.
const cache = new Map();
const TTL = 15 * 60 * 1000;

export async function getWeather({ lat, lon }) {
  const key = `${lat},${lon}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < TTL) return hit.data;

  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: lat, longitude: lon, timezone: 'auto', forecast_days: '7', wind_speed_unit: 'kmh',
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day,precipitation',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
  });
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`);
    const j = await r.json();
    const data = {
      current: {
        temp: j.current.temperature_2m,
        feels: j.current.apparent_temperature,
        humidity: j.current.relative_humidity_2m,
        wind: j.current.wind_speed_10m,
        code: j.current.weather_code,
        isDay: !!j.current.is_day,
      },
      daily: j.daily.time.map((date, i) => ({
        date,
        code: j.daily.weather_code[i],
        max: j.daily.temperature_2m_max[i],
        min: j.daily.temperature_2m_min[i],
        rain: j.daily.precipitation_probability_max?.[i] ?? null,
        sunrise: j.daily.sunrise?.[i],
        sunset: j.daily.sunset?.[i],
      })),
      fetchedAt: Date.now(),
    };
    cache.set(key, { t: Date.now(), data });
    return data;
  } catch (e) {
    if (hit) return { ...hit.data, stale: true };
    throw e;
  }
}

export async function geocode(q) {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name: q, count: '8', language: 'de', format: 'json' });
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Geocoding HTTP ${r.status}`);
  const j = await r.json();
  return (j.results || []).map((x) => ({
    name: x.name, region: x.admin1, country: x.country, lat: x.latitude, lon: x.longitude,
  }));
}
