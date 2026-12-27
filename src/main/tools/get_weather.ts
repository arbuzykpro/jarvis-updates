import { z } from 'zod'
import { request, readWithin } from '../http'
import { defineTool } from '../toolbox'

const CODES: Record<number, string> = { 0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'light showers', 81: 'showers', 82: 'violent showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'severe thunderstorm with hail' }

interface Places { results?: { name: string; country?: string; admin1?: string; latitude: number; longitude: number }[] }
interface Forecast { current: Record<string, number>; daily: Record<string, (number | string)[]> }

/** Open-Meteo: free and needs no key. */
export async function fetchWeather(city: string, country: string | undefined, days: number, signal?: AbortSignal) {
  const get = async <T>(url: string) => readWithin((await request(url, {}, { service: 'network', timeoutMs: 8000, retries: 1, signal })).json() as Promise<T>, 8000, 'network')
  const places = (await get<Places>(`https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&name=${encodeURIComponent(city)}`)).results ?? []
  const place = (country && places.find((p) => p.country?.toLowerCase().includes(country.toLowerCase()))) || places[0]
  if (!place) throw new Error(`I could not find a place called ${city}.`)
  const f = await get<Forecast>(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&timezone=auto&forecast_days=${days}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max`)
  const c = f.current
  return {
    place: [...new Set([place.name, place.admin1, place.country])].filter(Boolean).join(', '),
    now: { sky: CODES[c.weather_code!] ?? 'unknown', celsius: c.temperature_2m, feels_like: c.apparent_temperature, humidity_percent: c.relative_humidity_2m, wind_kmh: c.wind_speed_10m },
    days: f.daily.time!.map((date, i) => ({ date, sky: CODES[Number(f.daily.weather_code![i])] ?? 'unknown', high: f.daily.temperature_2m_max![i], low: f.daily.temperature_2m_min![i], rain_chance_percent: f.daily.precipitation_probability_max![i] }))
  }
}

export default defineTool({
  name: 'get_weather',
  description: 'Current weather and forecast for a city. Ask for the city if it is not known.',
  input: z.object({ city: z.string().min(1).max(100).describe('City name only'), country: z.string().max(60).optional(), days: z.number().int().min(1).max(7).optional() }),
  run: ({ city, country, days = 2 }, { signal }) => fetchWeather(city, country, days, signal)
})
