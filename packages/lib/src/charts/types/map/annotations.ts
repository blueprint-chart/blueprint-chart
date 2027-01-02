import * as d3 from 'd3'
import { AnnotationKind } from '../../../enums'
import { featureJoin, getSceneTransition } from '../../../transitions'
import { contentSize } from '../../canvas/canvas'
import { containerId } from '../../clip-path-helper'
import { resolveBackgroundColor } from '../../contrast'
import { annotationLinePoints, annotationTextBox, renderAnnotations, type AnnotationContext } from '../../plugins/annotations'
import type { AnnotationConfig, PointAnnotationConfig } from '../../types'
import type { RegionFeature } from './basemaps'
import { parseLonLat } from './config'
import { raiseLayerGroup, registerMapLayer, type MapContext } from './context'
import { coveringBoxes, isBoxCovered, isPointCovered } from './cover'
import { groundInk } from './ink'
import { endBefore, MAP_BACKGROUND, overlaps, reserveBoxes, type LabelBox, type Line } from './labels'
import { findRegion } from './match'
import { clippedRegion, contains, isPlaceInRegion, regionCentre, regionOutline } from './region-labels'
import { afterJoin, drawnDot } from './regions'
import { DOT_RADIUS } from './small-regions'
import { endBeforeMark, endBeforeSymbols, gapToSymbol } from './symbol-gap'
import { allSymbols, isInView, type SymbolDatum } from './symbols'
import { tileCodeBox } from './tile-labels'
import { tiltPoint } from './tilt'

type Point = [number, number]

/** An annotation of the list whose place is in view. */
interface ListedAnnotation {
  annotation: PointAnnotationConfig
  key: string
  text: string
  anchor: Point
}

/** The dot that stands for an annotation whose text is in the list below the map. */
interface AnnotationRef extends ListedAnnotation {
  number: number
  x: number
  y: number
  /** Where the line from a dot beside its place ends. */
  lineEnd?: Point
}

/** What a dot beside its place stays off. */
interface DotObstacles {
  boxes: LabelBox[]
  symbols: SymbolDatum[]
}

/** What a narrow map of a fixed height has room for. */
interface ListRoom {
  annotations: AnnotationConfig[]
  listHeight: number
}

/** Where the plugin draws the annotations. */
interface DraftedAnnotations {
  texts: Map<AnnotationConfig, LabelBox>
  lines: Line[]
}

/** What an inset would hide. */
interface AnnotationRoom {
  /** The texts, the places they point to and the dots. */
  boxes: LabelBox[]
  /** From the texts to their places. */
  lines: Line[]
}

interface AnnotationData {
  /** Written on the map. */
  drawn: AnnotationConfig[]
  /** Written in the list. */
  refs: AnnotationRef[]
  notices: string[]
}

const TEXTS_CLASS = 'bc-annotations'
const PLACED_CLASS = 'bc-map__placed-annotation'
/** Placed on the plot rather than on the map. */
const FREE_CLASS = 'bc-map__free-annotation'
export const FREE_ANNOTATION_SELECTOR = `g.${FREE_CLASS}`
const REFS_CLASS = 'bc-map__annotation-refs'
export const ANNOTATION_GROUPS_SELECTOR = `g.${TEXTS_CLASS}, g.${REFS_CLASS}`
const REF_SELECTOR = 'g.bc-map__annotation-refs__item'
const LIST_CLASS = 'bc-map__annotation-list'
/** Before any other layer, whose labels then make room. */
const ANNOTATION_BOXES_ORDER = 1
const ANNOTATIONS_ORDER = 70
const LIST_BELOW_WIDTH = 480
/** Between the end of a line and a symbol or the code of a tile. The outline of the line takes a part of it. */
const LINE_GAP = 4
/** Two points nearer than this are the same place. */
const SAME_PLACE_DISTANCE = 2.5
const CIRCLE_CORNERS = 12
const REF_RADIUS = 9
const REF_FONT_PX = 11
const REF_FILL = 'var(--bc-text-color, #555)'
const REF_LINE_WIDTH = 1.5
const REF_LINE_HALO_WIDTH = 3.5
/** A dot would hide most of a region that is not wider or higher than this. */
const SMALL_REGION_SIZE = 3 * REF_RADIUS
/** Between a dot and the region it is beside. */
const REF_GAP = 6
/** Extra distances to try, once every side of the region is taken. */
const REF_DISPLACEMENTS = [0, 6, 12, 18, 24]
const REF_SIDES: Point[] = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]

