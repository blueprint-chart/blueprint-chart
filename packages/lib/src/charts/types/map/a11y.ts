import * as d3 from 'd3'
import { formatValueLabel } from '../../format-helpers'
import type { RegionFeature } from './basemaps'
import { layersOf } from './config'
import type { MapContext } from './context'
import { hasDimmedMarks, isDimmed } from './emphasis'
import { isMarkerCovered, MARKER_SELECTOR, markerData, markerName, markerOutline } from './markers'
import { regionPatterns } from './patterns'
import { clippedRegion } from './region-labels'
import { REGION_SELECTOR, regionData, regionText, textProp, type RegionDatum } from './regions'
import { regionDot } from './small-regions'
import { isInView, layerIssue, SYMBOL_GROUP_SELECTOR, SYMBOL_SELECTOR, symbolData, symbolOutline, symbolText, type SymbolDatum } from './symbols'
import { groundPoint, tiltPoint } from './tilt'

type Point = [number, number]

interface NamedValue {
  name: string
  value: number
}

export interface MapParts {
  basemapLabel: string
  regions?: {
    column: string
    count: number
    min?: NamedValue
    max?: NamedValue
    categories?: number
    numberFormat?: string
    /** Names of the regions without data, which the keyboard does not reach. */
    missing?: string[]
  }
  symbols?: { column?: string, count: number }
  markers?: string[]
}

/** A property rather than a WeakMap: the Node backend is a bundle of its own, with its own module state. */
export type MapContainer = HTMLElement & { bcMapParts?: MapParts, bcMapCredit?: string }

/** What the reader can reach with the keyboard. */
interface MapMark {
  /** The same from one draw of the map to the next. */
  key: string
  element: SVGElement
  label: string
  x: number
  y: number
  ring: () => FocusOutline
}

interface FocusOutline {
  outline: string
  transform?: string
}

interface CurrentMark {
  key: string
  element: SVGElement
}

const MAX_LISTED_MARKERS = 5
const MAX_LISTED_MISSING = 5
/** Marks this close in height are read from left to right. */
const ROW_HEIGHT = 40
const MARK_ATTRIBUTES = ['role', 'aria-label', 'tabindex']
const MARK_SELECTOR = `${REGION_SELECTOR}, ${SYMBOL_SELECTOR}, ${MARKER_SELECTOR}`
const MAP_SELECTOR = 'svg.bc-map'
const CONTROL_SELECTOR = '.bc-map__controls [role="button"]'
const RING_CLASS = 'bc-map__focus-ring'
const RING_STROKES = [
  { color: '#fff', width: 6 },
  { color: '#111', width: 2.5 },
]
const STEPS = new Map([['ArrowRight', 1], ['ArrowDown', 1], ['ArrowLeft', -1], ['ArrowUp', -1]])
const TOOLTIP_KEYS = ['Enter', ' ']

const currentMarks = new WeakMap<HTMLElement, CurrentMark>()

