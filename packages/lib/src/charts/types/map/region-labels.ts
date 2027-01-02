import chroma from 'chroma-js'
import * as d3 from 'd3'
import type { RegionFeature } from './basemaps'
import type { MapContext } from './context'
import { drawLabels, labelSize, MAP_BACKGROUND, overlaps, type LabelBox, type LabelCandidate } from './labels'
import { findRegion } from './match'
import { labelFill } from './tile-labels'
import { groundPoint, groundRect, tiltPoint } from './tilt'

type Point = [number, number]

export interface RegionLabel {
  feature: RegionFeature
  text: string
  /** Whether the text holds the name of the region. */
  hasName: boolean
  /** Color of the region under the label. */
  fill: string
}

/** A color drawn over regions, or over a part of them. */
export interface RegionCover {
  features: RegionFeature[]
  fill: string
  opacity: number
}

type ProjectedCover = Pick<RegionCover, 'fill' | 'opacity'> & {
  /** The rings of each feature. */
  outlines: Point[][][]
}

/** The overlay is new on each render, so what is over the regions never outlives it. */
const coversByOverlay = new WeakMap<SVGGElement, RegionCover[]>()
const marksByOverlay = new WeakMap<SVGGElement, LabelBox[]>()

/** Tells the region labels, drawn later, which colors go under them, from bottom to top. */
export function coverRegions({ overlay }: Pick<MapContext, 'overlay'>, covers: RegionCover[]): void {
  coversByOverlay.set(overlay, covers)
}

/** Keeps the region labels, and no others, off these marks. */
export function keepRegionLabelsOff({ overlay }: Pick<MapContext, 'overlay'>, marks: LabelBox[]): void {
  marksByOverlay.set(overlay, marks)
}

function largestPolygon({ path }: Pick<MapContext, 'path'>, { geometry }: RegionFeature): GeoJSON.Polygon | undefined {
  if (geometry.type === 'Polygon') {
    return geometry
  }
  if (geometry.type !== 'MultiPolygon') {
    return undefined
  }
  const polygons = geometry.coordinates.map((coordinates): GeoJSON.Polygon => ({ type: 'Polygon', coordinates }))
  return d3.greatest(polygons, polygon => path.area(polygon))
}

/** The rings as drawn: the projection may cut a polygon in several pieces. */
export function projectedRings({ projection }: MapContext, geometry: GeoJSON.Geometry): Point[][] {
  const rings: Point[][] = []
  const recorder: d3.GeoContext = {
    beginPath: () => {},
    moveTo: (x, y) => rings.push([[x, y]]),
    lineTo: (x, y) => rings.at(-1)?.push([x, y]),
    closePath: () => {},
    arc: () => {},
  }
  const trace = d3.geoPath(projection, recorder)
  trace(geometry)
  return rings
}

/** A point inside a hole is in two rings. */
export function contains(rings: Point[][], point: Point): boolean {
  const around = rings.filter(ring => d3.polygonContains(ring, point))
  return around.length % 2 === 1
}

function crossings(ring: Point[], y: number): number[] {
  return ring.flatMap(([x1, y1], index) => {
    const [x2, y2] = ring[(index + 1) % ring.length]
    const isCrossed = (y1 > y) !== (y2 > y)
    return isCrossed ? [x1 + (y - y1) / (y2 - y1) * (x2 - x1)] : []
  })
}

function middleOfLongestSpan(rings: Point[][], y: number): Point | undefined {
  const xs = rings.flatMap(ring => crossings(ring, y))
  const sorted = d3.sort(xs)
  const spans = d3.pairs(sorted).filter((_, index) => index % 2 === 0)
  const longest = d3.greatest(spans, ([start, end]) => end - start)
  return longest && [d3.mean(longest)!, y]
}

/** A point inside the largest part of the region, in its own coordinates: it stays put when the view moves. */
export function regionCentre(feature: RegionFeature): Point | undefined {
  const path = d3.geoPath()
  const polygon = largestPolygon({ path }, feature)
  if (!polygon) {
    return undefined
  }
  const rings = polygon.coordinates as Point[][]
  const centroid = path.centroid(polygon)
  return contains(rings, centroid) ? centroid : middleOfLongestSpan(rings, centroid[1])
}

/** Whether a place, in the coordinates of the region, is in any of its parts. */
export function isPlaceInRegion({ geometry }: RegionFeature, place: Point): boolean {
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') {
    return false
  }
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  return polygons.some(rings => contains(rings as Point[][], place))
}

/** The rings of the part that holds the centre of the region, on the screen. */
export function regionOutline(ctx: MapContext, feature: RegionFeature): Point[][] {
  const { config, width, height, readerTransform } = ctx
  const polygon = largestPolygon({ path: d3.geoPath() }, feature)
  const rings = polygon ? projectedRings(ctx, polygon) : []
  return rings.map(ring => ring.map((point) => {
    const upright = tiltPoint(point, config.view.tilt, [width, height])
    return readerTransform.apply(upright)
  }))
}

function holdsLabel({ config, readerTransform }: MapContext, rings: Point[][], centre: Point, text: string): boolean {
  const [x, y] = centre
  const label = labelSize(text)
  const { k } = readerTransform
  const { width, height } = groundRect(config.view.tilt, [label.width / k, label.height / k])
  const sides = [x - width / 2, x + width / 2]
  const edges = [y - height / 2, y + height / 2]
  const corners = d3.cross(sides, edges)
  return [centre, ...corners].every(point => contains(rings, point))
}