/** A planar basemap has no longitude or latitude. */
function coordinatesOf({ basemap }: Pick<MapContext, 'basemap'>, target: string): Point | undefined {
  return basemap?.entry.planar ? undefined : parseLonLat(target)
}

/** Why the target names no place at all, unlike one that is only out of sight. */
function targetIssue(ctx: MapContext, target: string): string | undefined {
  if (coordinatesOf(ctx, target) || findRegion(target, ctx.basemap?.features ?? [])) {
    return undefined
  }
  return parseLonLat(target)
    ? 'Annotations placed by coordinates need a geographic basemap'
    : `Annotation target "${target}" not found`
}

/** Undefined for a region the map is clipped out of. */
function targetRegion(ctx: Pick<MapContext, 'basemap' | 'config'>, target: string): RegionFeature | undefined {
  const region = findRegion(target, ctx.basemap?.features ?? [])
  const clipRegion = clippedRegion(ctx)
  return !clipRegion || region === clipRegion ? region : undefined
}

/** On the screen. */
function dotCentre(ctx: MapContext, region: RegionFeature): Point | undefined {
  const { config, width, height, readerTransform } = ctx
  const dot = drawnDot(ctx, region)
  if (!dot) {
    return undefined
  }
  const upright = tiltPoint(dot, config.view.tilt, [width, height])
  return readerTransform.apply(upright)
}

/** Of the region, or of the dot that stands for it. */
function drawnOutline(ctx: MapContext, region: RegionFeature): Point[][] {
  const centre = dotCentre(ctx, region)
  if (!centre) {
    return regionOutline(ctx, region)
  }
  const [x, y] = centre
  const angles = d3.range(CIRCLE_CORNERS).map(corner => corner / CIRCLE_CORNERS * 2 * Math.PI)
  const corners = angles.map(angle => d3.pointRadial(angle, DOT_RADIUS))
  return [corners.map(([cornerX, cornerY]): Point => [x + cornerX, y + cornerY])]
}

/** Pixel anchor of a map annotation target: "lon,lat" first, then a region. Undefined when neither resolves or the point is clipped. */
export function annotationAnchor(ctx: MapContext, target: string): Point | undefined {
  const coordinates = coordinatesOf(ctx, target)
  if (coordinates) {
    return ctx.project(coordinates) ?? undefined
  }
  const region = targetRegion(ctx, target)
  const dot = region && dotCentre(ctx, region)
  if (dot) {
    return dot
  }
  const centre = region && regionCentre(region)
  return centre && (ctx.project(centre) ?? undefined)
}

function findList(container: HTMLElement): HTMLOListElement | null {
  return container.querySelector<HTMLOListElement>(`.${LIST_CLASS}`)
}

function isPoint(annotation: AnnotationConfig): annotation is PointAnnotationConfig {
  return (annotation.kind ?? AnnotationKind.Point) === AnnotationKind.Point
}

/** A text cut by the inset or the legend cannot be read, and a line to a hidden place points to nothing. */
function withoutCovered(ctx: MapContext, annotations: AnnotationConfig[]): AnnotationConfig[] {
  if (coveringBoxes(ctx).length === 0) {
    return annotations
  }
  const { texts } = draftAnnotations(ctx, annotations)
  return annotations.filter((annotation) => {
    const box = texts.get(annotation)
    const anchor = isPoint(annotation) ? annotationAnchor(ctx, annotation.target) : undefined
    const isTextCovered = box !== undefined && isBoxCovered(ctx, box)
    const isAnchorCovered = anchor !== undefined && isPointCovered(ctx, anchor)
    return !isTextCovered && !isAnchorCovered
  })
}

