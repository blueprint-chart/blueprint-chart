import * as d3 from 'd3'
import { DEFAULT_TRANSITION_MS } from '../../motion'
import type { Margin } from '../../types'
import type { MapContext } from './context'
import { currentView, isMovable, moveView, zoomOf } from './projection'
import type { TileRule } from './tiles/tile-style'
import { groundPoint, tiltPoint } from './tilt'

type Point = [number, number]
type Size = [number, number]

export interface Camera {
  center: [number, number]
  zoom: number
  tilt: number
}

/** What a projection without a center shows: it only scales and slides. */
export interface FlatView {
  /** Views of two drawings have nothing in common. */
  drawing: string
  scale: number
  translate: Point
  tilt: number
}

export type ShotView = Camera | FlatView

export interface Shot {
  /** Undefined while a map turns into another drawing. */
  view: ShotView | undefined
  /** Room the legends and the list of annotations take around the plot. */
  inset: Margin
}

interface TakenShot extends Shot {
  svg: SVGSVGElement
}

/** Where the tiles were drawn, to hold them on their place while the camera moves. */
interface GroundAnchor {
  lonLat: Point
  point: Point
  scale: number
}

/** Of a line of the tiles, on the screen. */
type LineStyle = Pick<TileRule, 'width' | 'dash'>

const TILE_SIZE = 256
/** Mercator sends the poles to infinity. */
const MAX_LATITUDE = 85
const SAME_VIEW_TOLERANCE = 1e-6
const GEOGRAPHY = 'geography'
const MAX_FLIGHT_MS = 2000

const shots = new WeakMap<HTMLElement, TakenShot>()

function mercatorOf([lon, lat]: Point): Point {
  const latitude = Math.min(Math.max(lat, -MAX_LATITUDE), MAX_LATITUDE)
  const [x, y] = d3.geoMercatorRaw(lon * Math.PI / 180, latitude * Math.PI / 180)
  return [x, y]
}

function lonLatOf([x, y]: Point): Point {
  const [lambda, phi] = d3.geoMercatorRaw.invert!(x, y)
  const lon = lambda * 180 / Math.PI
  return [wrapLongitude(lon), phi * 180 / Math.PI]
}

/** Of a longitude at most one and a half turns away. */
function wrapLongitude(lon: number): number {
  return (lon + 540) % 360 - 180
}

/** In radians of longitude at the equator. */
function visibleWidth(zoom: number, [width]: Size): number {
  return width * 2 * Math.PI / (TILE_SIZE * 2 ** zoom)
}

function zoomFor(visible: number, size: Size): number {
  return Math.log2(visibleWidth(0, size) / visible)
}

function cameraPath(from: Camera, to: Camera, size: Size): d3.ZoomInterpolator {
  const [startX, startY] = mercatorOf(from.center)
  const nearestLon = from.center[0] + wrapLongitude(to.center[0] - from.center[0])
  const [endX, endY] = mercatorOf([nearestLon, to.center[1]])
  return d3.interpolateZoom(
    [startX, startY, visibleWidth(from.zoom, size)],
    [endX, endY, visibleWidth(to.zoom, size)],
  )
}

/** Smooth zoom-and-pan between two cameras (d3.interpolateZoom on centre and scale in mercator space, linear on tilt). t in 0..1. */
export function interpolateCamera(from: Camera, to: Camera, size: Size): (t: number) => Camera {
  const viewAt = cameraPath(from, to, size)
  const tiltAt = d3.interpolateNumber(from.tilt, to.tilt)
  return (t) => {
    if (t <= 0) {
      return from
    }
    if (t >= 1) {
      return to
    }
    const [x, y, visible] = viewAt(t)
    return { center: lonLatOf([x, y]), zoom: zoomFor(visible, size), tilt: tiltAt(t) }
  }
}

