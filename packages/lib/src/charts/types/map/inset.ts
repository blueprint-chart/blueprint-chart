import * as d3 from 'd3'
import { needAsset } from '../../../render/assets'
import { ensureClipPath } from '../../clip-path-helper'
import { DEFAULT_COLORS } from '../../palettes'
import { loadBasemap, peekMapBasemap, type Basemap } from './basemaps'
import { DEFAULT_INSET_PROJECTION, INSET_CORNERS, INSET_SIZE_RANGE, layersOf, parseInRange, readInsetConfig, type MapConfig, type MapView } from './config'
import { registerMapLayer, type MapContext } from './context'
import { drawnTileStyle } from './ink'
import { crosses, MAP_BACKGROUND, overlaps, reserveBoxes, type LabelBox, type Line } from './labels'
import { findRegion } from './match'
import { applyView, canDraw, createProjection, currentView, isHemisphere, isMovable, viewTarget } from './projection'
import { BORDER_STROKE, BORDER_WIDTH, LAND_FILL } from './regions'
import { groundPoint, groundRect, tiltPoint } from './tilt'

type Point = [number, number]
type Size = [number, number]

/** The inset ready to be drawn. */
interface InsetPlan {
  box: LabelBox
  projection: d3.GeoProjection
  basemap: Basemap
}

interface InsetColors {
  background: string
  frame: string
  land: string
  border: string
}

export type Corner = typeof INSET_CORNERS[number]

export interface PlacedInset {
  corner: Corner
  box: LabelBox
}

const DEFAULT_CORNER: Corner = 'bottom-right'
/** Before every label, which then makes room. */
const ROOM_ORDER = 4
const INSET_ORDER = 80
/** In percent of the width of the map. */
const DEFAULT_SIZE = 25
const MIN_WIDTH = 96
const MARGIN = 12
const PADDING = 4
const FRAME_WIDTH = 1
const FRAME_STROKE = 'var(--bc-map-inset-frame, #b5b5b2)'
const EXTENT_WIDTH = 1.5
const MIN_EXTENT_SIZE = 6
const SAMPLES_PER_EDGE = 24
/** Each step halves the distance to the edge of the globe. */
const EDGE_SEARCH_STEPS = 24
const ROUND_TRIP_TOLERANCE = 0.5
const SPHERE: d3.GeoSphere = { type: 'Sphere' }

/** The composite US projection sends its corners to Alaska and Hawaii, unlike the one it draws the mainland with. */
export function continuousProjection(projection: d3.GeoProjection): d3.GeoProjection {
  if (isMovable(projection)) {
    return projection
  }
  const mainland = d3.geoAlbers()
  return mainland.scale(projection.scale()).translate(projection.translate())
}

/** Undefined outside the globe, where inverting a projection still gives some coordinates, but those of another place. */
export function toLonLat(projection: d3.GeoProjection, point: Point): Point | undefined {
  const lonLat = projection.invert?.(point)
  const back = lonLat && projection(lonLat)
  if (!lonLat || !back) {
    return undefined
  }
  const distance = Math.hypot(back[0] - point[0], back[1] - point[1])
  return distance < ROUND_TRIP_TOLERANCE ? lonLat : undefined
}

/** The point itself, or the edge of the globe on the way to it. */
export function reachFrom(projection: d3.GeoProjection, middle: Point, point: Point): Point | undefined {
  const target = toLonLat(projection, point)
  if (target) {
    return target
  }
  const pointAt = d3.interpolateArray(middle, point)
  let reached = toLonLat(projection, middle)
  let share = 0
  for (let step = 1; step <= EDGE_SEARCH_STEPS; step += 1) {
    const nextShare = share + 2 ** -step
    const [x, y] = pointAt(nextShare)
    const lonLat = toLonLat(projection, [x, y])
    if (lonLat) {
      reached = lonLat
      share = nextShare
    }
  }
  return reached
}

/** Clockwise, which is how d3 tells the inside of a polygon from the rest of the globe. */
function edgePoints([[left, top], [right, bottom]]: [Point, Point]): Point[] {
  const corners: Point[] = [[left, top], [right, top], [right, bottom], [left, bottom], [left, top]]
  const shares = d3.range(SAMPLES_PER_EDGE).map(index => index / SAMPLES_PER_EDGE)
  return d3.pairs(corners).flatMap(([start, end]) => {
    const pointAt = d3.interpolateArray(start, end)
    return shares.map((share): Point => {
      const [x, y] = pointAt(share)
      return [x, y]
    })
  })
}