/** The edge of the plot would cut the number of a place next to it. */
function keepDotInPlot({ width, height }: MapContext, [x, y]: Point): Pick<AnnotationRef, 'x' | 'y'> {
  const right = Math.max(REF_RADIUS, width - REF_RADIUS)
  const bottom = Math.max(REF_RADIUS, height - REF_RADIUS)
  const dotX = Math.min(Math.max(x, REF_RADIUS), right)
  const dotY = Math.min(Math.max(y, REF_RADIUS), bottom)
  return { x: dotX, y: dotY }
}

/** Those that stand for the target: a symbol of a neighbor may cover it too. */
function targetSymbols(ctx: MapContext, target: string, symbols: SymbolDatum[]): SymbolDatum[] {
  if (coordinatesOf(ctx, target)) {
    const [x, y] = annotationAnchor(ctx, target) ?? [NaN, NaN]
    return symbols.filter(symbol => Math.hypot(symbol.x - x, symbol.y - y) <= SAME_PLACE_DISTANCE)
  }
  const region = targetRegion(ctx, target)
  if (!region) {
    return []
  }
  const { id } = region.properties
  return symbols.filter(({ memberIds, lonLat }) => memberIds.includes(id) || isPlaceInRegion(region, lonLat))
}

function dotBox({ x, y }: Pick<AnnotationRef, 'x' | 'y'>): LabelBox {
  return { x: x - REF_RADIUS, y: y - REF_RADIUS, width: 2 * REF_RADIUS, height: 2 * REF_RADIUS }
}

function isDotClear(ctx: MapContext, dot: Point, { boxes, symbols }: DotObstacles): boolean {
  const [x, y] = dot
  const inPlot = keepDotInPlot(ctx, dot)
  const isWhole = inPlot.x === x && inPlot.y === y
  const box = dotBox({ x, y })
  const isOnBox = boxes.some(other => overlaps(box, other))
  const isOnSymbol = symbols.some(symbol => gapToSymbol(dot, symbol) < REF_RADIUS + REF_GAP)
  return isWhole && !isOnBox && !isOnSymbol && !isBoxCovered(ctx, box)
}

/** Around the region, nearest first. */
function dotsBeside([[left, top], [right, bottom]]: [Point, Point]): Point[] {
  const middle: Point = [(left + right) / 2, (top + bottom) / 2]
  const reachX = (right - left) / 2 + REF_GAP + REF_RADIUS
  const reachY = (bottom - top) / 2 + REF_GAP + REF_RADIUS
  return REF_DISPLACEMENTS.flatMap(extra => REF_SIDES.map(([sideX, sideY]): Point => [
    middle[0] + sideX * (reachX + extra),
    middle[1] + sideY * (reachY + extra),
  ]))
}

function boundsOf(outline: Point[][]): [Point, Point] {
  const points = outline.flat()
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return [[d3.min(xs)!, d3.min(ys)!], [d3.max(xs)!, d3.max(ys)!]]
}

/** On a map clipped to one region, the others are not drawn. */
function drawnOutlines(ctx: MapContext): Point[][][] {
  const clipRegion = clippedRegion(ctx)
  const regions = clipRegion ? [clipRegion] : ctx.basemap?.features ?? []
  const outlines = regions.map(region => regionOutline(ctx, region))
  return outlines.filter(outline => outline.length > 0)
}

function isUnderDot([x, y]: Point, outline: Point[][]): boolean {
  return outline.flat().every(([pointX, pointY]) => Math.hypot(pointX - x, pointY - y) <= REF_RADIUS)
}

