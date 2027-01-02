import * as d3 from 'd3'
import { registerMapLayer, type MapContext } from './context'
import { continuousProjection, reachFrom, toLonLat, type Corner } from './inset'
import { labelSize, reserveBoxes, type LabelBox } from './labels'
import { currentView, isMovable, moveView, OFF_SCREEN_PAD, zoomOf } from './projection'
import { takenCorners } from './scale-bar'
import { groundPoint, groundRect, tiltPoint } from './tilt'
import { appendTouchArea, TOUCH_AREA_CLASS, TOUCH_SIZE } from './touch-area'

type Point = [number, number]

export interface ReaderView {
  center: [number, number]
  zoom: number
}

export interface MapViewDetail extends ReaderView {
  source: 'reader' | 'reset'
}

/** What a drawn map tells about the view the reader starts from. */
export interface AuthoredFrame {
  /** Of the plot in the SVG. */
  origin: Point
  /** Zoom of the view without the zoom set by the author. */
  fitZoom: () => number
  /** Names the part of the data the view is framed on, if any. */
  framedData: () => string
}

/** How to show the view the reader moved to. */
export interface ReaderDrawing {
  redraw: () => void
  /** Moves what is drawn by so many pixels. False when only a redraw will do. */
  slide: (shift: Point) => boolean
}

/** What the map showed when it was drawn, as the projection then follows the reader. */
interface DrawnView {
  view: ReaderView
  /** Of the center, on the ground. */
  point: Point
  /** The ground that was drawn. Undefined for the whole of it. */
  extent?: [Point, Point]
}

interface DrawnMap {
  ctx: MapContext
  origin: Point
  authored: ReaderView
  fittedZoom: number
  shown: DrawnView
}

interface Reader {
  svg: SVGSVGElement
  /** Tells whether two renders share the same authored view. */
  authoredKey: string
  /** Completes the key, once the map has been drawn. */
  framedData?: string
  drawing: ReaderDrawing
  view?: ReaderView
  drawn?: DrawnMap
  isWaitingForFrame: boolean
  isDragging: boolean
  /** Whether a drag went past the drawn ground, as opposed to a zoom, which needs a redraw each time. */
  isOutOfGround?: boolean
  isInGesture?: boolean
  /** Whether the map was moved since it was drawn, drawn wider than its plot or without all its labels, which the end of the gesture puts right. */
  isUnsettled: boolean
  /** Touch events go to the element first touched, even once a redraw has replaced it. */
  touched: Element[]
  hintTimer?: ReturnType<typeof setTimeout>
}

interface Control {
  name: string
  label: string
  icon: string
  run: (container: HTMLElement) => void
}

export const MAP_VIEW_EVENT = 'bc:mapview'

const INTERACTIVE_CLASS = 'bc-map--interactive'
export const CONTROLS_CLASS = 'bc-map__controls'
const HELD_CLASS = 'bc-map__held'
const HINT_CLASS = 'bc-map__hint'
/** Before every label, which then makes room. */
const ROOM_ORDER = 4
const CONTROLS_ORDER = 95
export const CONTROL_SIZE = 32
const CONTROL_GAP = 4
/** With a gap on each side, which the focus ring runs over. */
export const CONTROLS_ROW_HEIGHT = CONTROL_SIZE + 2 * CONTROL_GAP
const NARROW_BELOW_WIDTH = 480
const CORNER_RADIUS = 4
const BACKGROUND_FILL = 'var(--bc-map-legend-background, #fff)'
const BACKGROUND_STROKE = 'var(--bc-map-inset-frame, #b5b5b2)'
export const TEXT_COLOR = 'var(--bc-text-color, #555)'
const ICON_WIDTH = 2
const MARGIN = 12
/** In order of preference: an inset and a legend take two at most. */
const CORNERS: Corner[] = ['top-right', 'top-left', 'bottom-right']
const READER_ZOOM_RANGE: [number, number] = [0, 18]
const MAX_LEVELS_OUT = 3
const MAX_LEVELS_PER_NOTCH = 1
/** The projections stretch the most around the poles, which a center must keep away from. */
const MAX_CENTER_LATITUDE = 85
const PAN_SHARE = 0.15
const MAX_AIM_TURNS = 20
const AIM_TOLERANCE_PX = 0.01
const WHEEL_HINT = 'Use ctrl + scroll to zoom'
const TOUCH_HINT = 'Use two fingers to move the map'
const HINT_MS = 1500
const HINT_FONT_PX = 14
const HINT_PADDING_X = 10
const HINT_PADDING_Y = 6
const PAN_DIRECTIONS = new Map<string, Point>([
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, -1]],
  ['ArrowDown', [0, 1]],
])
const ZOOM_KEYS = new Map([['+', 1], ['=', 1], ['-', -1]])
const RESET_KEY = '0'
const PRESS_KEYS = ['Enter', ' ']