/** The part of the ground in sight the globe reaches. */
function globeBounds(projection: d3.GeoProjection, size: Size, tilt: number): [Point, Point] {
  const { y, width, height } = groundRect(tilt, size)
  const [[west, north], [east, south]] = d3.geoPath(projection).bounds(SPHERE)
  return [
    [Math.max(west, 0), Math.max(north, y)],
    [Math.min(east, width), Math.min(south, y + height)],
  ]
}

/** The main map's visible extent as a lon/lat polygon (sampled along the plot edges, so it is right under any projection). */
export function viewExtent(projection: d3.GeoProjection, size: Size, tilt = 0): GeoJSON.Polygon {
  const continuous = continuousProjection(projection)
  const bounds = globeBounds(continuous, size, tilt)
  const [[left, top], [right, bottom]] = bounds
  const middle: Point = [(left + right) / 2, (top + bottom) / 2]
  const reached = edgePoints(bounds).map(point => reachFrom(continuous, middle, point))
  const ring = reached.filter(point => point !== undefined)
  return { type: 'Polygon', coordinates: [[...ring, ...ring.slice(0, 1)]] }
}

function insetProp(ctx: MapContext, key: string): string | number | undefined {
  const [layer] = layersOf(ctx.config, 'inset')
  return layer?.props[key]
}

/** The room inside the padding, with the tallest height allowed. */
function availableSize(ctx: MapContext): Size {
  const percent = parseInRange(insetProp(ctx, 'size'), INSET_SIZE_RANGE) ?? DEFAULT_SIZE
  const requested = Math.max(ctx.width * percent / 100, MIN_WIDTH)
  const width = Math.min(requested, ctx.width - 2 * MARGIN) - 2 * PADDING
  const height = ctx.height - ctx.noticeHeight - 2 * (MARGIN + PADDING)
  return [width, Math.min(width, height)]
}

function requestedCorner(ctx: MapContext): Corner {
  const position = insetProp(ctx, 'position')
  return INSET_CORNERS.find(name => name === position) ?? DEFAULT_CORNER
}

/** Where an inset goes, if there is one. */
export function insetCorner(ctx: MapContext): Corner {
  return ctx.inset?.corner ?? requestedCorner(ctx)
}

function cornerBox(ctx: MapContext, corner: Corner, [innerWidth, innerHeight]: Size): LabelBox {
  const width = innerWidth + 2 * PADDING
  const height = innerHeight + 2 * PADDING
  const x = corner.endsWith('left') ? MARGIN : ctx.width - width - MARGIN
  const y = corner.startsWith('top') ? MARGIN : ctx.height - ctx.noticeHeight - height - MARGIN
  return { x, y, width, height }
}

function chooseProjection({ projection: name }: MapConfig, basemap: Basemap, target: GeoJSON.FeatureCollection): d3.GeoProjection {
  const projection = createProjection(name)
  const isDrawn = target.features.some(feature => canDraw(projection, basemap, feature))
  return isDrawn ? projection : createProjection(DEFAULT_INSET_PROJECTION)
}

/** Frames the region to fit or the whole basemap. A globe turns to the main map instead, or it could show the other side. */
function frameInset(ctx: MapContext, config: MapConfig, basemap: Basemap, size: Size): { projection: d3.GeoProjection, height: number } {
  const target = viewTarget(basemap, config.view, [], [])
  const projection = chooseProjection(config, basemap, target)
  const hasFit = config.view.fit && findRegion(config.view.fit, basemap.features)
  const isGlobe = isMovable(projection) && isHemisphere(projection)
  if (isGlobe && !hasFit) {
    const { center } = currentView(ctx.projection, [ctx.width, ctx.height])
    const view: MapView = { ...config.view, center }
    applyView(projection, view, size, SPHERE as unknown as GeoJSON.GeoJsonObject)
    return { projection, height: size[1] }
  }
  applyView(projection, config.view, size, target)
  const [[, top], [, bottom]] = d3.geoPath(projection).bounds(target)
  return { projection, height: Math.min(bottom - top, size[1]) }
}

