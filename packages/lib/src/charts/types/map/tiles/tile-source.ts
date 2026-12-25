import { VectorTile, type VectorTileLayer } from '@mapbox/vector-tile'
import * as d3 from 'd3'
import { PbfReader } from 'pbf'
import { loadAsset, mapSources, peekAsset } from '../asset-store'
import { tileBounds, type TileId } from './tile-math'

interface TileJson {
  tiles?: unknown[]
  maxzoom?: unknown
}

/** By source layer, in lon/lat. */
export type TileFeatures = Record<string, GeoJSON.Feature[]>

/**
 * Projections draw a segment as an arc of a great circle, which over a few
 * degrees strays from the straight edge of a tile.
 */
const MAX_SEGMENT_DEGREES = 1

export async function loadTileSource(): Promise<void> {
  const { tileJsonUrl } = mapSources()
  await loadAsset(tileJsonUrl)
}

function peekTileJson(): TileJson | undefined {
  const { tileJsonUrl } = mapSources()
  const state = peekAsset(tileJsonUrl)
  const tileJson = state.status === 'ready' ? state.value as TileJson | null : undefined
  return tileJson ?? undefined
}

/** Undefined until the TileJSON is loaded, or when it does not say. */
export function sourceMaxZoom(): number | undefined {
  const maxZoom = peekTileJson()?.maxzoom
  return typeof maxZoom === 'number' ? maxZoom : undefined
}

/** Undefined until the TileJSON is loaded, or when it names no tiles. */
export function tileUrl({ z, x, y }: TileId): string | undefined {
  const template = peekTileJson()?.tiles?.[0]
  if (typeof template !== 'string') {
    return undefined
  }
  return template
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y))
}

function cutSegment([start, end]: [GeoJSON.Position, GeoJSON.Position]): GeoJSON.Position[] {
  const span = Math.abs(end[0] - start[0])
  const partCount = Math.max(1, Math.ceil(span / MAX_SEGMENT_DEGREES))
  const pointAt = d3.interpolateArray(start, end)
  return d3.range(partCount).map(part => [...pointAt(part / partCount)])
}

function cutLine(line: GeoJSON.Position[]): GeoJSON.Position[] {
  const starts = d3.pairs(line).flatMap(cutSegment)
  return [...starts, ...line.slice(-1)]
}

function cutLongSegments(geometry: GeoJSON.Geometry): GeoJSON.Geometry {
  switch (geometry.type) {
    case 'LineString': return { ...geometry, coordinates: cutLine(geometry.coordinates) }
    case 'MultiLineString':
    case 'Polygon': return { ...geometry, coordinates: geometry.coordinates.map(cutLine) }
    case 'MultiPolygon': return { ...geometry, coordinates: geometry.coordinates.map(rings => rings.map(cutLine)) }
    default: return geometry
  }
}

/** The neighbouring tiles repeat the points around their edges. */
function isStrayPoint({ geometry }: GeoJSON.Feature, tile: TileId): boolean {
  if (geometry.type !== 'Point') {
    return false
  }
  const [lon, lat] = geometry.coordinates
  const [[west, south], [east, north]] = tileBounds(tile)
  return lon < west || lon > east || lat < south || lat > north
}

function readLayer(layer: VectorTileLayer, tile: TileId): GeoJSON.Feature[] {
  const { z, x, y } = tile
  const features = d3.range(layer.length).map(index => layer.feature(index).toGeoJSON(x, y, z))
  const own = features.filter(feature => !isStrayPoint(feature, tile))
  return own.map(feature => ({ ...feature, geometry: cutLongSegments(feature.geometry) }))
}

function readLayers(buffer: ArrayBuffer, tile: TileId): TileFeatures {
  const reader = new PbfReader(buffer)
  const { layers } = new VectorTile(reader)
  // The reader skips past the end of the buffer without complaining.
  if (reader.pos > reader.length) {
    throw new Error('truncated')
  }
  const entries = Object.entries(layers).map(([name, layer]) => [name, readLayer(layer, tile)])
  return Object.fromEntries(entries)
}

export function decodeTile(buffer: ArrayBuffer, tile: TileId): TileFeatures {
  try {
    return readLayers(buffer, tile)
  }
  catch (cause) {
    const { z, x, y } = tile
    throw new Error(`Could not read tile ${z}/${x}/${y}`, { cause })
  }
}