/** On its place, or beside a region it would hide when there is room for it. Tiles are packed: beside one is another. */
function placeDot(ctx: MapContext, { annotation, anchor }: ListedAnnotation, obstacles: DotObstacles): Pick<AnnotationRef, 'x' | 'y' | 'lineEnd'> {
  const { target } = annotation
  const onPlace = keepDotInPlot(ctx, anchor)
  const isOnPlace = ctx.basemap?.entry.planar || coordinatesOf(ctx, target)
  const region = isOnPlace ? undefined : targetRegion(ctx, target)
  const outline = region ? drawnOutline(ctx, region) : []
  if (outline.length === 0) {
    return onPlace
  }
  const bounds = boundsOf(outline)
  const [[left, top], [right, bottom]] = bounds
  if (Math.max(right - left, bottom - top) > SMALL_REGION_SIZE) {
    return onPlace
  }
  const symbols = targetSymbols(ctx, target, obstacles.symbols)
  const dots = dotsBeside(bounds)
  const clearDots = dots.filter(point => isDotClear(ctx, point, obstacles))
  const outlines = drawnOutlines(ctx)
  const hidingNone = clearDots.find(point => !outlines.some(other => isUnderDot(point, other)))
  // On a crowded map, better over another place than over its own region.
  const dot = hidingNone ?? clearDots[0] ?? dots.find(point => isDotClear(ctx, point, { ...obstacles, symbols }))
  if (!dot) {
    return onPlace
  }
  const isOnMark = (point: Point) => contains(outline, point) || symbols.some(symbol => gapToSymbol(point, symbol) <= REF_LINE_WIDTH)
  const lineEnd = endBeforeMark([dot, anchor], isOnMark)
  return { x: dot[0], y: dot[1], lineEnd }
}

function placeRefs(ctx: MapContext, listed: ListedAnnotation[]): AnnotationRef[] {
  const refs: AnnotationRef[] = []
  const symbols = listed.length > 0 ? allSymbols(ctx) : []
  for (const item of listed) {
    const others = listed.filter(other => other !== item)
    const otherPlaces = others.map(other => dotBox(keepDotInPlot(ctx, other.anchor)))
    const boxes = [...refs.map(dotBox), ...otherPlaces]
    const place = placeDot(ctx, item, { boxes, symbols })
    if (isBoxCovered(ctx, dotBox(place)) || isPointCovered(ctx, item.anchor)) {
      continue
    }
    refs.push({ ...item, number: refs.length + 1, ...place })
  }
  return refs
}

function annotationData(ctx: MapContext): AnnotationData {
  const hasList = findList(ctx.container) !== null
  const data: AnnotationData = { drawn: [], refs: [], notices: [] }
  const listed: ListedAnnotation[] = []
  const annotations = ctx.options.annotations ?? []
  annotations.forEach((annotation, index) => {
    if (annotation.kind === AnnotationKind.Free) {
      data.drawn.push(annotation)
    }
    if (!isPoint(annotation)) {
      return
    }
    const { target, text, key = String(index) } = annotation
    const issue = targetIssue(ctx, target)
    if (issue) {
      data.notices.push(issue)
      return
    }
    const anchor = annotationAnchor(ctx, target)
    if (!anchor) {
      return
    }
    const [x, y] = anchor
    if (!isInView(ctx, { x, y })) {
      return
    }
    if (hasList && text) {
      listed.push({ annotation, key, text, anchor })
      return
    }
    data.drawn.push(annotation)
  })
  data.drawn = withoutCovered(ctx, data.drawn)
  data.refs = placeRefs(ctx, listed)
  return data
}

/** The outline of a line would erase the code of the tile it points to. */
function endBeforeTileCode(ctx: MapContext, target: string, line: Line): Point | undefined {
  const tile = ctx.basemap?.entry.planar ? targetRegion(ctx, target) : undefined
  if (!tile) {
    return line[1]
  }
  const { x, y, width, height } = tileCodeBox(ctx, tile)
  const room = {
    x: x - LINE_GAP,
    y: y - LINE_GAP,
    width: width + 2 * LINE_GAP,
    height: height + 2 * LINE_GAP,
  }
  return endBefore(line, room)
}

function lineEnd(ctx: MapContext, target: string, line: Line, symbols: SymbolDatum[]): Point | undefined {
  const ownSymbols = targetSymbols(ctx, target, symbols)
  const end = endBeforeSymbols(line, ownSymbols, LINE_GAP)
  return end && endBeforeTileCode(ctx, target, [line[0], end])
}

