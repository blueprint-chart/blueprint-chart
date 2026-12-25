import { loadAsset, peekAsset } from './asset-store'
import { normalizeName } from './match'

export interface Place {
  name: string
  /** ISO 3166 alpha-2 code. */
  country: string
  lonLat: [number, number]
  population: number
}

export interface Gazetteer {
  /** The most populous place with this name. `"Paris, US"` narrows it to a country. */
  resolve: (query: string) => Place | undefined
  /** Places with a name that starts with the query, most populous first. */
  search: (query: string, limit?: number) => Place[]
}

/** Name, ASCII name (empty when it reads the same), country, longitude, latitude, population, alternate names separated by `|`. */
export type PlaceRow = [string, string, string, number, number, number, string]

export interface GazetteerFile {
  /** Names by ISO 3166 alpha-2 code. */
  countries: Record<string, string>
  /** Most populous first. */
  places: PlaceRow[]
}

const GAZETTEER_FILE = 'gazetteer.json'
const NOT_A_GAZETTEER = `Could not load ${GAZETTEER_FILE}: not a gazetteer`
const DEFAULT_LIMIT = 10
/** Everyday country codes that are not ISO 3166 alpha-2. */
const COUNTRY_SHORTHANDS: Record<string, string> = { uk: 'GB', usa: 'US' }

/** Keyed by the raw asset, so a cleared asset store drops the index too. */
const indexedGazetteers = new WeakMap<object, Gazetteer>()

function toPlace([name, , country, lon, lat, population]: PlaceRow): Place {
  return { name, country, lonLat: [lon, lat], population }
}

function namesOf([name, asciiName, , , , , alternates]: PlaceRow): Set<string> {
  const names = [name, asciiName, ...alternates.split('|')]
  const normalized = names.map(normalizeName).filter(Boolean)
  return new Set(normalized)
}

function indexPlaces(rows: PlaceRow[]): Map<string, number[]> {
  const index = new Map<string, number[]>()
  rows.forEach((row, position) => {
    for (const name of namesOf(row)) {
      const positions = index.get(name) ?? []
      positions.push(position)
      index.set(name, positions)
    }
  })
  return index
}

function indexCountries(countries: Record<string, string>): Map<string, string> {
  const index = new Map(Object.entries(COUNTRY_SHORTHANDS))
  for (const [code, name] of Object.entries(countries)) {
    index.set(normalizeName(name), code)
  }
  for (const code of Object.keys(countries)) {
    index.set(code.toLowerCase(), code)
  }
  return index
}

function createGazetteer({ countries, places }: GazetteerFile): Gazetteer {
  const placeIndex = indexPlaces(places)
  const countryIndex = indexCountries(countries)

  function findPlace(name: string, country?: string): Place | undefined {
    const positions = placeIndex.get(normalizeName(name)) ?? []
    const position = positions.find(candidate => !country || places[candidate][2] === country)
    return position === undefined ? undefined : toPlace(places[position])
  }

  function resolve(query: string): Place | undefined {
    const place = findPlace(query)
    const comma = query.lastIndexOf(',')
    if (place || comma === -1) {
      return place
    }
    const qualifier = normalizeName(query.slice(comma + 1))
    const country = countryIndex.get(qualifier)
    return country ? findPlace(query.slice(0, comma), country) : undefined
  }

  function search(query: string, limit = DEFAULT_LIMIT): Place[] {
    const prefix = normalizeName(query)
    if (!prefix) {
      return []
    }
    const matches = new Set<number>()
    for (const [name, positions] of placeIndex) {
      if (name.startsWith(prefix)) {
        positions.forEach(position => matches.add(position))
      }
    }
    const sorted = [...matches].sort((a, b) => a - b)
    return sorted.slice(0, limit).map(position => toPlace(places[position]))
  }

  return { resolve, search }
}

function toGazetteer(asset: unknown): Gazetteer {
  const file = asset as GazetteerFile
  const indexed = indexedGazetteers.get(file)
  if (indexed) {
    return indexed
  }
  if (!Array.isArray(file?.places) || !file.countries) {
    throw new Error(NOT_A_GAZETTEER)
  }
  const gazetteer = createGazetteer(file)
  indexedGazetteers.set(file, gazetteer)
  return gazetteer
}

export async function loadGazetteer(): Promise<Gazetteer> {
  const asset = await loadAsset(GAZETTEER_FILE)
  return toGazetteer(asset)
}

/** Undefined until the file has loaded. */
export function peekGazetteer(): Gazetteer | undefined | { error: string } {
  const state = peekAsset(GAZETTEER_FILE)
  if (state.status === 'error') {
    return { error: state.error }
  }
  if (state.status !== 'ready') {
    return undefined
  }
  try {
    return toGazetteer(state.value)
  }
  catch {
    return { error: NOT_A_GAZETTEER }
  }
}
