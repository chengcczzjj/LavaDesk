import { net } from 'electron'

export interface ApproximateLocationResult {
  ok: boolean
  displayName: string
  city?: string
  region?: string
  country?: string
  latitude?: number
  longitude?: number
  timezone?: string
  error?: string
}

const CITY_LOCATION_CACHE_TTL_MS = 6 * 60 * 60 * 1000
const REQUEST_TIMEOUT_MS = 8_000

let cachedLocation: { value: ApproximateLocationResult; expiresAt: number } | null = null

function envValue(name: string): string {
  return process.env[name]?.trim() ?? ''
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function stringValue(record: Record<string, unknown> | null, key: string): string | undefined {
  const value = record?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function numberValue(record: Record<string, unknown> | null, key: string): number | undefined {
  const value = record?.[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return undefined
}

function roundCoordinate(value?: number, decimals = 2): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function buildDisplayName(parts: { city?: string; region?: string; country?: string; timezone?: string }): string {
  const locationParts = [parts.city, parts.region, parts.country].filter(Boolean)
  if (locationParts.length > 0) return locationParts.join(', ')
  return parts.timezone || '未知位置'
}

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const res = await net.fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
        'User-Agent': 'LavaDesk/1.2',
      },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timeout)
  }
}

function configuredLocation(): ApproximateLocationResult | null {
  const city = envValue('LINGYUE_USER_CITY') || envValue('USER_LOCATION_CITY')
  if (!city) return null
  const region = envValue('LINGYUE_USER_REGION') || envValue('USER_LOCATION_REGION') || undefined
  const country = envValue('LINGYUE_USER_COUNTRY') || envValue('USER_LOCATION_COUNTRY') || undefined
  const timezone = envValue('LINGYUE_USER_TIMEZONE') || Intl.DateTimeFormat().resolvedOptions().timeZone
  const rawLat = Number(envValue('LINGYUE_USER_LATITUDE') || envValue('USER_LOCATION_LATITUDE') || NaN)
  const rawLon = Number(envValue('LINGYUE_USER_LONGITUDE') || envValue('USER_LOCATION_LONGITUDE') || NaN)
  const latitude = Number.isFinite(rawLat) ? roundCoordinate(rawLat) : undefined
  const longitude = Number.isFinite(rawLon) ? roundCoordinate(rawLon) : undefined
  return {
    ok: true,
    displayName: buildDisplayName({ city, region, country, timezone }),
    city,
    region,
    country,
    latitude,
    longitude,
    timezone,
  }
}

async function lookupIpWhoIs(): Promise<ApproximateLocationResult> {
  const data = asRecord(await fetchJson('https://ipwho.is/?lang=zh-CN'))
  if (data?.success === false) throw new Error(stringValue(data, 'message') || 'ipwho.is 定位失败')
  const timezoneObj = asRecord(data?.timezone)
  const city = stringValue(data, 'city')
  const region = stringValue(data, 'region')
  const country = stringValue(data, 'country')
  const timezone = stringValue(timezoneObj, 'id') || Intl.DateTimeFormat().resolvedOptions().timeZone
  return {
    ok: Boolean(city || region || country),
    displayName: buildDisplayName({ city, region, country, timezone }),
    city,
    region,
    country,
    latitude: roundCoordinate(numberValue(data, 'latitude')),
    longitude: roundCoordinate(numberValue(data, 'longitude')),
    timezone,
  }
}

async function lookupIpApi(): Promise<ApproximateLocationResult> {
  const data = asRecord(await fetchJson('https://ipapi.co/json/'))
  if (stringValue(data, 'error')) throw new Error(stringValue(data, 'reason') || 'ipapi.co 定位失败')
  const city = stringValue(data, 'city')
  const region = stringValue(data, 'region')
  const country = stringValue(data, 'country_name')
  const timezone = stringValue(data, 'timezone') || Intl.DateTimeFormat().resolvedOptions().timeZone
  return {
    ok: Boolean(city || region || country),
    displayName: buildDisplayName({ city, region, country, timezone }),
    city,
    region,
    country,
    latitude: roundCoordinate(numberValue(data, 'latitude')),
    longitude: roundCoordinate(numberValue(data, 'longitude')),
    timezone,
  }
}

export async function getApproximateUserLocation(): Promise<ApproximateLocationResult> {
  const configured = configuredLocation()
  if (configured) return configured

  if (cachedLocation && cachedLocation.expiresAt > Date.now()) {
    return cachedLocation.value
  }

  for (const lookup of [lookupIpWhoIs, lookupIpApi]) {
    try {
      const result = await lookup()
      if (result.ok && (result.city || (result.latitude != null && result.longitude != null))) {
        cachedLocation = { value: result, expiresAt: Date.now() + CITY_LOCATION_CACHE_TTL_MS }
        return result
      }
    } catch {
      // Try next provider
    }
  }

  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return {
    ok: false,
    displayName: timezone || '未知位置',
    timezone,
    error: '无法通过网络自动识别所在城市，可在组件配置中指定城市。',
  }
}