function pluginContext(ctx: MapContext, transition: boolean): AnnotationContext {
  const { width, height } = ctx
  const background = resolveBackgroundColor(ctx.container)
  // An export has no stylesheet, so the fallback has to suit its theme.
  const halo = `var(--bc-map-halo, ${background})`
  const symbols = allSymbols(ctx)
  const markerPrefix = containerId(ctx.container, 'map-arrow', 'bc-arrow')
  return {
    // Every anchor comes from the map: a mark has no place on an axis.
    scaleX: d3.scaleLinear(),
    scaleY: d3.scaleLinear(),
    data: [],
    markCenter: (target) => {
      const anchor = annotationAnchor(ctx, target)
      return anchor && { x: anchor[0], y: anchor[1] }
    },
    width,
    height,
    backgroundColor: halo,
    connector: { color: 'currentColor', halo, markerPrefix },
    confined: true,
    linked: true,
    lineEnd: (target, line) => lineEnd(ctx, target, line, symbols),
    transition,
  }
}

function refLines(refs: AnnotationRef[]): Line[] {
  return refs.flatMap(({ x, y, lineEnd: end }): Line[] => end ? [[[x, y], end]] : [])
}

/** Only known once the plugin has wrapped and placed the texts, hence a draft. */
function draftAnnotations(ctx: MapContext, annotations: AnnotationConfig[]): DraftedAnnotations {
  const drafted: DraftedAnnotations = { texts: new Map(), lines: [] }
  if (annotations.length === 0) {
    return drafted
  }
  const draft = d3.select(ctx.overlay).append('g')
  const context = pluginContext(ctx, false)
  renderAnnotations(draft.node()!, annotations, context)
  const texts = draft.selectAll<SVGTextElement, unknown>('.bc-annotation-text').nodes()
  const connectors = draft.selectAll<SVGPathElement, unknown>('.bc-annotation-line').nodes()
  draft.remove()
  for (const text of texts) {
    const group = text.closest('[data-annotation-index]')!
    const index = Number(group.getAttribute('data-annotation-index'))
    const box = annotationTextBox(text)
    drafted.texts.set(annotations[index], box)
  }
  for (const connector of connectors) {
    const points = annotationLinePoints(connector)
    drafted.lines.push(...d3.pairs(points))
  }
  return drafted
}

export function annotationRoom(ctx: MapContext): AnnotationRoom {
  const { drawn, refs } = annotationData(ctx)
  const drawnAnchors = drawn.filter(isPoint).map(({ target }) => annotationAnchor(ctx, target)!)
  const listedAnchors = refs.map(({ anchor }) => anchor)
  const anchors = [...drawnAnchors, ...listedAnchors]
  const anchorBoxes = anchors.map(([x, y]) => ({ x, y, width: 0, height: 0 }))
  const { texts, lines } = draftAnnotations(ctx, drawn)
  const boxes = [...texts.values(), ...anchorBoxes, ...refs.map(dotBox)]
  return { boxes, lines: [...lines, ...refLines(refs)] }
}

function reserveAnnotations(ctx: MapContext): void {
  const { drawn, refs } = annotationData(ctx)
  const { texts } = draftAnnotations(ctx, drawn)
  const boxes = [...texts.values(), ...refs.map(dotBox)]
  reserveBoxes(ctx, boxes, refLines(refs))
}

/** Also called without an annotation, so that those of the previous scene leave. */
function drawTexts(ctx: MapContext, annotations: AnnotationConfig[]): void {
  const { overlay, transition } = ctx
  const carried = overlay.querySelector(`g.${TEXTS_CLASS}`)
  if (!carried && annotations.length === 0) {
    return
  }
  const context = { ...pluginContext(ctx, transition), inkAt: groundInk(ctx) }
  renderAnnotations(overlay, annotations, context)
  const group = overlay.querySelector(`g.${TEXTS_CLASS}`)
  group?.setAttribute('pointer-events', 'none')
  const placedKeys = annotations.filter(isPoint).map(({ key }) => key)
  group?.querySelectorAll('g[data-annotation-id]').forEach((item) => {
    const isPlaced = placedKeys.includes(item.getAttribute('data-annotation-id')!)
    // Those on their way out are no longer listed, but keep the class they had.
    if (isPlaced) {
      item.classList.add(PLACED_CLASS)
    }
  })
  group?.querySelectorAll('g[data-annotation-index]').forEach((item) => {
    const annotation = annotations[Number(item.getAttribute('data-annotation-index'))]
    item.classList.toggle(FREE_CLASS, annotation?.kind === AnnotationKind.Free)
  })
}