const CONTROLS: Control[] = [
  { name: 'zoom-in', label: 'Zoom in', icon: 'M10,16H22M16,10V22', run: container => zoomBy(container, 1) },
  { name: 'zoom-out', label: 'Zoom out', icon: 'M10,16H22', run: container => zoomBy(container, -1) },
  { name: 'reset', label: 'Reset view', icon: 'M11,12A6.5,6.5 0 1 1 9.5,16M11,7.5V12H15.5', run: container => setReaderView(container, undefined) },
]

const CONTROLS_LENGTH = CONTROLS.length * (CONTROL_SIZE + CONTROL_GAP) - CONTROL_GAP

const readers = new WeakMap<HTMLElement, Reader>()

function clamp(value: number, [min, max]: [number, number]): number {
  return Math.min(Math.max(value, min), max)
}

function middleOf({ width, height }: MapContext): Point {
  return [width / 2, height / 2]
}

/** Starts to follow the reader of a container. The view they moved to is kept as long as the authored one stays the same. */
export function trackReader(container: HTMLElement, svg: SVGSVGElement, authoredKey: string, drawing: ReaderDrawing): void {
  const previous = readers.get(container)
  const kept = previous?.authoredKey === authoredKey ? previous : undefined
  const touched = previous?.touched ?? []
  const isDragging = previous?.isDragging ?? false
  readers.set(container, { svg, authoredKey, drawing, view: kept?.view, framedData: kept?.framedData, isWaitingForFrame: false, isDragging, isUnsettled: false, touched })
}

export function forgetReader(container: HTMLElement): void {
  readers.delete(container)
  d3.select(container).on('.zoom', null)
}

/** Another chart type, or nothing at all, may have replaced the map since. */
function currentReader(container: HTMLElement): Reader | undefined {
  const reader = readers.get(container)
  return reader && container.contains(reader.svg) ? reader : undefined
}

/** The reader's transient view for a container, if they moved the map. `map.ts` applies it over the authored view. */
export function getReaderView(container: HTMLElement): ReaderView | undefined {
  return currentReader(container)?.view
}

/** Zoom of the map before the reader moved it. */
export function authoredZoom({ container, projection }: MapContext): number {
  const drawn = readers.get(container)?.drawn
  return drawn?.authored.zoom ?? zoomOf(projection)
}

function notify(container: HTMLElement, { center, zoom }: ReaderView, source: MapViewDetail['source']): void {
  const detail: MapViewDetail = { center, zoom, source }
  const event = new CustomEvent(MAP_VIEW_EVENT, { detail, bubbles: true })
  container.dispatchEvent(event)
}

/** The map takes over the focus of an element the redraw replaces, such as a legend item. */
function redrawNow(reader: Reader): void {
  const { svg } = reader.drawn!.ctx
  const hadFocus = hasFocus(svg)
  reader.isWaitingForFrame = false
  reader.isUnsettled = false
  reader.drawing.redraw()
  if (hadFocus && !hasFocus(svg)) {
    svg.focus({ preventScroll: true })
  }
}

/** Only mercator slides as a whole when its center moves: the other projections turn. */
function slidesAsWhole({ config }: MapContext): boolean {
  return config.projection === 'mercator'
}

function coversPlot([[left, top], [right, bottom]]: [Point, Point], [x, y]: Point, { config, width, height }: MapContext): boolean {
  const ground = groundRect(config.view.tilt, [width, height])
  const coversWidth = left + x <= 0 && right + x >= width
  const coversHeight = top + y <= ground.y && bottom + y >= ground.y + ground.height
  return coversWidth && coversHeight
}