/** Undefined until its basemap is loaded, and when it cannot be drawn. */
function planInset(ctx: MapContext): InsetPlan | undefined {
  const config = readInsetConfig(ctx.config)
  const state = config && peekMapBasemap(config)
  const available = availableSize(ctx)
  const hasRoom = available.every(length => length > 0)
  if (state?.status !== 'ready' || state.value.entry.planar || !hasRoom) {
    return undefined
  }
  const basemap = state.value
  const { height } = frameInset(ctx, config!, basemap, available)
  const size: Size = [available[0], height]
  const { projection } = frameInset(ctx, config!, basemap, size)
  const corner = insetCorner(ctx)
  return { box: cornerBox(ctx, corner, size), projection, basemap }
}

/** Prefers the requested corner, then one where the inset hides nothing. Hiding a line is better than hiding a mark, and a mark better than the legend. */
export function placeInset(ctx: MapContext, legend: LabelBox | undefined, marks: LabelBox[], lines: Line[]): PlacedInset | undefined {
  const plan = planInset(ctx)
  if (!plan) {
    return undefined
  }
  const size: Size = [plan.box.width - 2 * PADDING, plan.box.height - 2 * PADDING]
  const requested = requestedCorner(ctx)
  const corners = [requested, ...INSET_CORNERS.filter(corner => corner !== requested)]
  const places = corners.map(corner => ({ corner, box: cornerBox(ctx, corner, size) }))
  const besideLegend = places.filter(({ box }) => !legend || !overlaps(box, legend))
  const besideMarks = besideLegend.filter(({ box }) => !marks.some(mark => overlaps(box, mark)))
  const clear = besideMarks.find(({ box }) => !lines.some(line => crosses(line, box)))
  return clear ?? besideMarks[0] ?? besideLegend[0] ?? places[0]
}

/** Also true while its basemap loads, or its credit would come and go. */
export function isInsetShown(ctx: MapContext): boolean {
  const config = readInsetConfig(ctx.config)
  const status = config && peekMapBasemap(config).status
  const isLoading = status === 'idle' || status === 'loading'
  return isLoading || ctx.inset !== undefined
}

/** Whether a point of the plot is covered by the inset, which shows other places than the map under it. */
export function isOverInset(ctx: MapContext, [x, y]: Point): boolean {
  const box = ctx.inset?.box
  if (!box) {
    return false
  }
  const isInWidth = x >= box.x && x <= box.x + box.width
  const isInHeight = y >= box.y && y <= box.y + box.height
  return isInWidth && isInHeight
}

/** Says what is missing, and asks for a basemap that is not loaded yet. */
function noticeIssues(ctx: MapContext, config: MapConfig): void {
  const state = peekMapBasemap(config)
  if (state.status === 'error') {
    ctx.notice(state.error)
    return
  }
  if (state.status !== 'ready') {
    needAsset(ctx.container, loadBasemap(config.basemap))
    return
  }
  const { entry, features } = state.value
  if (entry.planar) {
    ctx.notice('Insets need a geographic basemap')
    return
  }
  const { fit } = config.view
  if (fit && !findRegion(fit, features)) {
    ctx.notice(`Region "${fit}" not found`)
  }
}

function markerOutline([x, y]: Point): string {
  const half = MIN_EXTENT_SIZE / 2
  const [left, right] = [x - half, x + half]
  const [top, bottom] = [y - half, y + half]
  return `M${left},${top}L${right},${top}L${right},${bottom}L${left},${bottom}Z`
}

/** Measured on the globe: once projected, an extent across the antimeridian would look as wide as the world. */
function isTiny(extent: GeoJSON.Polygon, center: Point, projection: d3.GeoProjection): boolean {
  const [ring] = extent.coordinates as Point[][]
  const reach = d3.max(ring, point => d3.geoDistance(center, point)) ?? 0
  return 2 * reach * projection.scale() < MIN_EXTENT_SIZE
}

