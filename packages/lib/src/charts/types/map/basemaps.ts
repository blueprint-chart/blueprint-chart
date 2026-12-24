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
]

/** Keyed by the raw asset, so a cleared asset store drops the conversion too. */
const convertedBasemaps = new WeakMap<object, Basemap>()

export function findBasemapEntry(id: string): BasemapEntry | undefined {
  return CORE_BASEMAPS.find(entry => entry.id === id)
}

function unknownBasemapMessage(id: string): string {
  return `Unknown basemap "${id}"`
}

function toBasemap(entry: BasemapEntry, asset: unknown): Basemap {
  const topology = asset as Topology
  const converted = convertedBasemaps.get(topology)
  if (converted) {
    return converted
  }
  const collection = feature(topology, 'regions') as unknown as RegionCollection
  const basemap: Basemap = { entry, features: collection.features }
  convertedBasemaps.set(topology, basemap)
  return basemap
}

export async function loadBasemap(id: string): Promise<Basemap> {
  const entry = findBasemapEntry(id)
  if (!entry) {
    throw new Error(unknownBasemapMessage(id))
  }
  const asset = await loadAsset(entry.file)
  return toBasemap(entry, asset)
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
  const value = toBasemap(entry, state.value)
  return { status: 'ready', value }
}