/** How far the view is from the drawn one, in pixels. Undefined when what is drawn cannot show it. */
function shiftTo(drawn: DrawnMap, view: ReaderView): Point | undefined {
  const { ctx, shown } = drawn
  const { projection, config, width, height, readerTransform } = ctx
  if (view.zoom !== shown.view.zoom) {
    return undefined
  }
  if (!isMovable(projection)) {
    const { x, y } = flatZoom(drawn, view)
    return [x - readerTransform.x, y - readerTransform.y]
  }
  if (!slidesAsWhole(ctx)) {
    return undefined
  }
  const point = projection(shown.view.center)!
  const groundShift: Point = [point[0] - shown.point[0], point[1] - shown.point[1]]
  if (!shown.extent || !coversPlot(shown.extent, groundShift, ctx)) {
    return undefined
  }
  const { tilt } = config.view
  const [fromX, fromY] = tiltPoint(shown.point, tilt, [width, height])
  const [toX, toY] = tiltPoint(point, tilt, [width, height])
  return [toX - fromX, toY - fromY]
}

function slide({ drawn, view, drawing }: Reader): boolean {
  const shift = drawn && view && shiftTo(drawn, view)
  return shift !== undefined && drawing.slide(shift)
}

/** During a drag, moving what is drawn is enough until the end. */
function showView(reader: Reader): void {
  if (reader.isDragging && slide(reader)) {
    reader.isWaitingForFrame = false
    reader.isUnsettled = true
    return
  }
  reader.isOutOfGround = reader.isDragging && reader.view?.zoom === reader.drawn?.shown.view.zoom
  redrawNow(reader)
  reader.isOutOfGround = false
}

function setDragging(container: HTMLElement, isDragging: boolean): void {
  const reader = readers.get(container)
  if (reader) {
    reader.isDragging = isDragging
  }
}

function showNextFrame(reader: Reader): void {
  if (reader.isWaitingForFrame) {
    return
  }
  reader.isWaitingForFrame = true
  requestAnimationFrame(() => {
    if (reader.isWaitingForFrame) {
      showView(reader)
    }
  })
}

/** Whether to leave out what takes long to draw while the reader drags or zooms the map. It is drawn again at the end of the gesture then. */
export function postponeInGesture({ container }: Pick<MapContext, 'container'>): boolean {
  const reader = readers.get(container)
  if (!reader?.isInGesture) {
    return false
  }
  reader.isUnsettled = true
  return true
}

/** Draws the map in full where the gesture left it. The event tells that its elements are new. */
function endGesture(container: HTMLElement): void {
  setDragging(container, false)
  const reader = currentReader(container)
  if (!reader) {
    return
  }
  reader.isInGesture = false
  if (!reader.isUnsettled) {
    return
  }
  redrawNow(reader)
  if (reader.view) {
    notify(container, reader.view, 'reader')
  }
}

function clampZoom({ authored, fittedZoom }: DrawnMap, zoom: number): number {
  const [lowest, highest] = READER_ZOOM_RANGE
  const farthest = Math.max(lowest, fittedZoom - MAX_LEVELS_OUT)
  const min = Math.min(farthest, authored.zoom)
  const max = Math.max(highest, authored.zoom)
  return clamp(zoom, [min, max])
}

function isSameView(a: ReaderView, b: ReaderView): boolean {
  return a.zoom === b.zoom && a.center[0] === b.center[0] && a.center[1] === b.center[1]
}

function resetView(container: HTMLElement, reader: Reader, { authored }: DrawnMap): void {
  if (!reader.view) {
    return
  }
  reader.view = undefined
  notify(container, authored, 'reset')
  redrawNow(reader)
}

function isFiniteView({ center, zoom }: ReaderView): boolean {
  return [...center, zoom].every(Number.isFinite)
}

/**
 * Moves an interactive map. Undefined resets it to the authored view, at once; a move waits for the next frame.
 * A map that is still loading starts from the view, without an event. A view that is not finite is ignored.
 */
export function setReaderView(container: HTMLElement, view: ReaderView | undefined): void {
  const reader = currentReader(container)
  if (!reader || (view && !isFiniteView(view))) {
    return
  }
  if (!reader.drawn) {
    reader.view = view
    return
  }
  const { drawn } = reader
  if (!view) {
    resetView(container, reader, drawn)
    return
  }
  const next: ReaderView = { center: view.center, zoom: clampZoom(drawn, view.zoom) }
  if (isSameView(next, reader.view ?? drawn.authored)) {
    return
  }
  reader.view = next
  followView(drawn.ctx, next)
  notify(container, next, 'reader')
  showNextFrame(reader)
}

