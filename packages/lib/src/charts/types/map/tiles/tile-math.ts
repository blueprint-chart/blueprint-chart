import * as d3 from 'd3'

export interface TileId {
  z: number
  x: number
  y: number
}

/** South-west then north-east. West is greater than east across the antimeridian. */
export type LonLatBounds = [[number, number], [number, number]]

const TILE_SIZE = 512
const MAX_ZOOM = 14
const MAX_TILES = 24
/** Where the square of web mercator ends. */
const MAX_LATITUDE = 85.0511287798066
const DEGREES_PER_RADIAN = 180 / Math.PI

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function tileZoom(projectionScale: number, maxZoom = MAX_ZOOM): number {
  const worldSize = projectionScale * 2 * Math.PI
  const zoom = Math.log2(worldSize / TILE_SIZE)
  return clamp(Math.round(zoom), 0, Math.min(maxZoom, MAX_ZOOM))
}

function columnAt(lon: number, tileCount: number): number {
  return (lon + 180) / 360 * tileCount
}

export function rowAt(lat: number, tileCount: number): number {
  const phi = clamp(lat, -MAX_LATITUDE, MAX_LATITUDE) / DEGREES_PER_RADIAN
  const mercatorY = Math.asinh(Math.tan(phi))
  return (1 - mercatorY / Math.PI) / 2 * tileCount
}

/** A tile that only touches the end of the range is left out. */
function indicesBetween(start: number, end: number): number[] {
  const first = Math.floor(start)
  const last = Math.max(first, Math.ceil(end) - 1)
  return d3.range(first, last + 1)
}

/** Tiles covering the lon/lat bounds, at most `max`: lowers the zoom until they fit. */
export function coveringTiles(bounds: LonLatBounds, z: number, max = MAX_TILES): TileId[] {
  const [[west, south], [east, north]] = bounds
  const tileCount = 2 ** z
  const eastward = east < west ? east + 360 : east
  const columns = indicesBetween(columnAt(west, tileCount), columnAt(eastward, tileCount))
  const rows = indicesBetween(rowAt(north, tileCount), rowAt(south, tileCount))
  const xs = columns.slice(0, tileCount).map(column => column % tileCount)
  const ys = rows.filter(row => row >= 0 && row < tileCount)
  if (xs.length * ys.length > max && z > 0) {
    return coveringTiles(bounds, z - 1, max)
  }
  return d3.cross(xs, ys, (x, y) => ({ z, x, y }))
}

export function latitudeAt(row: number, tileCount: number): number {
  const mercatorY = (1 - 2 * row / tileCount) * Math.PI
  return Math.atan(Math.sinh(mercatorY)) * DEGREES_PER_RADIAN
}

/** The middle of the square, which is not halfway between its latitudes. */
export function tileCenter({ z, x, y }: TileId): [number, number] {
  const tileCount = 2 ** z
  const lon = (x + 0.5) / tileCount * 360 - 180
  return [lon, latitudeAt(y + 0.5, tileCount)]
}

export function tileBounds({ z, x, y }: TileId): LonLatBounds {
  const tileCount = 2 ** z
  const west = x / tileCount * 360 - 180
  const east = (x + 1) / tileCount * 360 - 180
  const south = latitudeAt(y + 1, tileCount)
  const north = latitudeAt(y, tileCount)
  return [[west, south], [east, north]]
}
