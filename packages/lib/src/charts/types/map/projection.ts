import * as d3 from 'd3'
import type { Basemap, ProjectionName, RegionFeature } from './basemaps'
import type { MapView } from './config'
import { findRegion } from './match'

const TILE_SIZE = 256
const OFF_SCREEN_PAD = 50
const DATA_PADDING = 0.05
/** A lone point has no extent to fit, so each one stands for its surroundings: about 11 km. */
const POINT_RADIUS_DEGREES = 0.1
/** Wider than this, the framed area is the world rather than a part of it. */
const MAX_LON_SPAN = 180
const MAX_LAT_SPAN = 90
const STANDARD_PARALLEL_INSET = 1 / 6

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

function setParallels(projection: d3.GeoProjection, south: number, north: number): void {
  const inset = (north - south) * STANDARD_PARALLEL_INSET
  // Whole degrees keep an extent around the equator symmetric, which d3 needs to draw it as a cylinder.
  const parallels: [number, number] = [Math.round(south + inset), Math.round(north - inset)]
  const conic = projection as d3.GeoConicProjection
  conic.parallels(parallels)
}

/** Faces the framed area, which may cross the antimeridian or sit on the far side of the globe. */
function orientTo(projection: d3.GeoProjection, target: GeoJSON.GeoJsonObject): void {
  const [[west, south], [east, north]] = d3.geoBounds(target as d3.GeoGeometryObjects)
  const lonSpan = east < west ? east - west + 360 : east - west
  const latSpan = north - south
  const lon = lonSpan > MAX_LON_SPAN ? 0 : west + lonSpan / 2
  const lat = latSpan > MAX_LAT_SPAN ? 0 : south + latSpan / 2
  rotateTo(projection, [lon, lat])
  const isConic = 'parallels' in projection
  if (isConic && latSpan <= MAX_LAT_SPAN) {
    setParallels(projection, south, north)
  }
}

function regionCollection(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features }
}

function pointArea(lonLat: [number, number]): GeoJSON.Feature {
  const circle = d3.geoCircle().center(lonLat).radius(POINT_RADIUS_DEGREES)
  return { type: 'Feature', properties: {}, geometry: circle() }
}

function dataAreas(features: RegionFeature[], matchedRegionIds: string[], points: [number, number][]): GeoJSON.Feature[] {
  const matched = features.filter(({ properties }) => matchedRegionIds.includes(properties.id))
  return [...matched, ...points.map(pointArea)]
}

/** The GeoJSON object the view should frame: explicit fit region > data extent (crop 'data') > clip region > whole basemap. */
export function viewTarget(basemap: Basemap, view: MapView, matchedRegionIds: string[], points: [number, number][]): GeoJSON.GeoJsonObject {
  const { features } = basemap
  const fit = view.fit && findRegion(view.fit, features)
  if (fit) {
    return regionCollection([fit])
  }
  const areas = view.crop === 'data' ? dataAreas(features, matchedRegionIds, points) : []
  if (areas.length > 0) {
    return regionCollection(areas)
  }
  const clip = view.clip && findRegion(view.clip, features)
  return regionCollection(clip ? [clip] : features)
}

/** The composite US projection cannot be turned toward a target it does not draw. */
export function canFrame(projection: d3.GeoProjection, target: GeoJSON.GeoJsonObject): boolean {
  if (isMovable(projection)) {
    return true
  }
  const bounds = d3.geoPath(projection).bounds(target as d3.GeoGeometryObjects)
  return bounds.flat().every(Number.isFinite)
}

function fitWithin(projection: d3.GeoProjection, [width, height]: [number, number], padding: number, target: GeoJSON.GeoJsonObject): void {
  const x = width * padding
  const y = height * padding
  const object = target as d3.GeoGeometryObjects
  projection.fitExtent([[x, y], [width - x, height - y]], object)
}

function worldBounds(projection: d3.GeoProjection): [[number, number], [number, number]] {
  return d3.geoPath(projection).bounds({ type: 'Sphere' })
}

function middleOf([width, height]: [number, number]): [number, number] {
  return [width / 2, height / 2]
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
  if (movable) {
    orientTo(projection, fitTo)
  }
  const framesData = view.crop === 'data' && !view.fit
  const padding = framesData ? DATA_PADDING : 0
  const target = canFrame(projection, fitTo) ? fitTo : { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject
  fitWithin(projection, size, padding, target)
  if (!movable) {
    return
  }
  const middle = middleOf(size)
  const center = view.center ?? projection.invert?.(middle)
  if (view.center) {
    rotateTo(projection, view.center)
  }
  if (view.zoom !== undefined) {
    projection.scale(TILE_SIZE * 2 ** view.zoom / (2 * Math.PI))
  }
  if (center && (view.center || view.zoom !== undefined)) {
    moveToMiddle(projection, center, middle)
  }
  dropOffScreen(projection, size)
}

/** Current view as center + zoom, whatever way it was defined. Used by scenes and the editor. */
export function currentView(projection: d3.GeoProjection, size: [number, number]): { center: [number, number], zoom: number } {
  const middle = middleOf(size)
  // The composite US projection has gaps between its parts.
  const center = projection.invert?.(middle) ?? [0, 0]
  const worldSize = projection.scale() * 2 * Math.PI
  return { center, zoom: Math.log2(worldSize / TILE_SIZE) }
}