/** Keeps the projection up to date for the moves made before the next frame. */
function followView({ projection, config, width, height }: MapContext, view: ReaderView, pad?: number): void {
  if (isMovable(projection)) {
    moveView(projection, view, [width, height], config.view.tilt, pad)
  }
}

/** A drag that ran out of ground gets more for the moves to come, unless the tiles of the map only cover the plot. */
function groundPad(ctx: MapContext, { isOutOfGround }: Reader): number {
  const { config, width, height } = ctx
  const hasTiles = config.tiles !== 'none' || config.relief
  return isOutOfGround && slidesAsWhole(ctx) && !hasTiles ? Math.max(width, height) : OFF_SCREEN_PAD
}

function readDrawnView({ projection }: MapContext, view: ReaderView): DrawnView {
  const point = projection(view.center) ?? [0, 0]
  const extent = isMovable(projection) ? projection.clipExtent() ?? undefined : undefined
  return { view, point, extent }
}

/** The projection of a map that cannot be moved, without the gaps between the parts of a composite one. */
function flatProjection({ projection, basemap }: MapContext): d3.GeoProjection {
  return basemap?.entry.planar ? projection : continuousProjection(projection)
}

function flatZoom({ ctx, authored }: DrawnMap, view: ReaderView): d3.ZoomTransform {
  const { config, width, height } = ctx
  const project = flatProjection(ctx)
  const [x, y] = tiltPoint(project(view.center)!, config.view.tilt, [width, height])
  const [middleX, middleY] = middleOf(ctx)
  const scale = 2 ** (view.zoom - authored.zoom)
  return d3.zoomIdentity.translate(middleX - scale * x, middleY - scale * y).scale(scale)
}

/** What to draw over the authored view of a map whose projection cannot be moved. */
export function readerTransform(container: HTMLElement): d3.ZoomTransform {
  const reader = readers.get(container)
  if (!reader?.view || !reader.drawn || isMovable(reader.drawn.ctx.projection)) {
    return d3.zoomIdentity
  }
  return flatZoom(reader.drawn, reader.view)
}

function readAuthoredView(ctx: MapContext): ReaderView {
  const { projection, width, height } = ctx
  const zoom = zoomOf(projection)
  if (isMovable(projection)) {
    const { center } = currentView(projection, [width, height])
    return { center, zoom }
  }
  const [lon, lat] = flatProjection(ctx).invert!(middleOf(ctx))!
  return { center: [lon, lat], zoom }
}

/** Within a render, only assets that arrive late change the framed data: the reader keeps their view then. */
function followData(reader: Reader, framedData: string): void {
  const isNewRender = !reader.drawn && reader.framedData !== undefined
  if (isNewRender && reader.framedData !== framedData) {
    reader.view = undefined
  }
  reader.framedData = framedData
}

/** Takes the authored view just framed as the one to reset to, then moves the map to where the reader left it. */
export function applyReaderView(ctx: MapContext, { origin, fitZoom, framedData }: AuthoredFrame): void {
  const reader = readers.get(ctx.container)
  if (!reader) {
    return
  }
  followData(reader, framedData())
  const authored = readAuthoredView(ctx)
  const fittedZoom = reader.drawn?.fittedZoom ?? fitZoom()
  const drawn: DrawnMap = { ctx, origin, authored, fittedZoom, shown: readDrawnView(ctx, authored) }
  reader.drawn = drawn
  if (reader.view) {
    const { center, zoom } = reader.view
    reader.view = { center, zoom: clampZoom(drawn, zoom) }
    const pad = groundPad(ctx, reader)
    followView(ctx, reader.view, pad)
    reader.isUnsettled ||= pad > OFF_SCREEN_PAD
    drawn.shown = readDrawnView(ctx, reader.view)
  }
}

