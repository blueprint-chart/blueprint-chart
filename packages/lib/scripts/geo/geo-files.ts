import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { feature } from 'topojson-client'
import { topology } from 'topojson-server'
import type { RegionFeature, RegionProps } from '../../src/charts/types/map/basemaps'

const GEO_DIR = resolve(import.meta.dirname, '../../geo')

type SourceTopology = Parameters<typeof feature>[0]

export interface SourceProperties {
  id: string
  name: string
  na: string
}

type SourceFeature = GeoJSON.Feature<GeoJSON.Geometry, SourceProperties>

export async function download<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Could not download ${url}: ${response.status}`)
  }
  return response.json() as Promise<T>
}

export async function downloadFeatures(url: string, objectName: string): Promise<SourceFeature[]> {
  const source = await download<SourceTopology>(url)
  const collection = feature(source, objectName) as unknown as GeoJSON.FeatureCollection<GeoJSON.Geometry, SourceProperties>
  return collection.features
}

export function toRegion(geometry: GeoJSON.Geometry, properties: RegionProps): RegionFeature {
  return { type: 'Feature', properties, geometry }
}

/** The names and codes of a basemap that is already built. */
export async function readBasemap(file: string): Promise<RegionProps[]> {
  const path = resolve(GEO_DIR, file)
  const text = await readFile(path, 'utf8')
  const source = JSON.parse(text) as SourceTopology
  const { features } = feature(source, 'regions') as unknown as GeoJSON.FeatureCollection<GeoJSON.Geometry, RegionProps>
  return features.map(({ properties }) => properties)
}

export async function writeBasemap(file: string, features: RegionFeature[], quantization: number): Promise<void> {
  const regions: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features }
  const basemap = topology({ regions }, quantization)
  const path = resolve(GEO_DIR, file)
  const text = JSON.stringify(basemap)
  await mkdir(GEO_DIR, { recursive: true })
  await writeFile(path, `${text}\n`)
  console.log(`Wrote ${features.length} regions (${text.length} bytes) to ${path}`)
}
