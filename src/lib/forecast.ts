// Heat outlook for a block, from Open-Meteo (free, no key, CORS-enabled).
// The same rule runs in the scheduled sentinel (functions/sentinel/heat.mjs);
// keep the two in step. Temperatures are Celsius everywhere internally.

export type HeatRule = {
  feelsLikeThresholdC: number // "feels like" high that opens a round
  nightThresholdC: number // a night that never cools below this also opens one
}

export type ForecastDay = {
  date: string // YYYY-MM-DD in the block's own time zone
  feelsLikeMaxC: number | null
  tempMinC: number | null
  tempMaxC: number | null
}

export type Outlook = {
  timezone: string
  today: ForecastDay | null
  days: ForecastDay[] // today and the next few days
}

export type Verdict =
  | { open: false; reason: string }
  | { open: true; trigger: 'hot_day' | 'hot_night' | 'both'; reason: string }

type OpenMeteoDaily = {
  timezone: string
  daily: {
    time: string[]
    apparent_temperature_max: (number | null)[]
    temperature_2m_min: (number | null)[]
    temperature_2m_max: (number | null)[]
  }
}

export function forecastUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    daily: 'apparent_temperature_max,temperature_2m_min,temperature_2m_max',
    timezone: 'auto',
    forecast_days: '4',
  })
  return `https://api.open-meteo.com/v1/forecast?${q}`
}

export function parseOutlook(json: OpenMeteoDaily, todayIso?: string): Outlook {
  const d = json.daily
  const days: ForecastDay[] = d.time.map((date, i) => ({
    date,
    feelsLikeMaxC: d.apparent_temperature_max[i] ?? null,
    tempMinC: d.temperature_2m_min[i] ?? null,
    tempMaxC: d.temperature_2m_max[i] ?? null,
  }))
  const today = todayIso ? (days.find((x) => x.date === todayIso) ?? days[0] ?? null) : (days[0] ?? null)
  return { timezone: json.timezone, today, days }
}

export async function fetchOutlook(lat: number, lon: number, signal?: AbortSignal): Promise<Outlook> {
  const res = await fetch(forecastUrl(lat, lon), { signal })
  if (!res.ok) throw new Error(`Forecast service answered ${res.status}`)
  return parseOutlook((await res.json()) as OpenMeteoDaily)
}

// The rule a block's round opens on. Two triggers, because heat deaths cluster
// both on very hot afternoons and after nights that never cool down enough
// for a body (or an apartment) to recover.
export function judgeDay(day: ForecastDay | null, rule: HeatRule, units: Units = 'C'): Verdict {
  if (!day || day.feelsLikeMaxC == null) return { open: false, reason: 'No forecast for today yet.' }
  const hotDay = day.feelsLikeMaxC >= rule.feelsLikeThresholdC
  const hotNight = day.tempMinC != null && day.tempMinC >= rule.nightThresholdC
  const fl = formatTemp(day.feelsLikeMaxC, units)
  if (hotDay && hotNight) {
    return {
      open: true,
      trigger: 'both',
      reason: `Feels like ${fl} today, and it did not cool below ${formatTemp(day.tempMinC!, units)} overnight.`,
    }
  }
  if (hotDay) {
    return {
      open: true,
      trigger: 'hot_day',
      reason: `Feels like ${fl} today (your block's line is ${formatTemp(rule.feelsLikeThresholdC, units)}).`,
    }
  }
  if (hotNight) {
    return {
      open: true,
      trigger: 'hot_night',
      reason: `The night stayed at ${formatTemp(day.tempMinC!, units)} or warmer (your block's line is ${formatTemp(rule.nightThresholdC, units)}).`,
    }
  }
  return {
    open: false,
    reason: `Feels like ${fl} at most today, under your block's line of ${formatTemp(rule.feelsLikeThresholdC, units)}.`,
  }
}

export type Units = 'C' | 'F'

export function toF(c: number): number {
  return (c * 9) / 5 + 32
}

export function formatTemp(c: number, units: Units): string {
  return units === 'F' ? `${Math.round(toF(c))}°F` : `${Math.round(c)}°C`
}

export function parseTempInput(value: string, units: Units): number | null {
  const n = Number(value.replace(',', '.'))
  if (!Number.isFinite(n) || value.trim() === '') return null
  return units === 'F' ? ((n - 32) * 5) / 9 : n
}
