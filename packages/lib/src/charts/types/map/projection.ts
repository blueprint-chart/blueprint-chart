import * as d3 from 'd3'
import type { ClipRect } from '../../clip-path-helper'
import type { Basemap, ProjectionName, RegionFeature } from './basemaps'
import { ZOOM_RANGE, type MapView } from './config'
import { withoutDistantParts } from './distant-parts'
import { findRegion } from './match'
import type { ViewFit } from './symbol-room'
import { groundRect } from './tilt'

const TILE_SIZE = 256
export const OFF_SCREEN_PAD = 50
const DATA_PADDING = 0.05
/** A lone point has no extent to fit, so each one stands for its surroundings: about 11 km. */
const POINT_RADIUS_DEGREES = 0.1
/** Wider than this, the framed area is the world rather than a part of it. */
const MAX_LON_SPAN = 180
const MAX_LAT_SPAN = 90
const STANDARD_PARALLEL_INSET = 1 / 6
/** The cone degenerates at the poles. */
const MAX_PARALLEL = 85
/** South of every country but Antarctica. */
const CONIC_SOUTH_LIMIT = -60
const WORLD_EXTENT: [[number, number], [number, number]] = [[-180, CONIC_SOUTH_LIMIT], [180, 80]]
/** Turning the projection reshapes the region, so its middle takes a few turns to settle. */
const AIM_TURNS = 5
/** Enough points to find the middle of a region within a pixel, where a detailed outline has hundreds of thousands. */
const MAX_SKETCH_POINTS = 5000
const DEGREES_PER_RADIAN = 180 / Math.PI
const US_REGION_ID = 'USA'
/** A zoom read back from the projection is not exact. */
const ZOOM_TOLERANCE = 1e-6

type LonLatBounds = [[number, number], [number, number]]

const PROJECTIONS: Record<ProjectionName, () => d3.GeoProjection> = {
  'equal-earth': d3.geoEqualEarth,
  'natural-earth': d3.geoNaturalEarth1,
  'mercator': d3.geoMercator,
  'albers-usa': d3.geoAlbersUsa,
  'conic-conformal': d3.geoConicConformal,
  'conic-equal-area': d3.geoConicEqualArea,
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
export function isMovable(projection: d3.GeoProjection): boolean {
  return typeof projection.rotate === 'function'
}

export function isHemisphere(projection: d3.GeoProjection): boolean {
  // d3 reads an unset clip angle back as 0, not null.
  return Number(projection.clipAngle()) > 0
}

/** Turning the globe keeps the center away from the antimeridian; only a clipped hemisphere also needs the latitude. */
function rotateTo(projection: d3.GeoProjection, [lon, lat]: [number, number]): void {
  projection.rotate([-lon, isHemisphere(projection) ? -lat : 0])
}

function setParallels(projection: d3.GeoProjection, south: number, north: number): void {
  const inset = (north - south) * STANDARD_PARALLEL_INSET
  // Whole degrees keep an extent around the equator symmetric, which d3 needs to draw it as a cylinder.
  const parallels: [number, number] = [Math.round(south + inset), Math.round(north - inset)]
  const conic = projection as d3.GeoConicProjection
  conic.parallels(parallels)
}

function isConic(projection: d3.GeoProjection): boolean {
  return 'parallels' in projection
}

/** Faces the framed area, which may cross the antimeridian or sit on the far side of the globe. */
function orientTo(projection: d3.GeoProjection, [[west, south], [east, north]]: LonLatBounds): void {
  const lonSpan = east < west ? east - west + 360 : east - west
  const latSpan = north - south
  const lon = lonSpan > MAX_LON_SPAN ? 0 : west + lonSpan / 2
  const lat = latSpan > MAX_LAT_SPAN ? 0 : south + latSpan / 2
  rotateTo(projection, [lon, lat])
  if (isConic(projection) && latSpan <= MAX_LAT_SPAN) {
    setParallels(projection, south, north)
  }
}

function regionCollection(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features }
}

export function pointArea(lonLat: [number, number]): GeoJSON.Feature {
  const circle = d3.geoCircle().center(lonLat).radius(POINT_RADIUS_DEGREES)
  return { type: 'Feature', properties: {}, geometry: circle() }
}