/** The center that brings a place to a point. Moving the center turns the projection, which moves the place again. */
function aimCenter(ctx: MapContext, place: Point, target: Point, { center: start, zoom }: ReaderView): Point {
  const { projection, config, width, height } = ctx
  const { tilt } = config.view
  const [middleX, middleY] = middleOf(ctx)
  const size: Point = [width, height]
  const [targetX, targetY] = groundPoint(target, tilt, size)
  let center = start
  for (let turn = 0; turn < MAX_AIM_TURNS; turn += 1) {
    moveView(projection, { center, zoom }, size, tilt)
    const [x, y] = projection(place)!
    const missX = x - targetX
    const missY = y - targetY
    if (Math.hypot(missX, missY) < AIM_TOLERANCE_PX) {
      return center
    }
    const next = reachFrom(projection, [middleX, middleY], [middleX + missX, middleY + missY])
    if (!next) {
      return center
    }
    const [lon, lat] = next
    center = [lon, clamp(lat, [-MAX_CENTER_LATITUDE, MAX_CENTER_LATITUDE])]
  }
  return center
}

function turnGlobe({ ctx }: DrawnMap, view: ReaderView, from: Point, to: Point, zoom: number): Point {
  const { projection, config, width, height } = ctx
  const ground = groundPoint(from, config.view.tilt, [width, height])
  const place = toLonLat(projection, ground)
  if (place) {
    return aimCenter(ctx, place, to, { center: view.center, zoom })
  }
  const [middleX, middleY] = middleOf(ctx)
  const target: Point = [middleX + to[0] - from[0], middleY + to[1] - from[1]]
  return aimCenter(ctx, view.center, target, { center: view.center, zoom })
}

/** The center stays on the authored map, which cannot be lost out of sight then. */
function slideMap(drawn: DrawnMap, view: ReaderView, from: Point, to: Point, zoom: number): Point {
  const { ctx, authored } = drawn
  const { config, width, height } = ctx
  const [heldX, heldY] = flatZoom(drawn, view).invert(from)
  const [middleX, middleY] = middleOf(ctx)
  const scale = 2 ** (zoom - authored.zoom)
  const x = clamp(heldX + (middleX - to[0]) / scale, [0, width])
  const y = clamp(heldY + (middleY - to[1]) / scale, [0, height])
  const ground = groundPoint([x, y], config.view.tilt, [width, height])
  const [lon, lat] = flatProjection(ctx).invert!(ground)!
  return [lon, lat]
}

/** Brings what is drawn at one point of the plot to another, zooming by so many levels on the way. */
function moveMap(container: HTMLElement, from: Point, to: Point, levels = 0): void {
  const reader = readers.get(container)
  if (!reader?.drawn) {
    return
  }
  const { drawn } = reader
  const view = reader.view ?? drawn.authored
  const zoom = clampZoom(drawn, view.zoom + levels)
  const move = isMovable(drawn.ctx.projection) ? turnGlobe : slideMap
  const center = move(drawn, view, from, to, zoom)
  setReaderView(container, { center, zoom })
}

function zoomBy(container: HTMLElement, levels: number): void {
  const reader = readers.get(container)
  const view = reader?.view ?? reader?.drawn?.authored
  if (view) {
    setReaderView(container, { center: view.center, zoom: view.zoom + levels })
  }
}

function panBy(container: HTMLElement, ctx: MapContext, [right, down]: Point): void {
  const middle = middleOf(ctx)
  const from: Point = [middle[0] + right * PAN_SHARE * ctx.width, middle[1] + down * PAN_SHARE * ctx.height]
  moveMap(container, from, middle)
}

function hasModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey
}

function handleKey(container: HTMLElement, event: KeyboardEvent): void {
  const drawn = readers.get(container)?.drawn
  const direction = PAN_DIRECTIONS.get(event.key)
  const levels = ZOOM_KEYS.get(event.key)
  const isHandled = direction || levels || event.key === RESET_KEY
  if (!drawn || !isHandled || hasModifier(event)) {
    return
  }
  event.preventDefault()
  if (direction) {
    panBy(container, drawn.ctx, direction)
  }
  else if (levels) {
    zoomBy(container, levels)
  }
  else {
    setReaderView(container, undefined)
  }
}

function hasFocus(svg: SVGSVGElement): boolean {
  const { activeElement } = svg.getRootNode() as Document | ShadowRoot
  return svg.contains(activeElement)
}

/** The wheel scrolls the page unless the reader clearly means the map. */
function isMeantForMap(svg: SVGSVGElement, event: WheelEvent): boolean {
  return event.ctrlKey || event.metaKey || hasFocus(svg)
}