/** What points to a place would drift away from it while the camera moves. */
function removePlaced(overlay: SVGGElement): void {
  overlay.querySelectorAll(`g.${PLACED_CLASS}, g.${REFS_CLASS}`).forEach(item => item.remove())
}

function insertRef(enter: d3.Selection<d3.EnterElement, AnnotationRef, SVGElement, unknown>) {
  const entered = enter.append('g').attr('class', 'bc-map__annotation-refs__item')
  entered.append('path')
    .attr('class', 'bc-map__annotation-ref-line-halo')
    .attr('stroke', MAP_BACKGROUND)
    .attr('stroke-width', REF_LINE_HALO_WIDTH)
  entered.append('path')
    .attr('class', 'bc-map__annotation-ref-line')
    .attr('stroke', REF_FILL)
    .attr('stroke-width', REF_LINE_WIDTH)
  entered.append('circle')
    .attr('class', 'bc-map__annotation-ref')
    .attr('r', REF_RADIUS)
    .attr('fill', REF_FILL)
    .attr('stroke', MAP_BACKGROUND)
  entered.append('text')
    .attr('text-anchor', 'middle')
    .attr('dy', '0.35em')
    .attr('font-size', `${REF_FONT_PX}px`)
    .attr('font-weight', 600)
    .attr('fill', MAP_BACKGROUND)
  return entered
}

/** From the middle of the dot, which is drawn over it. */
function refLinePath({ x, y, lineEnd: end }: AnnotationRef): string | null {
  return end ? `M0,0L${end[0] - x},${end[1] - y}` : null
}

function drawRefs(ctx: MapContext, refs: AnnotationRef[]): void {
  const group = raiseLayerGroup(ctx.overlay, REFS_CLASS, refs.length === 0)
  if (!group) {
    return
  }
  const scene = getSceneTransition(ctx.container)
  featureJoin<AnnotationRef>(scene, {
    role: 'mark-per-category',
    parent: group,
    selector: REF_SELECTOR,
    data: refs,
    key: ({ key }) => `annotation-ref-${key}`,
    insert: insertRef,
    attrs: ({ x, y }) => ({ opacity: 1, transform: `translate(${x},${y})` }),
    enterFrom: () => ({ opacity: 0 }),
  })
  afterJoin(ctx, () => {
    const items = d3.select(group).selectAll<SVGGElement, AnnotationRef>(REF_SELECTOR)
    items.select('text').text(({ number }) => number)
    items.select('.bc-map__annotation-ref-line-halo').attr('d', refLinePath)
    items.select('.bc-map__annotation-ref-line').attr('d', refLinePath)
  })
}

function fillList(list: HTMLOListElement, texts: string[]): void {
  const items = texts.map((text) => {
    const item = list.ownerDocument.createElement('li')
    item.textContent = text
    return item
  })
  list.replaceChildren(...items)
  list.style.display = items.length > 0 ? '' : 'none'
}

function listableTexts(annotations: AnnotationConfig[] = []): string[] {
  return annotations.filter(isPoint).flatMap(({ text }) => text ? [text] : [])
}

/**
 * On a narrow map, the texts go below it. Returns whether the list takes its
 * room from the map, which is the case in a frame of a fixed height.
 */
export function addAnnotationList(container: HTMLElement, body: HTMLElement, annotations?: AnnotationConfig[]): boolean {
  const { width } = contentSize(container)
  const texts = listableTexts(annotations)
  if (width === 0 || width >= LIST_BELOW_WIDTH || texts.length === 0) {
    return false
  }
  const list = container.ownerDocument.createElement('ol')
  list.className = `bc-frame-note ${LIST_CLASS}`
  list.style.listStylePosition = 'inside'
  list.style.whiteSpace = 'pre-line'
  // The page may style notes for its own theme, which is not always the theme of the chart.
  list.style.color = 'var(--bc-text-color, inherit)'
  fillList(list, [])
  body.after(list)
  const isConstrained = body.closest('.bc-frame--constrained') !== null
  if (isConstrained) {
    list.style.bottom = `${body.dataset.footerH}px`
  }
  return isConstrained
}