/** The projection of the map as the reader sees it, even one that cannot be moved, whose plane is scaled instead. */
function visibleProjection({ projection, readerTransform, config, width, height }: MapContext): d3.GeoProjection {
  if (readerTransform === d3.zoomIdentity) {
    return projection
  }
  const { tilt } = config.view
  const size: Size = [width, height]
  const visible = continuousProjection(projection)
  const scale = visible.scale() * readerTransform.k
  const origin = tiltPoint(visible.translate(), tilt, size)
  const movedOrigin = readerTransform.apply(origin)
  const translate = groundPoint(movedOrigin, tilt, size)
  return visible.scale(scale).translate(translate)
}

/** Empty when the inset does not show the place of the main map. */
function extentOutline(ctx: MapContext, projection: d3.GeoProjection): string {
  const size: Size = [ctx.width, ctx.height]
  const path = d3.geoPath(projection)
  const visible = visibleProjection(ctx)
  const extent = viewExtent(visible, size, ctx.config.view.tilt)
  const { center } = currentView(visible, size)
  if (!isTiny(extent, center, projection)) {
    return path(extent) ?? ''
  }
  const [x, y] = path.centroid({ type: 'Point', coordinates: center })
  return Number.isFinite(x) && Number.isFinite(y) ? markerOutline([x, y]) : ''
}

/** Tiles keep their own colors whatever the theme of the page, and the inset lies on them. */
function insetColors(ctx: MapContext): InsetColors {
  const style = drawnTileStyle(ctx)
  if (!style) {
    return { background: MAP_BACKGROUND, frame: FRAME_STROKE, land: LAND_FILL, border: BORDER_STROKE }
  }
  const { background, frame, land } = style
  return { background, frame, land, border: background }
}

function drawFrame(group: SVGGElement, box: LabelBox, { background, frame }: InsetColors): void {
  d3.select(group)
    .append('rect')
    .attr('class', 'bc-map__inset__frame')
    .attr('x', box.x)
    .attr('y', box.y)
    .attr('width', box.width)
    .attr('height', box.height)
    .attr('fill', background)
    .attr('stroke', frame)
    .attr('stroke-width', FRAME_WIDTH)
}

/** Clipped on its own, or half of the frame would be cut too. */
function appendContent({ svg, container }: MapContext, group: SVGGElement, { x, y, width, height }: LabelBox): SVGGElement {
  const edge = FRAME_WIDTH / 2
  const corner = edge - PADDING
  const id = ensureClipPath(svg, container, 'map-inset', { x: corner, y: corner, width: width - FRAME_WIDTH, height: height - FRAME_WIDTH })
  const content = d3.select(group)
    .append('g')
    .attr('transform', `translate(${x + PADDING},${y + PADDING})`)
    .attr('clip-path', `url(#${id})`)
  return content.node()!
}

function drawLand(content: SVGGElement, { projection, basemap }: InsetPlan, colors: InsetColors): void {
  const land: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: basemap.features }
  d3.select(content)
    .append('path')
    .attr('class', 'bc-map__inset__land')
    .attr('d', d3.geoPath(projection)(land) ?? '')
    .attr('fill', colors.land)
    .attr('stroke', colors.border)
    .attr('stroke-width', BORDER_WIDTH)
}

function drawExtent(ctx: MapContext, content: SVGGElement, { projection }: InsetPlan): void {
  const [color] = ctx.options.colors ?? DEFAULT_COLORS
  d3.select(content)
    .append('path')
    .attr('class', 'bc-map__inset__extent')
    .attr('d', extentOutline(ctx, projection))
    .attr('fill', 'none')
    .attr('stroke', color)
    .attr('stroke-width', EXTENT_WIDTH)
}

function drawInset(ctx: MapContext): void {
  const config = readInsetConfig(ctx.config)
  if (config) {
    noticeIssues(ctx, config)
  }
  const plan = planInset(ctx)
  if (!plan) {
    return
  }
  const group = d3.select(ctx.overlay).append('g').attr('class', 'bc-map__inset').node()!
  const colors = insetColors(ctx)
  drawFrame(group, plan.box, colors)
  const content = appendContent(ctx, group, plan.box)
  drawLand(content, plan, colors)
  drawExtent(ctx, content, plan)
}

function reserveRoom(ctx: MapContext): void {
  if (ctx.inset) {
    reserveBoxes(ctx, [ctx.inset.box])
  }
}

registerMapLayer('inset-room', reserveRoom, ROOM_ORDER, true)
registerMapLayer('inset', drawInset, INSET_ORDER)