function isOnControls({ target }: Event): boolean {
  return (target as Element).closest(`.${CONTROLS_CLASS}`) !== null
}

function countFingers(svg: SVGSVGElement, { touches }: TouchEvent): number {
  return [...touches].filter(({ target }) => svg.contains(target as Element)).length
}

/** One finger scrolls the page, as the wheel does. */
function acceptsGesture(svg: SVGSVGElement, event: MouseEvent | TouchEvent): boolean {
  if (event.type === 'wheel') {
    return isMeantForMap(svg, event as WheelEvent)
  }
  if (isOnControls(event)) {
    return false
  }
  if ('touches' in event) {
    return countFingers(svg, event) > 1
  }
  return !event.ctrlKey && !event.button
}

/** Centred on 0,0. */
function appendHint(enter: d3.Selection<d3.EnterElement, string, SVGGElement, unknown>, message: string) {
  const text = labelSize(message, HINT_FONT_PX)
  const width = text.width + 2 * HINT_PADDING_X
  const height = text.height + 2 * HINT_PADDING_Y
  const hint = enter.append('g')
    .attr('class', HINT_CLASS)
    .attr('pointer-events', 'none')
  hint.append('rect')
    .attr('x', -width / 2)
    .attr('y', -height / 2)
    .attr('width', width)
    .attr('height', height)
    .attr('rx', CORNER_RADIUS)
    .attr('fill', BACKGROUND_FILL)
    .attr('stroke', BACKGROUND_STROKE)
  hint.append('text')
    .attr('x', 0)
    .attr('y', 0)
    .attr('dy', '0.35em')
    .attr('text-anchor', 'middle')
    .attr('font-size', `${HINT_FONT_PX}px`)
    .attr('fill', TEXT_COLOR)
    .text(message)
  return hint
}

function showHint(reader: Reader, message: string): void {
  const { ctx } = reader.drawn!
  clearTimeout(reader.hintTimer)
  const hint = d3.select(ctx.plane.parentNode as SVGGElement)
    .selectAll<SVGGElement, string>(`g.${HINT_CLASS}`)
    .data([message], text => text)
    .join(enter => appendHint(enter, message))
  const [x, y] = middleOf(ctx)
  hint.attr('transform', `translate(${x},${y})`)
  reader.hintTimer = setTimeout(() => hint.remove(), HINT_MS)
}

/** Keeps the elements under the fingers in the page, or their events would no longer reach the map. */
function holdTouched(svg: SVGSVGElement, { touched }: Reader): void {
  const replaced = touched.filter(element => !svg.contains(element))
  if (replaced.length === 0) {
    return
  }
  const held = d3.select(svg)
    .selectAll(`g.${HELD_CLASS}`)
    .data([null])
    .join('g')
    .attr('class', HELD_CLASS)
    .attr('display', 'none')
    .node() as SVGGElement
  // A whole map may be among them, whose content would be found along with that of the new one.
  replaced.forEach(element => element.replaceChildren())
  held.append(...replaced)
}

function releaseTouched(reader: Reader): void {
  reader.touched = []
  reader.svg.querySelector(`g.${HELD_CLASS}`)?.remove()
}

/** Where the pointer is, or the middle of the fingers. */
function pointerOf(event: unknown, container: HTMLElement): Point {
  const pointers = d3.pointers(event, container).slice(0, 2)
  const x = d3.mean(pointers, pointer => pointer[0])!
  const y = d3.mean(pointers, pointer => pointer[1])!
  return [x, y]
}

/** From the container to the plot, wherever the map stands in the page by now. */
function toPlot(container: HTMLElement, { svg }: Reader, { origin }: DrawnMap, [x, y]: Point): Point {
  const { left, top } = container.getBoundingClientRect()
  const clientX = x + left + container.clientLeft
  const clientY = y + top + container.clientTop
  const [svgX, svgY] = d3.pointer({ clientX, clientY }, svg)
  return [svgX - origin[0], svgY - origin[1]]
}

/**
 * Each zoom event only tells how the map moves since the last one, as the projection does not move like a plain transform.
 * It listens to the container, as a render replaces the SVG, maybe in the middle of a gesture.
 */