function isSameList(first: AnnotationConfig[], second: AnnotationConfig[]): boolean {
  return first.length === second.length && first.every((annotation, index) => annotation === second[index])
}

function measureList(container: HTMLElement, texts: string[]): number {
  const list = findList(container)!
  fillList(list, texts)
  return list.offsetHeight
}

/** Height of the list with every text, for a map the reader can move to any of them. */
export function fullListHeight(ctx: Pick<MapContext, 'container' | 'options' | 'basemap' | 'config'>): number {
  const { container, options } = ctx
  const points = (options.annotations ?? []).filter(isPoint)
  const reachable = points.filter(({ target }) => coordinatesOf(ctx, target) || targetRegion(ctx, target))
  const texts = listableTexts(reachable)
  return measureList(container, texts)
}

/**
 * The list with the texts in view only. Which ones are depends on the height
 * left to the map: any that shows up at some point keeps its room, until the
 * list no longer pushes any of its own texts out of view. When it always does,
 * the last text pushed out is left out of the map, so that the search ends and
 * the room matches the texts listed. So is the last text of a list higher than
 * `maxHeight`, which would cover the map.
 */
export function fitAnnotationList(
  container: HTMLElement,
  authored: AnnotationConfig[],
  maxHeight: number,
  frameAbove: (room: ListRoom) => MapContext,
): ListRoom {
  let annotations = authored
  let seen: AnnotationConfig[] = []
  const heightOf = (listed: AnnotationConfig[]) => {
    const texts = listableTexts(listed)
    return measureList(container, texts)
  }
  const shownAbove = (listHeight: number): AnnotationConfig[] => {
    const frame = frameAbove({ annotations, listHeight })
    const { refs } = annotationData(frame)
    return refs.map(({ annotation }) => annotation)
  }
  for (;;) {
    const seenHeight = heightOf(seen)
    const shown = shownAbove(seenHeight)
    const reached = annotations.filter(annotation => seen.includes(annotation) || shown.includes(annotation))
    if (reached.length > seen.length) {
      seen = reached
      continue
    }
    const pushedOut = seen.filter(annotation => !shown.includes(annotation))
    const listHeight = heightOf(shown)
    const hasRoom = listHeight <= maxHeight
    if (hasRoom && (pushedOut.length === 0 || isSameList(shownAbove(listHeight), shown))) {
      return { annotations, listHeight }
    }
    const leftOut = hasRoom ? pushedOut.at(-1) : shown.at(-1)
    annotations = annotations.filter(annotation => annotation !== leftOut)
    seen = seen.filter(annotation => annotation !== leftOut)
  }
}

/** Without a height, the list takes the one of its texts. */
export function limitAnnotationList(container: HTMLElement, maxHeight?: number): void {
  const list = findList(container)!
  const isLimited = maxHeight !== undefined
  list.style.maxHeight = isLimited ? `${maxHeight}px` : ''
  list.style.overflowY = isLimited ? 'auto' : ''
}

/** Until the map is drawn, nothing tells which annotations are in view. */
export function clearAnnotationList(container: HTMLElement): void {
  const list = findList(container)
  if (list) {
    fillList(list, [])
  }
}

function drawAnnotations(ctx: MapContext): void {
  const { drawn, refs, notices } = annotationData(ctx)
  notices.forEach(ctx.notice)
  if (ctx.flight) {
    removePlaced(ctx.overlay)
    drawTexts(ctx, drawn.filter(annotation => !isPoint(annotation)))
  }
  else {
    drawTexts(ctx, drawn)
    drawRefs(ctx, refs)
  }
  const list = findList(ctx.container)
  if (list) {
    fillList(list, refs.map(({ text }) => text))
  }
}

registerMapLayer('annotation-boxes', reserveAnnotations, ANNOTATION_BOXES_ORDER, true)
registerMapLayer('annotations', drawAnnotations, ANNOTATIONS_ORDER, true)
