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
import { endBefore, MAP_BACKGROUND, reserveBoxes, type LabelBox, type Line } from './labels'
import { findRegion } from './match'
import { clippedRegion, regionCentre } from './region-labels'
import { afterJoin } from './regions'
import { isInView } from './symbols'
import { tileCodeBox } from './tile-labels'

type Point = [number, number]

/** The dot that stands for an annotation whose text is in the list below the map. */
interface AnnotationRef {
  annotation: AnnotationConfig
  key: string
  number: number
  text: string
  x: number
  y: number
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
/** Between the end of a line and the code of a tile. The outline of the line takes a part of it. */
const LINE_CODE_GAP = 4
const REF_RADIUS = 9
const REF_FONT_PX = 11
const REF_FILL = 'var(--bc-text-color, #555)'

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

/** Pixel anchor of a map annotation target: "lon,lat" first, then a region. Undefined when neither resolves or the point is clipped. */
export function annotationAnchor(ctx: MapContext, target: string): Point | undefined {
  const coordinates = coordinatesOf(ctx, target)
  if (coordinates) {
    return ctx.project(coordinates) ?? undefined
  }
  const region = targetRegion(ctx, target)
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

function annotationData(ctx: MapContext): AnnotationData {
  const hasList = findList(ctx.container) !== null
  const data: AnnotationData = { drawn: [], refs: [], notices: [] }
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
      const place = keepDotInPlot(ctx, anchor)
      const ref = { annotation, key, number: data.refs.length + 1, text, ...place }
      if (!isBoxCovered(ctx, refBox(ref))) {
        data.refs.push(ref)
      }
      return
    }
    data.drawn.push(annotation)
  })
  data.drawn = withoutCovered(ctx, data.drawn)
  return data
}

/** The outline of a line would erase the code of the tile it points to. */
function lineEnd(ctx: MapContext, target: string, line: Line): Point | undefined {
  const tile = ctx.basemap?.entry.planar ? targetRegion(ctx, target) : undefined
  if (!tile) {
    return line[1]
  }
  const { x, y, width, height } = tileCodeBox(ctx, tile)
  const room = {
    x: x - LINE_CODE_GAP,
    y: y - LINE_CODE_GAP,
    width: width + 2 * LINE_CODE_GAP,
    height: height + 2 * LINE_CODE_GAP,
  }
  return endBefore(line, room)
}

function pluginContext(ctx: MapContext, transition: boolean): AnnotationContext {
  const { width, height } = ctx
  const background = resolveBackgroundColor(ctx.container)
  // An export has no stylesheet, so the fallback has to suit its theme.
  const halo = `var(--bc-map-halo, ${background})`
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
    lineEnd: (target, line) => lineEnd(ctx, target, line),
    transition,
  }
}

function refBox({ x, y }: AnnotationRef): LabelBox {
  return { x: x - REF_RADIUS, y: y - REF_RADIUS, width: 2 * REF_RADIUS, height: 2 * REF_RADIUS }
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
  const anchors = drawn.filter(isPoint).map(({ target }) => annotationAnchor(ctx, target)!)
  const anchorBoxes = anchors.map(([x, y]) => ({ x, y, width: 0, height: 0 }))
  const { texts, lines } = draftAnnotations(ctx, drawn)
  const boxes = [...texts.values(), ...anchorBoxes, ...refs.map(refBox)]
  return { boxes, lines }
}

function reserveAnnotations(ctx: MapContext): void {
  const { drawn, refs } = annotationData(ctx)
  const { texts } = draftAnnotations(ctx, drawn)
  reserveBoxes(ctx, [...texts.values(), ...refs.map(refBox)])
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
    d3.select(group)
      .selectAll<SVGGElement, AnnotationRef>(REF_SELECTOR)
      .select('text')
      .text(({ number }) => number)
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
  const shownAbove = (listHeight: number) => {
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
