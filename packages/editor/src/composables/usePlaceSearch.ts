import { getPlaceSearchUrl } from '@/config/runtimeConfig'

export interface PlaceResult {
  label: string
  detail: string
  lonLat: [number, number]
}

type SearchStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'invalid' | 'error'

interface PlaceFeature {
  geometry: { coordinates: [number, number] }
  properties: Partial<Record<'name' | 'housenumber' | 'street' | 'city' | 'state' | 'country', string>>
}

const SEARCH_DELAY_MS = 300
const TIMEOUT_MS = 5000
const MIN_LENGTH = 3
const MAX_RESULTS = 6
/** Browsers ask the server for permission first when the header is over 128 characters. */
const MAX_LANGUAGES = 5
const COORDINATES = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/

/** Latitude first, the order web maps copy. */
function readCoordinates(text: string): PlaceResult | undefined {
  const [, latitude, longitude] = COORDINATES.exec(text) ?? []
  const lat = Number(latitude)
  const lon = Number(longitude)
  const isOnEarth = Math.abs(lat) <= 90 && Math.abs(lon) <= 180
  if (!isOnEarth) {
    return undefined
  }
  return { label: `${lat}, ${lon}`, detail: `Latitude ${lat}, longitude ${lon}`, lonLat: [lon, lat] }
}

function joinParts(parts: (string | undefined)[], separator: string): string {
  const known = parts.filter(Boolean)
  const unique = new Set(known)
  return [...unique].join(separator)
}

function toPlace({ geometry, properties }: PlaceFeature): PlaceResult {
  const { name, housenumber, street, city, state, country } = properties
  const [lon, lat] = geometry.coordinates
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    throw new TypeError('A place has no position')
  }
  const address = joinParts([housenumber, street], ' ')
  const label = name || address || joinParts([city, state, country], ', ')
  const around = [city, state, country].filter(part => part !== label)
  return { label, detail: joinParts(around, ', '), lonLat: [lon, lat] }
}

async function fetchPlaces(text: string, signal: AbortSignal): Promise<PlaceResult[]> {
  const url = `${getPlaceSearchUrl()}?q=${encodeURIComponent(text)}&limit=${MAX_RESULTS}`
  // Not the `lang` parameter, as the service refuses the languages it does not know.
  const languages = navigator.languages.slice(0, MAX_LANGUAGES)
  const headers = { 'Accept-Language': languages.join(',') }
  const response = await fetch(url, { signal, headers })
  if (!response.ok) {
    throw new Error(`Place search answered ${response.status}`)
  }
  const { features } = await response.json() as { features: PlaceFeature[] }
  const places = features.map(toPlace)
  return places.filter(({ label }) => label !== '')
}

export function usePlaceSearch() {
  const query = shallowRef('')
  const results = shallowRef<PlaceResult[]>([])
  const status = shallowRef<SearchStatus>('idle')
  let request: AbortController | undefined

  function show(places: PlaceResult[], nextStatus: SearchStatus) {
    results.value = places
    status.value = nextStatus
  }

  async function search(text: string) {
    const current = new AbortController()
    request = current
    const timer = setTimeout(() => current.abort(), TIMEOUT_MS)
    try {
      const places = await fetchPlaces(text, current.signal)
      if (request === current) {
        show(places, places.length > 0 ? 'ready' : 'empty')
      }
    }
    catch {
      if (request === current) {
        show([], 'error')
      }
    }
    finally {
      clearTimeout(timer)
    }
  }

  const { start, stop } = useTimeoutFn(search, SEARCH_DELAY_MS, { immediate: false })

  function cancel() {
    const stale = request
    request = undefined
    stale?.abort()
    stop()
  }

  watch(query, (next) => {
    cancel()
    const text = next.trim()
    const coordinates = readCoordinates(text)
    if (coordinates) {
      show([coordinates], 'ready')
    }
    else if (COORDINATES.test(text)) {
      show([], 'invalid')
    }
    else if (text.length < MIN_LENGTH) {
      show([], 'idle')
    }
    else {
      show([], 'loading')
      start(text)
    }
  })

  onScopeDispose(cancel)

  return { query, results, status }
}
