import chroma from 'chroma-js'
import * as d3 from 'd3'
import type { RegionFeature } from './basemaps'
import type { MapContext } from './context'
import { postponeInGesture } from './interaction'
import { arrangeInOverlay, drawPlacements, LABEL_FONT_PX, labelSize, MAP_BACKGROUND, overlaps, pointToBox, type LabelBox, type LabelCandidate, type Placement } from './labels'
import { findRegion } from './match'
import { placeRegionCallouts, type LinkedLabel } from './region-callouts'
import { CAPITAL_HEIGHT, labelFill } from './tile-labels'
import { groundPoint, groundRect, tiltPoint } from './tilt'

type Point = [number, number]
type Span = [number, number]
type LabelSize = Pick<LabelBox, 'width' | 'height'>

export interface RegionLabel {
  feature: RegionFeature
  text: string
  /** Whether the text holds the name of the region. */
  hasName: boolean
  /** The regions with data are labelled first. */
  hasData: boolean
  /** What to write where the text has no room, in order of preference. */
  shortTexts: string[]
  /** Color of the region under the label. */
  fill: string
}

/** A label with the largest part of its region, as projected. */
interface LabelledShape {
  label: RegionLabel
  rings: Point[][]
  centroid: Point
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

/** A plain loop: it runs over the whole outline for each row of a region. */
function crossings(ring: Point[], y: number): number[] {
  const xs: number[] = []
  let start = ring[ring.length - 1]
  for (const end of ring) {
    const isCrossed = (start[1] > y) !== (end[1] > y)
    if (isCrossed) {
      const ratio = (y - start[1]) / (end[1] - start[1])
      xs.push(start[0] + ratio * (end[0] - start[0]))
    }
    start = end
  }
  return xs
}

function spansAt(rings: Point[][], y: number): Span[] {
  const xs = rings.flatMap(ring => crossings(ring, y))
  const sorted = d3.sort(xs)
  return d3.pairs(sorted).filter((_, index) => index % 2 === 0)
}

function middleOfLongest(spans: Span[], y: number): Point | undefined {
  const longest = d3.greatest(spans, ([start, end]) => end - start)
  return longest && [d3.mean(longest)!, y]
}

function middleOfLongestSpan(rings: Point[][], y: number): Point | undefined {
  const spans = spansAt(rings, y)
  return middleOfLongest(spans, y)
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

/** The digits and capitals of a short text are not as tall as a line. */
function shortTextSize(text: string): LabelSize {
  const { width } = labelSize(text)
  return { width, height: LABEL_FONT_PX * CAPITAL_HEIGHT }
}

/** A value takes the same room alone as in place of a longer label. */
function sizeIn({ label }: LabelledShape, text: string): LabelSize {
  const isFull = text === label.text && label.hasName
  return isFull ? labelSize(text) : shortTextSize(text)
}

/** The room a label takes on the ground. */
function groundSize({ config, readerTransform }: MapContext, label: LabelSize): LabelSize {
  const { k } = readerTransform
  return groundRect(config.view.tilt, [label.width / k, label.height / k])
}

function holdsLabel(rings: Point[][], centre: Point, { width, height }: LabelSize): boolean {
  const [x, y] = centre
  const sides = [x - width / 2, x + width / 2]
  const edges = [y - height / 2, y + height / 2]
  const corners = d3.cross(sides, edges)
  return [centre, ...corners].every(point => contains(rings, point))
}

/** The middle of the widest room that the top and the bottom of a label share on this row. */
function middleOfRow(rings: Point[][], y: number, height: number): Point | undefined {
  const above = spansAt(rings, y - height / 2)
  const below = spansAt(rings, y + height / 2)
  const shared = d3.cross(above, below, ([start, end], [otherStart, otherEnd]): Span => {
    return [Math.max(start, otherStart), Math.min(end, otherEnd)]
  })
  return middleOfLongest(shared, y)
}

/** The widest place of each row of pixels of the region in sight, nearest to the centroid first. */
function* rowCentres(ctx: MapContext, { rings, centroid }: LabelledShape, size: LabelSize): Generator<Point> {
  const { config, width, height, readerTransform } = ctx
  const { tilt } = config.view
  const points = rings.flat()
  const [left = 0, right = 0] = d3.extent(points, ([x]) => x)
  const [first = 0, last = 0] = d3.extent(points, ([, y]) => y)
  if (right - left < size.width) {
    return
  }
  const [, sightTop] = groundPoint(readerTransform.invert([0, 0]), tilt, [width, height])
  const [, sightBottom] = groundPoint(readerTransform.invert([width, height]), tilt, [width, height])
  const top = Math.max(first, sightTop)
  const bottom = Math.min(last, sightBottom)
  const rows = d3.range(top, bottom, 1 / readerTransform.k)
  const roomy = rows.filter(row => row - size.height / 2 >= top && row + size.height / 2 <= bottom)
  for (const y of d3.sort(roomy, row => Math.abs(row - centroid[1]))) {
    const centre = middleOfRow(rings, y, size.height)
    if (centre) {
      yield centre
    }
  }
}

function isClearOfMarks({ overlay, config, width, height, readerTransform }: MapContext, centre: Point, text: string): boolean {
  const marks = marksByOverlay.get(overlay) ?? []
  if (marks.length === 0) {
    return true
  }
  const upright = tiltPoint(centre, config.view.tilt, [width, height])
  const [x, y] = readerTransform.apply(upright)
  const size = labelSize(text)
  const box = { x: x - size.width / 2, y: y - size.height / 2, ...size }
  return !marks.some(mark => overlaps(box, mark))
}

/** The centroid, the widest place beside it, or else the nearest row of the region with room for the label. */
function findCentre(ctx: MapContext, shape: LabelledShape, label: LabelSize, isClear: (centre: Point) => boolean = () => true): Point | undefined {
  const { rings, centroid } = shape
  const size = groundSize(ctx, label)
  const isFree = (centre: Point) => isClear(centre) && holdsLabel(rings, centre, size)
  const widest = middleOfLongestSpan(rings, centroid[1]) ?? centroid
  const usual = [centroid, widest].find(isFree)
  if (usual) {
    return usual
  }
  for (const centre of rowCentres(ctx, shape, size)) {
    if (isFree(centre)) {
      return centre
    }
  }
  return undefined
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

function toShape(ctx: MapContext, label: RegionLabel): LabelledShape | undefined {
  const polygon = largestPolygon(ctx, label.feature)
  if (!polygon) {
    return undefined
  }
  const rings = projectedRings(ctx, polygon)
  const centroid = ctx.path.centroid(polygon)
  return { label, rings, centroid }
}

/** Undefined when the text does not fit inside its region: its color would not suit the neighbors. */
function toCandidate(ctx: MapContext, shape: LabelledShape, text: string, covers: ProjectedCover[]): LabelCandidate | undefined {
  const { label: { feature, hasName, fill, text: fullText } } = shape
  const isShort = text !== fullText
  const centre = findCentre(ctx, shape, sizeIn(shape, text), point => isClearOfMarks(ctx, point, text))
  const anchor = centre && toOverlay(ctx, centre)
  if (!anchor) {
    return undefined
  }
  const priority = ctx.path.area(feature)
  const place = hasName && !isShort ? feature : undefined
  const ground = groundColor(fill, covers, centre)
  return { id: feature.properties.id, text, anchor, priority, place, color: labelFill(ground), halo: ground }
}

/** The first of the texts that fits inside each region. Leaves out the regions too small for all of them. */
function fitInside(ctx: MapContext, shapes: LabelledShape[], covers: ProjectedCover[], textsOf: (label: RegionLabel) => string[]): Map<LabelledShape, LabelCandidate> {
  const fitting = new Map<LabelledShape, LabelCandidate>()
  for (const shape of shapes) {
    for (const text of textsOf(shape.label)) {
      const candidate = toCandidate(ctx, shape, text, covers)
      if (candidate) {
        fitting.set(shape, candidate)
        break
      }
    }
  }
  return fitting
}

/** Whether the label is too large for its region, even without the marks over it. */
function isCramped(ctx: MapContext, shape: LabelledShape): boolean {
  const hasMarks = marksByOverlay.has(ctx.overlay)
  const size = sizeIn(shape, shape.label.text)
  return !hasMarks || !findCentre(ctx, shape, size)
}

function isInSight({ width, height }: MapContext, [x, y]: Point): boolean {
  return x >= 0 && y >= 0 && x <= width && y <= height
}

/** Undefined when the line would start out of sight or under a symbol. */
function toLinkedLabel(ctx: MapContext, { label, rings, centroid }: LabelledShape): LinkedLabel | undefined {
  const start = contains(rings, centroid) ? centroid : middleOfLongestSpan(rings, centroid[1])
  const anchor = start && toOverlay(ctx, start)
  const marks = marksByOverlay.get(ctx.overlay) ?? []
  const isHidden = !anchor || !isInSight(ctx, anchor) || marks.some(mark => pointToBox(anchor, mark) === 0)
  return isHidden ? undefined : { ...label, anchor }
}

/** Links to their regions the labels that are too large for them. */
function placeBeside(ctx: MapContext, shapes: LabelledShape[], clipRegion?: RegionFeature): Placement[] {
  const regions = clipRegion ? [clipRegion] : ctx.basemap?.features ?? []
  const marks = marksByOverlay.get(ctx.overlay) ?? []
  const labels = shapes.map(shape => toLinkedLabel(ctx, shape))
  const visible = labels.filter(label => label !== undefined)
  return placeRegionCallouts(ctx, visible, regions, marks)
}

/** Links the labels to their regions, or else shortens them to fit inside. */
function placeCramped(ctx: MapContext, shapes: LabelledShape[], covers: ProjectedCover[], clipRegion?: RegionFeature): Placement[] {
  const beside = placeBeside(ctx, shapes, clipRegion)
  const linkedIds = new Set(beside.map(({ candidate }) => candidate.id))
  const unlinked = shapes.filter(({ label }) => !linkedIds.has(label.feature.properties.id))
  const shortTexts = fitInside(ctx, unlinked, covers, label => label.shortTexts)
  const shortened = arrangeInOverlay(ctx, [...shortTexts.values()])
  return [...beside, ...shortened]
}

/** On a map clipped to one region, the others are out of sight. */
export function clippedRegion({ basemap, config }: Pick<MapContext, 'basemap' | 'config'>): RegionFeature | undefined {
  const { clip } = config.view
  return clip ? findRegion(clip, basemap?.features ?? []) : undefined
}

export function drawRegionLabels(ctx: MapContext, labels: RegionLabel[]): void {
  if (ctx.flight || ctx.isTurning) {
    return
  }
  const clipRegion = clippedRegion(ctx)
  const shown = labels.filter(({ feature }) => !clipRegion || feature === clipRegion)
  const covers = projectCovers(ctx)
  const shapes = shown.map(label => toShape(ctx, label)).filter(shape => shape !== undefined)
  const withData = shapes.filter(({ label }) => label.hasData)
  const withoutData = shapes.filter(({ label }) => !label.hasData)
  const fitting = fitInside(ctx, withData, covers, ({ text }) => [text])
  const inside = arrangeInOverlay(ctx, [...fitting.values()])
  // The labels of a tile basemap are codes already.
  const cramped = ctx.basemap?.entry.planar ? [] : withData.filter(shape => !fitting.has(shape) && isCramped(ctx, shape))
  const isPostponed = cramped.length > 0 && postponeInGesture(ctx)
  const squeezed = isPostponed ? [] : placeCramped(ctx, cramped, covers, clipRegion)
  const otherTexts = fitInside(ctx, withoutData, covers, ({ text }) => [text])
  const others = arrangeInOverlay(ctx, [...otherTexts.values()])
  drawPlacements(ctx, 'bc-map__region-labels', [...inside, ...squeezed, ...others])
}