function interpolateFlatView(from: FlatView, to: FlatView): (t: number) => FlatView {
  const scaleAt = d3.interpolateNumber(from.scale, to.scale)
  const xAt = d3.interpolateNumber(from.translate[0], to.translate[0])
  const yAt = d3.interpolateNumber(from.translate[1], to.translate[1])
  const tiltAt = d3.interpolateNumber(from.tilt, to.tilt)
  return t => ({ drawing: to.drawing, scale: scaleAt(t), translate: [xAt(t), yAt(t)], tilt: tiltAt(t) })
}

function isCamera(view: ShotView): view is Camera {
  return 'center' in view
}

/** Whether one view leads to the other, which two drawings do not. */
export function isLinked(from: ShotView | undefined, to: ShotView | undefined): boolean {
  if (!from || !to) {
    return false
  }
  if (isCamera(from) || isCamera(to)) {
    return isCamera(from) && isCamera(to)
  }
  return from.drawing === to.drawing
}

/** Undefined when nothing leads from one view to the other. */
export function interpolateView(from: ShotView | undefined, to: ShotView | undefined, size: Size): ((t: number) => ShotView) | undefined {
  if (!from || !to || !isLinked(from, to)) {
    return undefined
  }
  if (isCamera(from)) {
    return interpolateCamera(from, to as Camera, size)
  }
  return interpolateFlatView(from, to as FlatView)
}

/** What is in the middle of the plot, and how much of the drawing is visible around it. */
function flatZoomView({ scale, translate: [x, y] }: FlatView, [width, height]: Size): d3.ZoomView {
  return [(width / 2 - x) / scale, (height / 2 - y) / scale, width / scale]
}

function flatPath(from: FlatView, to: FlatView, size: Size): d3.ZoomInterpolator {
  const start = flatZoomView(from, size)
  const end = flatZoomView(to, size)
  return d3.interpolateZoom(start, end)
}

/** Grows with the distance between two views that lead to each other. */
export function flightDuration(from: ShotView, to: ShotView, size: Size): number {
  const path = isCamera(from) ? cameraPath(from, to as Camera, size) : flatPath(from, to as FlatView, size)
  // d3 gives a negative duration to a path that only zooms in.
  const pathMs = Math.round(Math.abs(path.duration))
  const ms = Math.max(pathMs, DEFAULT_TRANSITION_MS)
  return Math.min(ms, MAX_FLIGHT_MS)
}

/** What a container shows now, even in the middle of a move. Undefined without a map. */
export function lastShot(container: HTMLElement): Shot | undefined {
  const shot = shots.get(container)
  return shot && container.contains(shot.svg) ? shot : undefined
}

/** Undefined without a map whose view can move. */
export function lastCamera(container: HTMLElement): Camera | undefined {
  const view = lastShot(container)?.view
  return view && isCamera(view) ? view : undefined
}

export function viewOf({ projection, readerTransform, basemap, config, width, height }: MapContext): ShotView {
  const { tilt } = config.view
  const size: Size = [width, height]
  if (isMovable(projection)) {
    const { center } = currentView(projection, size)
    return { center, zoom: zoomOf(projection), tilt }
  }
  const drawing = basemap?.entry.planar ? basemap.entry.id : GEOGRAPHY
  const scale = projection.scale() * readerTransform.k
  // The reader zooms the map once it is tilted, unlike the projection.
  const origin = tiltPoint(projection.translate(), tilt, size)
  const zoomedOrigin = readerTransform.apply(origin)
  const translate = groundPoint(zoomedOrigin, tilt, size)
  return { drawing, scale, translate, tilt }
}

export function aimProjection(projection: d3.GeoProjection, view: ShotView, size: Size): void {
  if (isCamera(view)) {
    moveView(projection, view, size, view.tilt)
    return
  }
  projection.scale(view.scale).translate(view.translate)
}

export function rememberShot({ container, svg }: MapContext, { view, inset }: Shot): void {
  shots.set(container, { svg, view, inset })
}

export function isSameInset(a: Margin, b: Margin): boolean {
  const differences = [a.top - b.top, a.right - b.right, a.bottom - b.bottom, a.left - b.left]
  return differences.every(difference => Math.abs(difference) < SAME_VIEW_TOLERANCE)
}