function createZoom({ container, width, height }: MapContext): d3.ZoomBehavior<HTMLElement, unknown> {
  const zoom = d3.zoom<HTMLElement, unknown>()
  // Typed as a selection accessor, but the default one only reads the event.
  const wheelLevels = zoom.wheelDelta() as unknown as (event: WheelEvent) => number
  let last = d3.zoomIdentity
  return zoom
    .extent([[0, 0], [width, height]])
    .filter((event) => {
      const svg = currentReader(container)?.svg
      return svg !== undefined && svg.contains(event.target) && acceptsGesture(svg, event)
    })
    .wheelDelta((event: WheelEvent) => {
      const levels = wheelLevels(event)
      return clamp(levels, [-MAX_LEVELS_PER_NOTCH, MAX_LEVELS_PER_NOTCH])
    })
    .on('start', ({ transform, sourceEvent }) => {
      last = transform
      setDragging(container, sourceEvent?.type !== 'wheel')
    })
    .on('zoom', ({ transform, sourceEvent }) => {
      const pointer = pointerOf(sourceEvent, container)
      const previous = last.apply(transform.invert(pointer))
      const levels = Math.log2(transform.k / last.k)
      last = transform
      const reader = currentReader(container)
      if (!reader?.drawn) {
        return
      }
      reader.isInGesture = true
      const from = toPlot(container, reader, reader.drawn, previous)
      const to = toPlot(container, reader, reader.drawn, pointer)
      moveMap(container, from, to, levels)
    })
    .on('end', () => {
      d3.select(container).property('__zoom', d3.zoomIdentity)
      endGesture(container)
    })
}

function listenToReader(ctx: MapContext, reader: Reader): void {
  const { container, svg } = ctx
  const zoom = createZoom(ctx)
  d3.select(svg)
    .classed(INTERACTIVE_CLASS, true)
    .attr('tabindex', 0)
    .attr('role', 'group')
    .on('keydown.reader', event => handleKey(container, event))
    // Before those of the zoom, which stop the events it handles.
    .on('wheel.reader', (event) => {
      if (!isMeantForMap(svg, event)) {
        showHint(reader, WHEEL_HINT)
      }
    })
    .on('touchstart.reader', (event) => {
      if (!isOnControls(event)) {
        const fingers = [...event.changedTouches] as Touch[]
        const targets = fingers.map(({ target }) => target as Element)
        const onMap = targets.filter(target => svg.contains(target))
        currentReader(container)?.touched.push(...onMap)
      }
    })
    .on('touchmove.reader', (event) => {
      const current = currentReader(container)
      const isAlone = current?.touched.length === 1 && countFingers(svg, event) === 1
      if (isAlone && current.drawn) {
        showHint(current, TOUCH_HINT)
      }
    })
    .on('touchend.reader touchcancel.reader', (event) => {
      const current = currentReader(container)
      if (current && countFingers(svg, event) === 0) {
        releaseTouched(current)
      }
    })
  d3.select(container)
    .call(zoom)
    .on('dblclick.zoom', null)
}

function isShort({ height }: Pick<MapContext, 'height'>): boolean {
  return height < CONTROLS_LENGTH + 2 * MARGIN
}

export function isNarrow({ width }: Pick<MapContext, 'width'>): boolean {
  return width < NARROW_BELOW_WIDTH
}

/** Buttons over a narrow map would cover too much of it, unless it is too short to give up a row. */
export function needsControlsRow({ width, height }: Pick<MapContext, 'width' | 'height'>): boolean {
  const heightLeft = height - CONTROLS_ROW_HEIGHT
  return isNarrow({ width }) && !isShort({ height: heightLeft })
}

/** From the bottom right corner of the map to the buttons below it. */
export function controlsRowBelow([right, bottom]: Point): Point {
  return [right - CONTROLS_LENGTH - CONTROL_GAP, bottom + CONTROL_GAP]
}

/** A map too short or too narrow for a column of buttons sets them side by side. */
function isSideBySide(ctx: MapContext): boolean {
  return ctx.isNarrow || isShort(ctx)
}

function controlsBox(ctx: MapContext): LabelBox {
  const taken = takenCorners(ctx)
  const corner = CORNERS.find(name => !taken.includes(name))!
  const [width, height] = isSideBySide(ctx) ? [CONTROLS_LENGTH, CONTROL_SIZE] : [CONTROL_SIZE, CONTROLS_LENGTH]
  const marginY = Math.min(MARGIN, (ctx.height - height) / 2)
  const x = corner.endsWith('left') ? MARGIN : ctx.width - width - MARGIN
  const y = corner.startsWith('top') ? marginY : ctx.height - height - marginY
  return { x, y, width, height }
}