function dataAreas(features: RegionFeature[], matchedRegionIds: string[], points: [number, number][]): GeoJSON.Feature[] {
  const matched = features.filter(({ properties }) => matchedRegionIds.includes(properties.id))
  return [...matched.map(withoutDistantParts), ...points.map(pointArea)]
}

/** What a basemap without regions frames. */
function inhabitedWorld(): GeoJSON.Feature {
  const graticule = d3.geoGraticule().extent(WORLD_EXTENT)
  return { type: 'Feature', properties: {}, geometry: graticule() }
}

/** The GeoJSON object the view should frame: explicit fit region > data extent (crop 'data') > clip region > whole basemap. */
export function viewTarget(basemap: Basemap, view: MapView, matchedRegionIds: string[], points: [number, number][]): GeoJSON.FeatureCollection {
  const { features } = basemap
  const fit = view.fit && findRegion(view.fit, features)
  if (fit) {
    return regionCollection([withoutDistantParts(fit)])
  }
  const areas = view.crop === 'data' ? dataAreas(features, matchedRegionIds, points) : []
  if (areas.length > 0) {
    return regionCollection(areas)
  }
  const clip = view.clip && findRegion(view.clip, features)
  if (clip) {
    return regionCollection([withoutDistantParts(clip)])
  }
  return regionCollection(features.length > 0 ? features : [inhabitedWorld()])
}

/** The composite US projection also shows slivers of the neighbours of the US, which do not count as drawn. */
export function canDraw(projection: d3.GeoProjection, { entry, features }: Basemap, feature: GeoJSON.Feature): boolean {
  if (isMovable(projection) || entry.planar) {
    return true
  }
  const usa = features.find(({ properties }) => properties.id === US_REGION_ID)
  const isRegion = features.some(region => region === feature)
  if (usa && isRegion) {
    return feature === usa
  }
  const centroid = d3.geoCentroid(feature)
  return projection(centroid) !== null
}