function countOf(count: number, noun: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`
}

function describeValue({ name, value }: NamedValue, numberFormat: string): string {
  return `${formatValueLabel(value, numberFormat)} (${name})`
}

function describeRange(count: number, min: NamedValue, max: NamedValue, numberFormat = ','): string {
  const lowest = describeValue(min, numberFormat)
  if (count === 1) {
    return `: ${lowest}`
  }
  if (min.value === max.value) {
    return `, all ${formatValueLabel(min.value, numberFormat)}`
  }
  const highest = describeValue(max, numberFormat)
  return `, from ${lowest} to ${highest}`
}

function describeRegions({ column, count, min, max, categories, numberFormat }: NonNullable<MapParts['regions']>): string {
  const by = column ? ` by ${column}` : ''
  const range = min && max ? describeRange(count, min, max, numberFormat) : ''
  const groups = categories ? `, in ${categories === 1 ? '1 category' : `${categories} categories`}` : ''
  return `${countOf(count, 'region')} colored${by}${range}${groups}.`
}

function describeMissing(names: string[]): string {
  const counted = `${countOf(names.length, 'region')} without data`
  return names.length > MAX_LISTED_MISSING ? `${counted}.` : `${counted}: ${names.join(', ')}.`
}

function describeSymbols({ column, count }: NonNullable<MapParts['symbols']>): string {
  const by = column ? ` sized by ${column}` : ''
  return `${countOf(count, 'symbol')}${by}.`
}

function describeMarkers(names: string[]): string {
  const listed = names.slice(0, MAX_LISTED_MARKERS).join(', ')
  const hiddenCount = names.length - MAX_LISTED_MARKERS
  const more = hiddenCount > 0 ? ` and ${hiddenCount} more` : ''
  return `${countOf(names.length, 'marker')}: ${listed}${more}.`
}

/** A few sentences, e.g. 'Map of World countries. 42 regions colored by Rate, from 1.2 (Niger) to 84.8 (Japan). 2 regions without data: Ghana, Togo. 12 symbols sized by Population. 3 markers: Paris, Lyon, Marseille.' */
export function describeMap({ basemapLabel, regions, symbols, markers = [] }: MapParts): string {
  const missing = regions?.missing ?? []
  const sentences = [
    basemapLabel ? `Map of ${basemapLabel}.` : 'Map.',
    regions && describeRegions(regions),
    missing.length > 0 && describeMissing(missing),
    symbols && describeSymbols(symbols),
    markers.length > 0 && describeMarkers(markers),
  ]
  return sentences.filter(Boolean).join(' ')
}

function hasData({ color }: RegionDatum): boolean {
  return color !== undefined
}

/** Leaves out the regions hidden by a clip. */
function missingRegions(ctx: MapContext, regions: RegionDatum[]): string[] {
  const features = ctx.basemap?.features ?? []
  const clipRegion = clippedRegion(ctx)
  const missing = regions.filter((region, index) => {
    const isClipped = clipRegion !== undefined && clipRegion !== features[index]
    return !hasData(region) && !isClipped
  })
  return missing.map(({ name }) => name)
}

function regionParts(ctx: MapContext): MapParts['regions'] {
  const [layer] = layersOf(ctx.config, 'regions')
  if (!layer) {
    return undefined
  }
  const { regions, scale } = regionData(ctx, layer)
  const colored = regions.filter(hasData)
  if (colored.length === 0) {
    return undefined
  }
  const column = textProp(layer, 'value') ?? ctx.data.series?.[0]?.name ?? ''
  const count = colored.length
  const missing = missingRegions(ctx, regions)
  if (scale.kind === 'categorical') {
    const categories = new Set(colored.map(({ value }) => String(value)))
    return { column, count, categories: categories.size, missing }
  }
  const values = colored.map(({ name, value }) => ({ name, value: Number(value) }))
  const min = d3.least(values, ({ value }) => value)
  const max = d3.greatest(values, ({ value }) => value)
  const numberFormat = textProp(layer, 'numberFormat')
  return { column, count, min, max, numberFormat, missing }
}

function symbolParts(ctx: MapContext): MapParts['symbols'] {
  const layers = layersOf(ctx.config, 'symbols')
  const drawn = layers.filter(layer => !layerIssue(ctx, layer))
  const count = d3.sum(drawn, layer => symbolData(ctx, layer).rowCount)
  if (count === 0) {
    return undefined
  }
  const columns = new Set(drawn.map(layer => textProp(layer, 'size')))
  const [column] = columns
  return { count, column: columns.size === 1 ? column : undefined }
}

/** What the drawn map tells about itself, for its description. */
export function mapParts(ctx: MapContext): MapParts {
  const { id, label } = ctx.basemap!.entry
  const { names } = markerData(ctx)
  return {
    basemapLabel: id === 'none' ? '' : label,
    regions: regionParts(ctx),
    symbols: symbolParts(ctx),
    markers: names,
  }
}

/** Undefined when no part of the region is in sight. */
function regionPosition(ctx: MapContext, feature: RegionFeature): Point | undefined {
  const { path, config, width, height, readerTransform } = ctx
  const { tilt } = config.view
  const [[west, north], [east, south]] = path.bounds(feature)
  const [left, top] = groundPoint(readerTransform.invert([0, 0]), tilt, [width, height])
  const [right, bottom] = groundPoint(readerTransform.invert([width, height]), tilt, [width, height])
  const isShown = west <= right && east >= left && north <= bottom && south >= top
  const [x, y] = regionDot(ctx, feature) ?? path.centroid(feature)
  if (!isShown || !Number.isFinite(x) || !Number.isFinite(y)) {
    return undefined
  }
  const upright = tiltPoint([x, y], tilt, [width, height])
  return readerTransform.apply(upright)
}

function regionMarks(ctx: MapContext): MapMark[] {
  const [layer] = layersOf(ctx.config, 'regions')
  if (!layer) {
    return []
  }
  const features = ctx.basemap?.features ?? []
  const clipRegion = clippedRegion(ctx)
  const elements = [...ctx.plane.querySelectorAll<SVGElement>(REGION_SELECTOR)]
  const elementById = new Map(elements.map(element => [element.dataset.regionId, element]))
  const patterns = regionPatterns(ctx)
  const numberFormat = textProp(layer, 'numberFormat')
  return regionData(ctx, layer).regions.flatMap((region, index): MapMark[] => {
    const feature = features[index]
    const element = elementById.get(region.id)
    const isClipped = clipRegion !== undefined && clipRegion !== feature
    const position = hasData(region) && !isClipped && regionPosition(ctx, feature)
    if (!element || !position) {
      return []
    }
    const [x, y] = position
    const value = regionText(region, numberFormat)
    const pattern = patterns.get(region.id)
    const label = pattern ? `${value}, ${pattern.meaning}` : value
    const ring = () => ({ outline: element.getAttribute('d') ?? '' })
    return [{ key: `region-${region.id}`, element, label, x, y, ring }]
  })
}

function elementsByKey<D extends { key: string }>(parent: Element, selector: string): Map<string, SVGElement> {
  const selection = d3.select(parent).selectAll<SVGElement, D>(selector)
  const elements = selection.nodes()
  return new Map(selection.data().map(({ key }, index) => [key, elements[index]]))
}

function symbolMarks(ctx: MapContext): MapMark[] {
  const groups = [...ctx.overlay.querySelectorAll(SYMBOL_GROUP_SELECTOR)]
  return layersOf(ctx.config, 'symbols').flatMap((layer, layerIndex) => {
    if (layerIssue(ctx, layer)) {
      return []
    }
    const elementByKey = elementsByKey<SymbolDatum>(groups[layerIndex], SYMBOL_SELECTOR)
    const { symbols, colorScale } = symbolData(ctx, layer)
    const textOf = symbolText(layer, colorScale)
    const shown = symbols.filter(symbol => isInView(ctx, symbol))
    return shown.flatMap((symbol): MapMark[] => {
      const { key, x, y } = symbol
      const element = elementByKey.get(key)
      const label = textOf(symbol).split('\n').join(', ')
      const ring = () => ({ outline: symbolOutline(symbol), transform: `translate(${x},${y})` })
      return element ? [{ key: `symbol-${layerIndex}-${key}`, element, label, x, y, ring }] : []
    })
  })
}

function markerMarks(ctx: MapContext): MapMark[] {
  const elementByKey = elementsByKey(ctx.overlay, MARKER_SELECTOR)
  const { markers } = markerData(ctx)
  const shown = markers.filter(marker => isInView(ctx, marker) && !isMarkerCovered(ctx, marker))
  return shown.flatMap((marker): MapMark[] => {
    const { key, x, y } = marker
    const element = elementByKey.get(key)
    const label = `${markerName(marker)}, marker`
    const ring = () => ({ outline: markerOutline(marker), transform: `translate(${x},${y})` })
    return element ? [{ key: `marker-${key}`, element, label, x, y, ring }] : []
  })
}

/** From the north-west to the south-east. */
function readingOrder(marks: MapMark[]): MapMark[] {
  return d3.sort(marks, ({ y }) => Math.floor(y / ROW_HEIGHT), ({ x }) => x)
}

/** The marks carried over from the previous scene keep their attributes. */
function clearMarks({ svg }: MapContext): void {
  const marks = d3.select(svg).selectAll(MARK_SELECTOR)
  MARK_ATTRIBUTES.forEach(name => marks.attr(name, null))
}

function removeRing({ svg }: MapContext): void {
  svg.querySelector(`.${RING_CLASS}`)?.remove()
}

/** Above the other marks, which would cover part of an outline of its own. */
function drawRing(ctx: MapContext, { element, ring }: MapMark): void {
  removeRing(ctx)
  const { outline, transform } = ring()
  const parent = ctx.plane.contains(element) ? ctx.plane : ctx.overlay
  d3.select(parent)
    .append('g')
    .attr('class', RING_CLASS)
    .attr('transform', transform ?? null)
    .attr('fill', 'none')
    .attr('stroke-linejoin', 'round')
    .attr('pointer-events', 'none')
    .selectAll('path')
    .data(RING_STROKES)
    .join('path')
    .attr('d', outline)
    .attr('stroke', ({ color }) => color)
    .attr('stroke-width', ({ width }) => width)
    .attr('vector-effect', 'non-scaling-stroke')
}

function setCurrent({ container }: MapContext, { key, element }: MapMark): void {
  currentMarks.get(container)?.element.setAttribute('tabindex', '-1')
  element.setAttribute('tabindex', '0')
  currentMarks.set(container, { key, element })
}

/** Only focusable from here, or a click on the map would focus it too. */
function focusRoot(svg: SVGSVGElement): void {
  if (!svg.hasAttribute('tabindex')) {
    svg.setAttribute('tabindex', '-1')
  }
  svg.focus({ preventScroll: true })
}

function handleKey({ svg }: MapContext, marks: MapMark[], mark: MapMark, event: KeyboardEvent): void {
  const step = STEPS.get(event.key)
  const isHandled = step || event.key === 'Escape' || TOOLTIP_KEYS.includes(event.key)
  const hasModifier = event.ctrlKey || event.metaKey || event.altKey
  if (!isHandled || hasModifier) {
    return
  }
  event.preventDefault()
  // The arrows would also pan the map.
  event.stopPropagation()
  if (step) {
    const next = marks[marks.indexOf(mark) + step]
    next?.element.focus()
  }
  else if (event.key === 'Escape') {
    focusRoot(svg)
  }
  else {
    showTooltip(mark)
  }
}

function showTooltip({ element }: MapMark): void {
  element.dispatchEvent(new MouseEvent('mouseenter'))
}

function hideTooltip({ element }: MapMark): void {
  element.dispatchEvent(new MouseEvent('mouseleave'))
}

function listenToMarks(ctx: MapContext, marks: MapMark[]): void {
  const markByElement = new Map<EventTarget | null, MapMark>(marks.map(mark => [mark.element, mark]))
  const withMark = <E extends Event>(handle: (mark: MapMark, event: E) => void) => (event: E) => {
    const mark = markByElement.get(event.target)
    if (mark) {
      handle(mark, event)
    }
  }
  // Browsers make a tab stop of any SVG element that listens to the focus.
  d3.select(ctx.container)
    .on('focusin.marks', withMark((mark) => {
      setCurrent(ctx, mark)
      drawRing(ctx, mark)
      showTooltip(mark)
    }))
    .on('focusout.marks', withMark((mark) => {
      removeRing(ctx)
      hideTooltip(mark)
    }))
  d3.selectAll([ctx.plane, ctx.overlay])
    .on('keydown.marks', withMark((mark, event: KeyboardEvent) => handleKey(ctx, marks, mark, event)))
}

/** Roving tabindex over the map's marks: one tab stop, arrow keys move between marks in reading order (north-west to south-east), Enter/Space shows the tooltip, Escape leaves. */
export function enableKeyboardNavigation(ctx: MapContext): void {
  clearMarks(ctx)
  const marks = readingOrder([...regionMarks(ctx), ...symbolMarks(ctx), ...markerMarks(ctx)])
  if (marks.length === 0) {
    currentMarks.delete(ctx.container)
    return
  }
  const hasHighlights = hasDimmedMarks(ctx)
  for (const { element, label } of marks) {
    const isHighlighted = hasHighlights && !isDimmed(element)
    element.setAttribute('role', 'img')
    element.setAttribute('aria-label', isHighlighted ? `${label}, highlighted` : label)
    element.setAttribute('tabindex', '-1')
  }
  const previousKey = currentMarks.get(ctx.container)?.key
  currentMarks.delete(ctx.container)
  const current = marks.find(({ key }) => key === previousKey) ?? marks[0]
  setCurrent(ctx, current)
  listenToMarks(ctx, marks)
}

/** Draws the map again without losing the focus, even when all of it is replaced. The map takes over the focus of what is gone. */
export function keepMapFocus(container: HTMLElement, redraw: () => void): void {
  const root = container.getRootNode() as Document | ShadowRoot
  const { activeElement } = root
  const hadFocus = activeElement !== null && container.querySelector(MAP_SELECTOR)?.contains(activeElement)
  const before = currentMarks.get(container)
  redraw()
  const map = container.querySelector<SVGSVGElement>(MAP_SELECTOR)
  if (!hadFocus || !map || root.activeElement === activeElement) {
    return
  }
  const control = activeElement.closest(CONTROL_SELECTOR)
  const after = currentMarks.get(container)
  if (control) {
    const label = control.getAttribute('aria-label')
    map.querySelector<SVGElement>(`${CONTROL_SELECTOR}[aria-label="${label}"]`)?.focus({ preventScroll: true })
  }
  else if (before?.element === activeElement && before.key === after?.key) {
    after.element.focus({ preventScroll: true })
  }
  if (!map.contains(root.activeElement)) {
    focusRoot(map)
  }
}