type ButtonSelection = d3.Selection<SVGGElement, unknown, null, undefined>

export function appendButton(parent: SVGGElement, label: string, width: number, press: () => void): ButtonSelection {
  const button = d3.select(parent)
    .append('g')
    .attr('role', 'button')
    .attr('tabindex', 0)
    .attr('aria-label', label)
    .on('click', press)
    .on('keydown', (event) => {
      if (PRESS_KEYS.includes(event.key)) {
        event.preventDefault()
        press()
      }
    })
  appendTouchArea(button, 'path')
  button.append('rect')
    .attr('width', width)
    .attr('height', CONTROL_SIZE)
    .attr('rx', CORNER_RADIUS)
    .attr('fill', BACKGROUND_FILL)
    .attr('stroke', BACKGROUND_STROKE)
  return button
}

function appendControl(parent: SVGGElement, container: HTMLElement, { name, label, icon, run }: Control): void {
  const button = appendButton(parent, label, CONTROL_SIZE, () => run(container))
  button.attr('class', `${CONTROLS_CLASS}__${name}`)
  button.append('path')
    .attr('d', icon)
    .attr('fill', 'none')
    .attr('stroke', TEXT_COLOR)
    .attr('stroke-width', ICON_WIDTH)
    .attr('stroke-linecap', 'round')
    .attr('stroke-linejoin', 'round')
}

/** Out of the plot, which each redraw replaces, so that a control keeps the focus. */
function appendControls({ svg, container }: MapContext): void {
  const group = d3.select(svg).append('g').attr('class', CONTROLS_CLASS).node()!
  CONTROLS.forEach(control => appendControl(group, container, control))
}

/** The buttons stand too close for 44 px each: the middle one takes the gaps, the others reach out of the group. */
function controlTouchArea(index: number, isRow: boolean): string {
  const across = (TOUCH_SIZE - CONTROL_SIZE) / 2
  const outward = TOUCH_SIZE - CONTROL_SIZE
  const extents = [[outward, 0], [CONTROL_GAP, CONTROL_GAP], [0, outward]]
  const [before, after] = extents[index]
  const [left, top] = isRow ? [before, across] : [across, before]
  const [right, bottom] = isRow ? [after, across] : [across, after]
  return `M${-left},${-top}H${CONTROL_SIZE + right}V${CONTROL_SIZE + bottom}H${-left}Z`
}

function cornerPlace(ctx: MapContext, [originX, originY]: Point): Point {
  const { x, y } = controlsBox(ctx)
  return [originX + x, originY + y]
}

/** In their row, or in a corner of the plot, whose origin is in the SVG. */
export function placeControls(ctx: MapContext, origin: Point): void {
  const [x, y] = ctx.controlsRow ?? cornerPlace(ctx, origin)
  const isRow = isSideBySide(ctx)
  const controls = d3.select(ctx.svg).select(`g.${CONTROLS_CLASS}`)
  controls
    .attr('transform', `translate(${x},${y})`)
    .selectAll('[role="button"]')
    .attr('transform', (_, index) => {
      const offset = index * (CONTROL_SIZE + CONTROL_GAP)
      return isRow ? `translate(${offset},0)` : `translate(0,${offset})`
    })
  controls
    .selectAll(`.${TOUCH_AREA_CLASS}`)
    .attr('d', (_, index) => controlTouchArea(index, isRow))
}

function drawControls(ctx: MapContext): void {
  const reader = readers.get(ctx.container)
  if (!reader?.drawn) {
    return
  }
  const { svg } = ctx
  const existing = svg.querySelector(`g.${CONTROLS_CLASS}`)
  if (!existing) {
    listenToReader(ctx, reader)
    appendControls(ctx)
  }
  placeControls(ctx, reader.drawn.origin)
  holdTouched(svg, reader)
}

function reserveRoom(ctx: MapContext): void {
  if (readers.has(ctx.container) && !ctx.controlsRow) {
    reserveBoxes(ctx, [controlsBox(ctx)])
  }
}

registerMapLayer('controls-room', reserveRoom, ROOM_ORDER, true)
registerMapLayer('controls', drawControls, CONTROLS_ORDER, true)