/** The widest place of each row of pixels of the region in sight, nearest to the centroid first. */
function rowCentres({ config, width, height, readerTransform }: MapContext, rings: Point[][], [, middle]: Point): Point[] {
  const { tilt } = config.view
  const [, sightTop] = groundPoint(readerTransform.invert([0, 0]), tilt, [width, height])
  const [, sightBottom] = groundPoint(readerTransform.invert([width, height]), tilt, [width, height])
  const ys = rings.flat().map(([, y]) => y)
  const top = Math.max(d3.min(ys)!, sightTop)
  const bottom = Math.min(d3.max(ys)!, sightBottom)
  const rows = d3.range(top, bottom, 1 / readerTransform.k)
  const nearestRows = d3.sort(rows, y => Math.abs(y - middle))
  const centres = nearestRows.map(y => middleOfLongestSpan(rings, y))
  return centres.filter(centre => centre !== undefined)
}

function isClearOfMarks({ overlay, config, width, height, readerTransform }: MapContext, centre: Point, text: string): boolean {
  const marks = marksByOverlay.get(overlay) ?? []
  const upright = tiltPoint(centre, config.view.tilt, [width, height])
  const [x, y] = readerTransform.apply(upright)
  const size = labelSize(text)
  const box = { x: x - size.width / 2, y: y - size.height / 2, ...size }
  return !marks.some(mark => overlaps(box, mark))
}

/**
 * The centroid, or the widest place beside it. Undefined when the label sticks out of both.
 * When marks cover them, the nearest row of the region with room for the label.
 */
function findCentre(ctx: MapContext, polygon: GeoJSON.Polygon, text: string, rings: Point[][]): Point | undefined {
  const holds = (centre: Point) => holdsLabel(ctx, rings, centre, text)
  const isClear = (centre: Point) => isClearOfMarks(ctx, centre, text)
  const centroid = ctx.path.centroid(polygon)
  const widest = middleOfLongestSpan(rings, centroid[1]) ?? centroid
  const usual = [centroid, widest].filter(holds)
  if (usual.length === 0) {
    return undefined
  }
  const clear = usual.find(isClear)
  if (clear) {
    return clear
  }
  const others = rowCentres(ctx, rings, centroid)
  return others.find(centre => isClear(centre) && holds(centre))
}

function projectCovers(ctx: MapContext): ProjectedCover[] {
  const covers = coversByOverlay.get(ctx.overlay) ?? []
  return covers.map(({ features, fill, opacity }) => {
    const outlines = features.map(({ geometry }) => projectedRings(ctx, geometry))
    return { outlines, fill, opacity }
  })
}

export function alphaOf(color: string): number {
  if (color === 'none') {
    return 0
  }
  return chroma.valid(color) ? chroma(color).alpha() : 1
}

function isOpaqueColor(color: string): boolean {
  return chroma.valid(color) && alphaOf(color) === 1
}

/** A color that follows the theme cannot be mixed here: the map background, which follows it too, stands for the result. */
export function mixColors(under: string, over: string, opacity: number): string {
  const alpha = alphaOf(over) * opacity
  if (alpha === 0) {
    return under
  }
  if (alpha === 1) {
    return over
  }
  if (!isOpaqueColor(under) || !chroma.valid(over)) {
    return MAP_BACKGROUND
  }
  const paint = chroma(over).alpha(1)
  return chroma.mix(under, paint, alpha, 'rgb').hex()
}

function groundColor(regionFill: string, covers: ProjectedCover[], point: Point): string {
  const above = covers.filter(({ outlines }) => outlines.some(rings => contains(rings, point)))
  return above.reduce((color, { fill, opacity }) => mixColors(color, fill, opacity), regionFill)
}

function toOverlay({ projection, project }: MapContext, point: Point): Point | null {
  const lonLat = projection.invert?.(point)
  return lonLat ? project(lonLat) : null
}

/** Undefined when the label does not fit inside its region: its color would not suit the neighbors. */
function toCandidate(ctx: MapContext, { feature, text, hasName, fill }: RegionLabel, covers: ProjectedCover[]): LabelCandidate | undefined {
  const polygon = largestPolygon(ctx, feature)
  if (!polygon) {
    return undefined
  }
  const rings = projectedRings(ctx, polygon)
  const centre = findCentre(ctx, polygon, text, rings)
  const anchor = centre && toOverlay(ctx, centre)
  if (!anchor) {
    return undefined
  }
  const priority = ctx.path.area(feature)
  const place = hasName ? feature : undefined
  const ground = groundColor(fill, covers, centre)
  return { id: feature.properties.id, text, anchor, priority, place, color: labelFill(ground), halo: ground }
}

/** On a map clipped to one region, the others are out of sight. */
export function clippedRegion({ basemap, config }: Pick<MapContext, 'basemap' | 'config'>): RegionFeature | undefined {
  const { clip } = config.view
  return clip ? findRegion(clip, basemap?.features ?? []) : undefined
}

export function drawRegionLabels(ctx: MapContext, labels: RegionLabel[]): void {
  const clipRegion = clippedRegion(ctx)
  const shown = labels.filter(({ feature }) => !clipRegion || feature === clipRegion)
  const covers = projectCovers(ctx)
  const candidates = shown.map(label => toCandidate(ctx, label, covers))
  const fitting = candidates.filter(candidate => candidate !== undefined)
  drawLabels(ctx, 'bc-map__region-labels', fitting)
}