function numbersOf(view: ShotView): number[] {
  return isCamera(view) ? [...view.center, view.zoom, view.tilt] : [...view.translate, view.scale, view.tilt]
}

/** Of two views that lead to each other. */
export function isSameView(a: ShotView, b: ShotView): boolean {
  const end = numbersOf(b)
  const differences = numbersOf(a).map((value, index) => value - end[index])
  return differences.every(difference => Math.abs(difference) < SAME_VIEW_TOLERANCE)
}

/** Draws the outline of marks for each frame of a camera move. */
export function followOutlines<D>(ctx: MapContext, parent: SVGGElement, selector: string, outlineOf: (frame: MapContext, datum: D) => string): void {
  ctx.flight?.push((frame, time) => {
    const marks = d3.select(parent).selectAll<SVGPathElement, D>(selector)
    // The marks of the previous scene already have the outline to start from, unless the reader zoomed them along with the plane.
    const hasOutlines = time === 0 && isMovable(frame.projection)
    const moved = hasOutlines ? marks.filter(':not([d])') : marks
    moved.attr('d', datum => outlineOf(frame, datum))
  })
}

function translationOf(mark: SVGGElement): Point | undefined {
  const transform = mark.getAttribute('transform')
  if (!transform || mark.getAttribute('display') === 'none') {
    return undefined
  }
  const [x, y] = transform.slice('translate('.length, -1).split(',').map(Number)
  return [x, y]
}

/** Keeps marks on their place for each frame of a camera move. One that was drawn elsewhere, such as a cluster, gets there little by little. */
export function followPlaces<D extends { lonLat: Point }>(ctx: MapContext, group: SVGGElement, selector: string): void {
  const shifts = new Map<SVGGElement, Point>()
  ctx.flight?.push((frame, time) => {
    d3.select(group).selectAll<SVGGElement, D>(selector).each(({ lonLat }, index, marks) => {
      const mark = marks[index]
      const point = frame.project(lonLat)
      if (!shifts.has(mark)) {
        const start = translationOf(mark)
        shifts.set(mark, start && point ? [start[0] - point[0], start[1] - point[1]] : [0, 0])
      }
      if (!point) {
        mark.setAttribute('display', 'none')
        return
      }
      const [shiftX, shiftY] = shifts.get(mark)!
      const left = 1 - time
      mark.removeAttribute('display')
      mark.setAttribute('transform', `translate(${point[0] + shiftX * left},${point[1] + shiftY * left})`)
    })
  })
}

export function groundAnchor({ projection, width, height }: MapContext): GroundAnchor {
  const point: Point = [width / 2, height / 2]
  const lonLat = projection.invert!(point)!
  return { lonLat, point, scale: projection.scale() }
}

function scaleDash(dash: string, ratio: number): string {
  const lengths = dash.split(',').map(length => Number(length) / ratio)
  return lengths.join()
}

/** Lines keep their width and dashes on the screen, whatever the scale of their group. */
function holdLines(group: Element, ratio: number): void {
  d3.select(group)
    .selectAll<SVGPathElement, LineStyle>('path[stroke]')
    .attr('stroke-width', ({ width }) => width === undefined ? null : width / ratio)
    .attr('stroke-dasharray', ({ dash }) => dash === undefined ? null : scaleDash(dash, ratio))
}

/** Moves and scales the tiles of the previous scene, which only a new drawing would put exactly on their place. */
export function holdGround({ projection }: MapContext, groups: Element[]): void {
  for (const group of groups) {
    const { lonLat, point, scale } = d3.select<Element, GroundAnchor>(group).datum()
    const [x, y] = projection(lonLat)!
    const ratio = projection.scale() / scale
    group.setAttribute('transform', `translate(${x - ratio * point[0]},${y - ratio * point[1]}) scale(${ratio})`)
    holdLines(group, ratio)
  }
}