function hasFiniteBounds(projection: d3.GeoProjection, target: GeoJSON.GeoJsonObject): boolean {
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

function spansWorld([[, south], [, north]]: LonLatBounds): boolean {
  return north - south > MAX_LAT_SPAN
}

function pointsOf(target: GeoJSON.GeoJsonObject): GeoJSON.Position[] {
  const points: GeoJSON.Position[] = []
  const ignore = () => {}
  d3.geoStream(target as d3.GeoGeometryObjects, {
    point: (lon, lat) => {
      points.push([lon, lat])
    },
    lineStart: ignore,
    lineEnd: ignore,
    polygonStart: ignore,
    polygonEnd: ignore,
    sphere: ignore,
  })
  return points
}

/** A cone opening to the north sends the south pole to infinity, so the world is framed down to a southern limit. */
function withoutSouthPole(target: GeoJSON.GeoJsonObject): GeoJSON.MultiPoint {
  const coordinates = pointsOf(target).filter(([, lat]) => lat >= CONIC_SOUTH_LIMIT)
  return { type: 'MultiPoint', coordinates }
}

/** A few points spread over a detailed outline, much faster to fit. The target itself when it is light enough. */
function sketchOf(target: GeoJSON.GeoJsonObject): GeoJSON.GeoJsonObject {
  const points = pointsOf(target)
  if (points.length <= MAX_SKETCH_POINTS) {
    return target
  }
  const step = Math.ceil(points.length / MAX_SKETCH_POINTS)
  const coordinates = points.filter((_, index) => index % step === 0)
  return { type: 'MultiPoint', coordinates } as GeoJSON.MultiPoint
}

/** What to fit in the plot: the framed area, or what the projection can show of it. */
function drawableTarget(projection: d3.GeoProjection, target: GeoJSON.GeoJsonObject, isWorld: boolean): GeoJSON.GeoJsonObject {
  if (isConic(projection) && isWorld) {
    return withoutSouthPole(target)
  }
  return hasFiniteBounds(projection, target) ? target : { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject
}

/** Once the view has moved, the parallels follow the latitudes in sight instead of the framed area. */
function setVisibleParallels(projection: d3.GeoProjection, latitude: number, height: number): void {
  const halfHeight = height / 2
  const halfSpan = halfHeight / projection.scale() * DEGREES_PER_RADIAN
  const reach = Math.min(halfSpan, MAX_LAT_SPAN / 2)
  const south = clamp(latitude - reach, -MAX_PARALLEL, MAX_PARALLEL)
  const north = clamp(latitude + reach, -MAX_PARALLEL, MAX_PARALLEL)
  setParallels(projection, south, north)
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
function dropOffScreen(projection: d3.GeoProjection, [width, height]: [number, number], pad = OFF_SCREEN_PAD): void {
  const [[west, north], [east, south]] = worldBounds(projection)
  const x0 = Math.max(west, -pad)
  const y0 = Math.max(north, -pad)
  const x1 = Math.min(east, width + pad)
  const y1 = Math.min(south, height + pad)
  projection.clipExtent([[x0, y0], [x1, y1]])
}

/** The ground in sight with its pad, which comes into view while the reader drags the map. */
export function paddedGround(tilt: number, size: [number, number]): ClipRect {
  const { x, y, width, height } = groundRect(tilt, size)
  const pad = OFF_SCREEN_PAD
  return { x: x - pad, y: y - pad, width: width + 2 * pad, height: height + 2 * pad }
}

/** Around a pole the turns never settle, so what is left of the shift is traded for a slightly smaller scale. */
function centerGlobe(projection: d3.GeoProjection, size: [number, number], padding: number, target: GeoJSON.GeoJsonObject): void {
  const middle = middleOf(size)
  const [x, y] = projection.translate()
  const [[west, north], [east, south]] = d3.geoPath(projection).bounds(target as d3.GeoGeometryObjects)
  const reachX = Math.max(x - west, east - x)
  const reachY = Math.max(y - north, south - y)
  const room = 1 - 2 * padding
  const ratio = Math.min(middle[0] * room / reachX, middle[1] * room / reachY)
  projection.scale(projection.scale() * ratio).translate(middle)
}

function turnToMiddle(projection: d3.GeoProjection, size: [number, number]): void {
  const middle = middleOf(size)
  const fitted = projection.invert?.(middle)
  if (!fitted?.every(Number.isFinite)) {
    return
  }
  rotateTo(projection, fitted)
  if (isConic(projection)) {
    setVisibleParallels(projection, fitted[1], size[1])
  }
}

/** Fits a view aimed like one set by center + zoom, so that currentView can replay it. */
function fitAroundMiddle(projection: d3.GeoProjection, size: [number, number], padding: number, target: GeoJSON.GeoJsonObject): void {
  const sketch = sketchOf(target)
  for (let turn = 0; turn < AIM_TURNS; turn++) {
    fitWithin(projection, size, padding, sketch)
    turnToMiddle(projection, size)
  }
  fitWithin(projection, size, padding, target)
  if (isHemisphere(projection)) {
    centerGlobe(projection, size, padding, target)
  }
}

function moveDown(projection: d3.GeoProjection, distance: number): void {
  if (distance === 0) {
    return
  }
  const clipExtent = isMovable(projection) ? projection.clipExtent() : null
  const [x, y] = projection.translate()
  projection.translate([x, y + distance])
  if (clipExtent) {
    const [[x0, y0], [x1, y1]] = clipExtent
    projection.clipExtent([[x0, y0 + distance], [x1, y1 + distance]])
  }
}

/**
 * Frames the ground in sight, which is taller than the plot when it is tilted.
 * zoom follows the web-map convention: scale = 256 * 2 ** zoom / (2 * Math.PI).
 */
export function applyView(projection: d3.GeoProjection, view: MapView, size: [number, number], fitTo: GeoJSON.GeoJsonObject): void {
  const { y, width, height } = groundRect(view.tilt, size)
  frameView(projection, view, [width, height], fitTo)
  moveDown(projection, y)
}

function paddingOf(view: MapView): number {
  const framesData = view.crop === 'data' && !view.fit
  return framesData ? DATA_PADDING : 0
}

/** What a framed target takes of the height of the plot, with its padding. */
export function framedHeight(projection: d3.GeoProjection, view: MapView, target: GeoJSON.FeatureCollection): number {
  const [[, top], [, bottom]] = d3.geoPath(projection).bounds(target)
  return (bottom - top) / (1 - 2 * paddingOf(view))
}

function frameView(projection: d3.GeoProjection, view: MapView, size: [number, number], fitTo: GeoJSON.GeoJsonObject): void {
  const padding = paddingOf(view)
  if (!isMovable(projection)) {
    const target = drawableTarget(projection, fitTo, false)
    fitWithin(projection, size, padding, target)
    return
  }
  const bounds = d3.geoBounds(fitTo as d3.GeoGeometryObjects)
  const isWorld = spansWorld(bounds)
  orientTo(projection, bounds)
  const target = drawableTarget(projection, fitTo, isWorld)
  const needsAim = isConic(projection) || isHemisphere(projection)
  if (needsAim && !isWorld) {
    fitAroundMiddle(projection, size, padding, target)
  }
  else {
    fitWithin(projection, size, padding, target)
  }
  const middle = middleOf(size)
  const center = view.center ?? projection.invert?.(middle)
  if (view.center) {
    rotateTo(projection, view.center)
  }
  if (view.zoom !== undefined) {
    projection.scale(scaleAt(view.zoom))
  }
  if (center && (view.center || view.zoom !== undefined)) {
    centerOn(projection, center, size)
  }
  dropOffScreen(projection, size)
}

function scaleAt(zoom: number): number {
  return TILE_SIZE * 2 ** zoom / (2 * Math.PI)
}

function centerOn(projection: d3.GeoProjection, center: [number, number], size: [number, number]): void {
  if (isConic(projection)) {
    setVisibleParallels(projection, center[1], size[1])
  }
  moveToMiddle(projection, center, middleOf(size))
}

/** Moves a framed view to another center and zoom, as if it had been applied with them. */
export function moveView(projection: d3.GeoProjection, { center, zoom }: { center: [number, number], zoom: number }, size: [number, number], tilt: number, pad?: number): void {
  const { y, width, height } = groundRect(tilt, size)
  const groundSize: [number, number] = [width, height]
  projection.clipExtent(null)
  rotateTo(projection, center)
  projection.scale(scaleAt(zoom))
  centerOn(projection, center, groundSize)
  dropOffScreen(projection, groundSize, pad)
  moveDown(projection, y)
}

/** Whether the author set the center or the scale, which some projections ignore. */
export function hasFixedView(projection: d3.GeoProjection, { center, zoom }: MapView): boolean {
  return isMovable(projection) && (center !== undefined || zoom !== undefined)
}

/** Shrinks an applied view, then moves it by an offset on the screen. */
export function shrinkView(projection: d3.GeoProjection, { ratio, offset }: ViewFit, size: [number, number], tilt: number): void {
  const { y, width, height } = groundRect(tilt, size)
  const [offsetX, offsetY] = offset
  const groundOffsetY = offsetY * height / size[1]
  moveDown(projection, -y)
  shrinkGround(projection, { ratio, offset: [offsetX, groundOffsetY] }, [width, height])
  moveDown(projection, y)
}

function shrinkGround(projection: d3.GeoProjection, { ratio, offset }: ViewFit, size: [number, number]): void {
  const movable = isMovable(projection)
  if (movable) {
    projection.clipExtent(null)
  }
  const [x, y] = projection.translate()
  const shrunkX = x * ratio + offset[0]
  const shrunkY = y * ratio + offset[1]
  projection.scale(projection.scale() * ratio).translate([shrunkX, shrunkY])
  if (movable) {
    dropOffScreen(projection, size)
  }
}

/** Negative on a plot smaller than a single tile of the world. */
export function zoomOf(projection: d3.GeoProjection): number {
  const worldSize = projection.scale() * 2 * Math.PI
  return Math.log2(worldSize / TILE_SIZE)
}

/** Current view as center + zoom, whatever way it was defined, with the zoom kept in its accepted range. Used by scenes and the editor. */
export function currentView(projection: d3.GeoProjection, size: [number, number]): { center: [number, number], zoom: number } {
  const middle = middleOf(size)
  // The composite US projection has gaps between its parts.
  const center = projection.invert?.(middle) ?? [0, 0]
  const zoom = zoomOf(projection)
  return { center, zoom: clamp(zoom, ...ZOOM_RANGE) }
}

export function reachesZoom(projection: d3.GeoProjection, size: [number, number], minZoom: number): boolean {
  const { zoom } = currentView(projection, size)
  return zoom >= minZoom - ZOOM_TOLERANCE
}
