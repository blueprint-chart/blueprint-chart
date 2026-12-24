import * as d3 from 'd3'
import type { ProjectionName } from './basemaps'
import type { MapView } from './config'

const TILE_SIZE = 256
const OFF_SCREEN_PAD = 50

const PROJECTIONS: Record<ProjectionName, () => d3.GeoProjection> = {
  'equal-earth': d3.geoEqualEarth,
  'natural-earth': d3.geoNaturalEarth1,
  'mercator': d3.geoMercator,
  'albers-usa': d3.geoAlbersUsa,
  'conic-conformal': d3.geoConicConformal,
  'orthographic': d3.geoOrthographic,
}

/** A planar basemap is a drawing, not geography: its coordinates are only scaled to fit. */
export function createProjection(name: ProjectionName, planar = false): d3.GeoProjection {
  if (planar) {
    return d3.geoIdentity() as unknown as d3.GeoProjection
  }
  return PROJECTIONS[name]()
}

/** The composite US projection and the planar identity have no rotation, so no center either. */
function isMovable(projection: d3.GeoProjection): boolean {
  return typeof projection.rotate === 'function'
}

/** Turning the globe keeps the center away from the antimeridian; only a clipped hemisphere also needs the latitude. */
function rotateTo(projection: d3.GeoProjection, [lon, lat]: [number, number]): void {
  // d3 reads an unset clip angle back as 0, not null.
  const isHemisphere = Number(projection.clipAngle()) > 0
  projection.rotate([-lon, isHemisphere ? -lat : 0])
}

function worldBounds(projection: d3.GeoProjection): [[number, number], [number, number]] {
  return d3.geoPath(projection).bounds({ type: 'Sphere' })
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** Mercator pushes the poles to infinity, so the edge of the drawn world stands in for them. */
function moveToMiddle(projection: d3.GeoProjection, center: [number, number], middle: [number, number]): void {
  const point = projection(center)
  if (!point) {
    return
  }
  const [[west, north], [east, south]] = worldBounds(projection)
  const pointX = clamp(point[0], west, east)
  const pointY = clamp(point[1], north, south)
  const [x, y] = projection.translate()
  projection.translate([x + middle[0] - pointX, y + middle[1] - pointY])
}

/**
 * Cut outlines are closed along the extent, so the pad keeps those edges out of
 * sight. The world bounds keep the cut mercator makes before the poles, which
 * an explicit extent replaces.
 */
function dropOffScreen(projection: d3.GeoProjection, [width, height]: [number, number]): void {
  const [[west, north], [east, south]] = worldBounds(projection)
  const x0 = Math.max(west, -OFF_SCREEN_PAD)
  const y0 = Math.max(north, -OFF_SCREEN_PAD)
  const x1 = Math.min(east, width + OFF_SCREEN_PAD)
  const y1 = Math.min(south, height + OFF_SCREEN_PAD)
  projection.clipExtent([[x0, y0], [x1, y1]])
}

/** zoom follows the web-map convention: scale = 256 * 2 ** zoom / (2 * Math.PI). */
export function applyView(projection: d3.GeoProjection, view: MapView, size: [number, number], fitTo: GeoJSON.GeoJsonObject): void {
  const movable = isMovable(projection)
  if (movable && view.center) {
    rotateTo(projection, view.center)
  }
  projection.fitSize(size, fitTo as d3.GeoGeometryObjects)
  if (!movable) {
    return
  }
  const middle: [number, number] = [size[0] / 2, size[1] / 2]
  const center = view.center ?? projection.invert?.(middle)
  if (view.zoom !== undefined) {
    projection.scale(TILE_SIZE * 2 ** view.zoom / (2 * Math.PI))
  }
  if (center && (view.center || view.zoom !== undefined)) {
    moveToMiddle(projection, center, middle)
  }
  dropOffScreen(projection, size)
}
