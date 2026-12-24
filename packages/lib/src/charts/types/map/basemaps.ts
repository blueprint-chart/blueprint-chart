import { feature } from 'topojson-client'
import { loadAsset, peekAsset } from './asset-store'

export type ProjectionName = 'equal-earth' | 'natural-earth' | 'mercator' | 'albers-usa' | 'conic-conformal' | 'orthographic'
export type MatchKey = 'name' | 'iso2' | 'iso3' | 'fips' | 'nuts'

export interface RegionProps {
  id: string
  name: string
  iso2?: string
  iso3?: string
  fips?: string
  nuts?: string
}

export type RegionFeature = GeoJSON.Feature<GeoJSON.Geometry, RegionProps>

export interface BasemapEntry {
  id: string
  label: string
  file: string
  defaultProjection: ProjectionName
  keys: MatchKey[]
  attribution: string
  planar?: boolean
}

export interface Basemap {
  entry: BasemapEntry
  features: RegionFeature[]
}

export type BasemapState
  = | { status: 'idle' | 'loading' }
    | { status: 'ready', value: Basemap }
    | { status: 'error', error: string }

type Topology = Parameters<typeof feature>[0]
type RegionCollection = GeoJSON.FeatureCollection<GeoJSON.Geometry, RegionProps>

export const CORE_BASEMAPS: BasemapEntry[] = [
  {
    id: 'world-countries',
    label: 'World countries',
    file: 'world-countries.json',
    defaultProjection: 'equal-earth',
    keys: ['name', 'iso2', 'iso3'],
    attribution: 'Natural Earth',
  },
  {
    id: 'continents',
    label: 'Continents',
    file: 'continents.json',
    defaultProjection: 'equal-earth',
    keys: ['name'],
    attribution: 'Natural Earth',
  },
  {
    id: 'us-states',
    label: 'US states',
    file: 'us-states.json',
    defaultProjection: 'albers-usa',
    keys: ['name', 'iso2', 'fips'],
    attribution: 'US Census Bureau',
  },
  {
    id: 'us-counties',
    label: 'US counties',
    file: 'us-counties.json',
    defaultProjection: 'albers-usa',
    keys: ['fips', 'name'],
    attribution: 'US Census Bureau',
  },
  {
    id: 'nuts-0',
    label: 'Europe, countries (NUTS 0)',
    file: 'nuts-0.json',
    defaultProjection: 'conic-conformal',
    keys: ['nuts', 'name', 'iso2'],
    attribution: '© EuroGeographics',
  },
  {
    id: 'nuts-1',
    label: 'Europe, major regions (NUTS 1)',
    file: 'nuts-1.json',
    defaultProjection: 'conic-conformal',
    keys: ['nuts', 'name'],
    attribution: '© EuroGeographics',
  },
  {
    id: 'nuts-2',
    label: 'Europe, regions (NUTS 2)',
    file: 'nuts-2.json',
    defaultProjection: 'conic-conformal',
    keys: ['nuts', 'name'],
    attribution: '© EuroGeographics',
  },
  {
    id: 'us-states-hex',
    label: 'US states, hexagons',
    file: 'us-states-hex.json',
    defaultProjection: 'albers-usa',
    keys: ['name', 'iso2', 'fips'],
    attribution: 'Blueprint Chart',
    planar: true,
  },
  {
    id: 'eu-countries-tiles',
    label: 'Europe, tiles',
    file: 'eu-countries-tiles.json',
    defaultProjection: 'conic-conformal',
    keys: ['name', 'iso2', 'iso3'],
    attribution: 'Blueprint Chart',
    planar: true,
  },
  {
    id: 'world-countries-tiles',
    label: 'World, tiles',
    file: 'world-countries-tiles.json',
    defaultProjection: 'equal-earth',
    keys: ['name', 'iso2', 'iso3'],
    attribution: 'Blueprint Chart',
    planar: true,
  },
]

/** Keyed by the raw asset, so a cleared asset store drops the conversion too. */
const convertedBasemaps = new WeakMap<object, Basemap>()

export function findBasemapEntry(id: string): BasemapEntry | undefined {
  return CORE_BASEMAPS.find(entry => entry.id === id)
}

function unknownBasemapMessage(id: string): string {
  return `Unknown basemap "${id}"`
}

function notABasemapMessage(entry: BasemapEntry): string {
  return `Could not load ${entry.file}: not a basemap`
}

function readRegions(topology: Topology): RegionFeature[] {
  const { features } = feature(topology, 'regions') as unknown as RegionCollection
  if (!features) {
    throw new Error('no region collection')
  }
  return features
}

function toBasemap(entry: BasemapEntry, asset: unknown): Basemap {
  const topology = asset as Topology
  const converted = convertedBasemaps.get(topology)
  if (converted) {
    return converted
  }
  const features = readRegions(topology)
  const basemap: Basemap = { entry, features }
  convertedBasemaps.set(topology, basemap)
  return basemap
}

export async function loadBasemap(id: string): Promise<Basemap> {
  const entry = findBasemapEntry(id)
  if (!entry) {
    throw new Error(unknownBasemapMessage(id))
  }
  const asset = await loadAsset(entry.file)
  try {
    return toBasemap(entry, asset)
  }
  catch (cause) {
    throw new Error(notABasemapMessage(entry), { cause })
  }
}

export function peekBasemap(id: string): BasemapState {
  const entry = findBasemapEntry(id)
  if (!entry) {
    return { status: 'error', error: unknownBasemapMessage(id) }
  }
  const state = peekAsset(entry.file)
  if (state.status !== 'ready') {
    return state
  }
  try {
    const value = toBasemap(entry, state.value)
    return { status: 'ready', value }
  }
  catch {
    return { status: 'error', error: notABasemapMessage(entry) }
  }
}
