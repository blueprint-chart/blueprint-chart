import * as d3 from 'd3'
import { Anchor, LegendPosition } from '../../../enums'
import { formatValueLabel } from '../../format-helpers'
import { renderLegend } from '../../legend/legend'
import { estimateLegendSize } from '../../legend/legend-size'
import { measureTextWidth, truncateToWidth } from '../../text-measure'
import type { Margin } from '../../types'
import type { ColorBin, ColorScale } from './color-scale'
import type { MapConfig } from './config'
import type { LegendContext } from './context'
import { emphasizeFromLegend } from './emphasis'
import type { LabelBox } from './labels'
import { noDataHatch } from './pattern-defs'
import { symbolExtent, symbolPath, type SymbolExtent, type SymbolShapeName } from './symbol-shapes'

export const NO_DATA_KEY = 'no-data'
export const NO_DATA_LABEL = 'No data'
const LIGHT_NO_DATA_COLOR = '#bdbdb9'
/** The same as in the stylesheet. */
const DARK_NO_DATA_COLOR = '#111111'
export const NO_DATA_FILL = `var(--bc-map-no-data, ${LIGHT_NO_DATA_COLOR})`

const TEXT_FILL = 'var(--bc-text-color, #555)'
const BACKGROUND_FILL = 'var(--bc-map-legend-background, #fff)'
const BACKGROUND_PADDING = 8
const BACKGROUND_RADIUS = 4
const PLOT_GAP = 10
const EDGE_GAP = 5
const BLOCK_GAP = 8
/** Below this width, anything but a row above or below would hide or squeeze the map. */
const NARROW_WIDTH = 480
const SWATCH_PX = 12
const TITLE_FONT_PX = 12
const TITLE_FONT_WEIGHT = 600
const TITLE_HEIGHT = 20
const TITLE_BASELINE = 11
const GRADIENT_WIDTH = 160
const GRADIENT_BAR_HEIGHT = 10
const GRADIENT_HEIGHT = 32
const GRADIENT_FONT_PX = 11
const GRADIENT_LABEL_BASELINE = 22
const SIZE_FONT_PX = 11
const SIZE_LINE_PX = 14
const SIZE_LABEL_GAP = 8
const SIZE_STROKE_WIDTH = 0.75
/** Share of the canvas the legend may take, so that some map is always left. */
const MAX_INSET_SHARE = 0.6
const ROW_POSITIONS = ['top', 'bottom'] as const
const SIDE_POSITIONS = ['left', 'right'] as const
const CORNER_POSITIONS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
const LEGEND_POSITIONS = [...ROW_POSITIONS, ...SIDE_POSITIONS, ...CORNER_POSITIONS] as const

export type MapLegendPosition = typeof LEGEND_POSITIONS[number]
type CornerPosition = typeof CORNER_POSITIONS[number]

export interface LegendEntry {
  key: string
  label: string
  color: string
  isHatched?: boolean
  isOutlined?: boolean
}

export interface ColorLegendOptions {
  title?: string
  numberFormat?: string
  noData: boolean
  noDataColor?: string
  /** Whether the marks without data are hatched. */
  hatchesNoData?: boolean
  /** Whether they are outlined. */
  outlinesNoData?: boolean
  /** Tells the keys of this legend from those of the other layers. */
  keyPrefix?: string
}

export interface SizeLegendOptions {
  shape: SymbolShapeName
  title?: string
  numberFormat?: string
}

interface Size {
  width: number
  height: number
}

interface LegendContent extends Size {
  entries: LegendEntry[]
  title: string
  hasGradient: boolean
}

/** One legend drawn from its own origin, waiting for its place in the stack. */
interface LegendBlock extends Size {
  group: SVGGElement
}

interface SizeLegendEntry {
  label: string
  outline: string
  extent: SymbolExtent
  /** Top of the symbol. */
  top: number
  /** Vertical middle of the label, pushed down when it would touch the one above. */
  labelY: number
}

interface TextAnchor {
  x: number
  anchor: Anchor
}

const blocksByLegend = new WeakMap<SVGGElement, LegendBlock[]>()

let gradientCounter = 0

function isRow(position: MapLegendPosition): position is typeof ROW_POSITIONS[number] {
  return ROW_POSITIONS.some(row => row === position)
}

function isCorner(position: MapLegendPosition): position is CornerPosition {
  return CORNER_POSITIONS.some(corner => corner === position)
}

/** The theme only tells the color of a light map on a light page: the tiles, or a page without a theme, may be dark. */
export function defaultNoDataFill({ isDark, isPageDark }: MapConfig): string {
  if (isDark) {
    return DARK_NO_DATA_COLOR
  }
  return isPageDark ? LIGHT_NO_DATA_COLOR : NO_DATA_FILL
}

/** Unknown positions go above the map, and so does any but a row on a narrow container. */
export function resolveLegendPosition(position: string | undefined, width: number): MapLegendPosition {
  const requested = LEGEND_POSITIONS.find(name => name === position) ?? 'top'
  return isRow(requested) || width >= NARROW_WIDTH ? requested : 'top'
}

export function positionOf({ options, width }: LegendContext): MapLegendPosition {
  return resolveLegendPosition(options.legendPosition, width)
}

/** The shared legend only knows rows and side columns. */
function itemsLayout(position: MapLegendPosition): string {
  return isRow(position) ? position : LegendPosition.Left
}

/** The same number of decimals on every limit, or the breaks of the author as written. */
function defaultFormat({ decimals }: ColorScale): string {
  return decimals === undefined ? ',' : `,.${decimals}f`
}

function binLabel({ from, to }: ColorBin, numberFormat: string): string {
  const start = formatValueLabel(from, numberFormat)
  return from === to ? start : `${start} – ${formatValueLabel(to, numberFormat)}`
}

/** Bins or categories, plus "No data" when some region has none. */
export function colorLegendEntries(scale: ColorScale, opts: ColorLegendOptions): LegendEntry[] {
  const numberFormat = opts.numberFormat ?? defaultFormat(scale)
  const bins = scale.bins.map((bin, index) => ({
    key: String(index),
    label: binLabel(bin, numberFormat),
    color: bin.color,
  }))
  const categories = scale.categories.map(({ label, color }) => ({ key: label, label, color }))
  const noData = {
    key: NO_DATA_KEY,
    label: NO_DATA_LABEL,
    color: opts.noDataColor ?? NO_DATA_FILL,
    isHatched: opts.hatchesNoData,
    isOutlined: opts.outlinesNoData,
  }
  const entries = [...bins, ...categories, ...(opts.noData ? [noData] : [])]
  const prefix = opts.keyPrefix ?? ''
  return entries.map(entry => ({ ...entry, key: `${prefix}${entry.key}` }))
}

function needsGradient(scale: ColorScale): boolean {
  const hasValues = scale.domain.some(edge => edge !== 0)
  return scale.kind !== 'categorical' && scale.bins.length === 0 && hasValues
}

function measureContent(scale: ColorScale, opts: ColorLegendOptions, position: MapLegendPosition, plotWidth: number): LegendContent {
  const entries = colorLegendEntries(scale, opts)
  const hasGradient = needsGradient(scale)
  if (entries.length === 0 && !hasGradient) {
    return { entries, title: '', hasGradient, width: 0, height: 0 }
  }
  const labels = entries.map(entry => entry.label)
  const items = estimateLegendSize(labels, itemsLayout(position), plotWidth)
  const bodyWidth = Math.max(items.width, GRADIENT_WIDTH)
  const titleSpace = isRow(position) ? plotWidth : bodyWidth
  const title = truncateToWidth(opts.title ?? '', titleSpace, TITLE_FONT_PX)
  const titleHeight = title ? TITLE_HEIGHT : 0
  const gradientHeight = hasGradient ? GRADIENT_HEIGHT : 0
  const contentWidth = hasGradient ? bodyWidth : items.width
  return {
    entries,
    title,
    hasGradient,
    width: Math.max(contentWidth, measureTextWidth(title, TITLE_FONT_PX, TITLE_FONT_WEIGHT)),
    height: titleHeight + gradientHeight + items.height,
  }
}

function anchorShare(anchor: Anchor): number {
  const shares = { [Anchor.Start]: 0, [Anchor.Middle]: 0.5, [Anchor.End]: 1 }
  return shares[anchor] ?? 0
}

function stackSize(blocks: LegendBlock[]): Size {
  const widths = blocks.map(block => block.width)
  const heights = blocks.map(block => block.height)
  const gaps = BLOCK_GAP * (blocks.length - 1)
  return { width: Math.max(...widths), height: d3.sum(heights) + gaps }
}

function stackInset(ctx: LegendContext, stack: Size, position: MapLegendPosition): Margin {
  const inset: Margin = { top: 0, right: 0, bottom: 0, left: 0 }
  if (!isCorner(position)) {
    const [needed, available] = isRow(position) ? [stack.height, ctx.height] : [stack.width, ctx.width]
    inset[position] = Math.min(needed + PLOT_GAP + EDGE_GAP, available * MAX_INSET_SHARE)
  }
  return inset
}

function cornerOrigin(ctx: LegendContext, stack: Size, position: CornerPosition): [number, number] {
  const margin = PLOT_GAP + BACKGROUND_PADDING
  const left = position.endsWith('left') ? margin : ctx.width - stack.width - margin
  const top = position.startsWith('top') ? margin : ctx.height - stack.height - margin
  return [left, top]
}

/** Where the stack starts, from the origin of the plot left by the inset. */
function stackOrigin(ctx: LegendContext, stack: Size, position: MapLegendPosition, inset: Margin): [number, number] {
  if (isCorner(position)) {
    return cornerOrigin(ctx, stack, position)
  }
  const sideTop = (ctx.height - stack.height) * anchorShare(ctx.options.legendAnchor ?? Anchor.Start)
  const origins: Record<Exclude<MapLegendPosition, CornerPosition>, [number, number]> = {
    top: [0, -(stack.height + PLOT_GAP)],
    bottom: [0, ctx.height - inset.bottom + PLOT_GAP],
    left: [-(stack.width + PLOT_GAP), sideTop],
    right: [ctx.width - inset.right + PLOT_GAP, sideTop],
  }
  return origins[position]
}

function backgroundBox({ width, height }: Size, [left, top]: [number, number]): LabelBox {
  return {
    x: left - BACKGROUND_PADDING,
    y: top - BACKGROUND_PADDING,
    width: width + 2 * BACKGROUND_PADDING,
    height: height + 2 * BACKGROUND_PADDING,
  }
}

function drawBackground({ legend }: LegendContext, { x, y, width, height }: LabelBox): void {
  d3.select(legend)
    .insert('rect', ':first-child')
    .attr('class', 'bc-map__legend__background')
    .attr('x', x)
    .attr('y', y)
    .attr('width', width)
    .attr('height', height)
    .attr('rx', BACKGROUND_RADIUS)
    .attr('fill', BACKGROUND_FILL)
}

function marginsOf(position: MapLegendPosition): number {
  return isCorner(position) ? 2 * (PLOT_GAP + BACKGROUND_PADDING) : 0
}

function hasRoomFor(ctx: LegendContext, { height }: Size, position: MapLegendPosition, inset: Margin): boolean {
  if (isRow(position)) {
    return height + PLOT_GAP <= inset[position]
  }
  return height + marginsOf(position) <= ctx.height
}

/** The least height of a canvas that keeps its legends. */
export function minLegendHeight(ctx: LegendContext): number {
  const blocks = blocksByLegend.get(ctx.legend) ?? []
  if (blocks.length === 0) {
    return 0
  }
  const position = positionOf(ctx)
  const { height } = stackSize(blocks)
  return isRow(position) ? (height + PLOT_GAP + EDGE_GAP) / MAX_INSET_SHARE : height + marginsOf(position)
}

/** Stacks every legend block registered during a render (color, size) at the position, and returns the plot inset it needs. Leaves them out when they would run under the title or the footer. */
export function layoutLegends(ctx: LegendContext): Margin {
  const blocks = blocksByLegend.get(ctx.legend) ?? []
  const noInset = { top: 0, right: 0, bottom: 0, left: 0 }
  if (blocks.length === 0) {
    return noInset
  }
  const position = positionOf(ctx)
  const stack = stackSize(blocks)
  const inset = stackInset(ctx, stack, position)
  if (!hasRoomFor(ctx, stack, position, inset)) {
    clearLegends(ctx)
    return noInset
  }
  const [left, top] = stackOrigin(ctx, stack, position, inset)
  if (isCorner(position)) {
    const box = backgroundBox(stack, [left, top])
    drawBackground(ctx, box)
  }
  let blockTop = top
  for (const { group, height } of blocks) {
    group.setAttribute('transform', `translate(${left},${blockTop})`)
    blockTop += height + BLOCK_GAP
  }
  return inset
}

function riseOf(ctx: LegendContext, noticeHeight: number): number {
  const isAtBottom = positionOf(ctx).startsWith('bottom-')
  return isAtBottom ? noticeHeight : 0
}

/** Moves the legends up when they float at the bottom of the map. */
export function raiseLegends(ctx: LegendContext, noticeHeight: number): void {
  const rise = riseOf(ctx, noticeHeight)
  if (rise > 0) {
    ctx.legend.setAttribute('transform', `translate(0,${-rise})`)
  }
}

/** What the legends hide of the map, once raised. Undefined when they are beside it. */
export function floatingLegendBox(ctx: LegendContext, noticeHeight: number): LabelBox | undefined {
  const blocks = blocksByLegend.get(ctx.legend) ?? []
  const position = positionOf(ctx)
  if (blocks.length === 0 || !isCorner(position)) {
    return undefined
  }
  const stack = stackSize(blocks)
  const origin = cornerOrigin(ctx, stack, position)
  const box = backgroundBox(stack, origin)
  return { ...box, y: box.y - riseOf(ctx, noticeHeight) }
}

export function clearLegends({ legend }: Pick<LegendContext, 'legend'>): void {
  legend.replaceChildren()
  blocksByLegend.delete(legend)
}

/** Adds a group for one legend, which `layoutLegends` puts in its place. */
function appendBlock({ legend }: LegendContext, { width, height }: Size): SVGGElement {
  const group = d3.select(legend).append('g').attr('class', 'bc-map__legend__block').node()!
  const blocks = blocksByLegend.get(legend) ?? []
  blocksByLegend.set(legend, [...blocks, { group, width, height }])
  return group
}

function appendText(parent: SVGGElement, text: string, { x, anchor }: TextAnchor, y: number, fontSize: number): d3.Selection<SVGTextElement, unknown, null, undefined> {
  return d3.select(parent)
    .append('text')
    .attr('x', x)
    .attr('y', y)
    .attr('text-anchor', anchor)
    .attr('font-size', `${fontSize}px`)
    .attr('fill', TEXT_FILL)
    .text(text)
}

function drawTitle(parent: SVGGElement, title: string, anchor: TextAnchor, top: number): void {
  const text = appendText(parent, title, anchor, top + TITLE_BASELINE, TITLE_FONT_PX)
  text.attr('class', 'bc-map__legend__title').attr('font-weight', TITLE_FONT_WEIGHT)
}

function appendGradient(parent: SVGGElement, ramp: string[]): string {
  gradientCounter += 1
  const id = `bc-map-gradient-${gradientCounter}`
  const gradient = d3.select(parent).append('linearGradient').attr('id', id)
  gradient.selectAll('stop')
    .data(ramp)
    .join('stop')
    .attr('offset', (_, index) => index / (ramp.length - 1))
    .attr('stop-color', color => color)
  return id
}

function drawGradient(parent: SVGGElement, scale: ColorScale, x: number, top: number, numberFormat = defaultFormat(scale)): void {
  const [min, max] = scale.domain
  const group = d3.select(parent)
    .append('g')
    .attr('class', 'bc-map__legend__gradient')
    .attr('transform', `translate(${x},${top})`)
    .node()!
  const gradientId = appendGradient(group, scale.ramp)
  d3.select(group)
    .append('rect')
    .attr('width', GRADIENT_WIDTH)
    .attr('height', GRADIENT_BAR_HEIGHT)
    .attr('fill', `url(#${gradientId})`)
  appendText(group, formatValueLabel(min, numberFormat), { x: 0, anchor: Anchor.Start }, GRADIENT_LABEL_BASELINE, GRADIENT_FONT_PX)
  appendText(group, formatValueLabel(max, numberFormat), { x: GRADIENT_WIDTH, anchor: Anchor.End }, GRADIENT_LABEL_BASELINE, GRADIENT_FONT_PX)
}

function hatchSwatch({ svg, config }: LegendContext, item: SVGGElement): void {
  d3.select(item)
    .insert('rect', 'text')
    .attr('class', 'bc-map__legend__no-data-hatch')
    .attr('width', SWATCH_PX)
    .attr('height', SWATCH_PX)
    .attr('fill', noDataHatch(svg, config))
}

function drawEntries(ctx: LegendContext, parent: SVGGElement, entries: LegendEntry[], anchor: Anchor, top: number): void {
  const labels = entries.map(entry => entry.label)
  const colors = entries.map(entry => entry.color)
  const layout = itemsLayout(positionOf(ctx))
  const items = renderLegend(parent, labels, colors, top, layout, anchor, ctx.width, ctx.height)
  const legendItems = d3.select(items)
    .selectAll<SVGGElement, unknown>('.bc-legend-item')
    .classed('bc-map__legend__item', true)
    .attr('data-legend-key', (_, index) => entries[index].key)
    .each((_, index, nodes) => emphasizeFromLegend(ctx, nodes[index], entries[index]))
  legendItems
    .filter((_, index) => entries[index].isHatched === true)
    .each((_, index, nodes) => hatchSwatch(ctx, nodes[index]))
  legendItems
    .filter((_, index) => entries[index].isOutlined === true)
    .select('rect')
    .attr('stroke', TEXT_FILL)
}

/** Along the plot the anchor moves each row; beside it, it moves the whole stack down. */
function rowAnchorOf(ctx: LegendContext): Anchor {
  const isAlongPlot = isRow(positionOf(ctx))
  return isAlongPlot ? ctx.options.legendAnchor ?? Anchor.Start : Anchor.Start
}

function heightOf({ top, bottom }: SymbolExtent): number {
  return top + bottom
}

function sizeLegendEntries(values: number[], radius: (value: number) => number, { shape, numberFormat }: SizeLegendOptions): SizeLegendEntry[] {
  const largestFirst = d3.sort(values, value => -value)
  const largest = symbolExtent(shape, radius(largestFirst[0]))
  let nextLabelY = SIZE_LINE_PX / 2
  return largestFirst.map((value) => {
    const symbolRadius = radius(value)
    const extent = symbolExtent(shape, symbolRadius)
    const top = heightOf(largest) - heightOf(extent)
    const labelY = Math.max(top, nextLabelY)
    nextLabelY = labelY + SIZE_LINE_PX
    const label = formatValueLabel(value, numberFormat ?? ',')
    const outline = symbolPath(shape, symbolRadius)
    return { label, outline, extent, top, labelY }
  })
}

/** Symbols resting on the same point, each with a line from its top to its value. */
function drawNestedSymbols(parent: SVGGElement, entries: SizeLegendEntry[], [left, top]: [number, number]): void {
  const centreX = entries[0].extent.halfWidth
  const labelX = 2 * centreX + SIZE_LABEL_GAP
  const group = d3.select(parent)
    .append('g')
    .attr('class', 'bc-map__legend__size')
    .attr('transform', `translate(${left},${top})`)
    .attr('fill', 'none')
    .attr('stroke-width', SIZE_STROKE_WIDTH)
  group.selectAll('path')
    .data(entries)
    .join('path')
    .attr('d', entry => entry.outline)
    .attr('transform', entry => `translate(${centreX},${entry.top + entry.extent.top})`)
    .attr('stroke', TEXT_FILL)
  group.selectAll('line')
    .data(entries)
    .join('line')
    .attr('x1', centreX)
    .attr('y1', entry => entry.top)
    .attr('x2', labelX - 2)
    .attr('y2', entry => entry.labelY)
    .attr('stroke', TEXT_FILL)
  for (const { label, labelY } of entries) {
    const text = appendText(group.node()!, label, { x: labelX, anchor: Anchor.Start }, labelY, SIZE_FONT_PX)
    text.attr('dy', '0.35em')
  }
}

export function drawSizeLegend(ctx: LegendContext, values: number[], radius: (value: number) => number, opts: SizeLegendOptions): void {
  if (values.length === 0) {
    return
  }
  const entries = sizeLegendEntries(values, radius, opts)
  const labelWidths = entries.map(entry => measureTextWidth(entry.label, SIZE_FONT_PX))
  const { extent: largest } = entries[0]
  const symbolsWidth = 2 * largest.halfWidth + SIZE_LABEL_GAP + Math.max(...labelWidths)
  const labelsHeight = entries.at(-1)!.labelY + SIZE_LINE_PX / 2
  const title = truncateToWidth(opts.title ?? '', ctx.width, TITLE_FONT_PX)
  const titleWidth = measureTextWidth(title, TITLE_FONT_PX, TITLE_FONT_WEIGHT)
  const titleHeight = title ? TITLE_HEIGHT : 0
  const block = appendBlock(ctx, {
    width: Math.max(symbolsWidth, titleWidth),
    height: titleHeight + Math.max(heightOf(largest), labelsHeight),
  })
  const rowAnchor = rowAnchorOf(ctx)
  const share = anchorShare(rowAnchor)
  if (title) {
    drawTitle(block, title, { x: ctx.width * share, anchor: rowAnchor }, 0)
  }
  const left = (ctx.width - symbolsWidth) * share
  drawNestedSymbols(block, entries, [left, titleHeight])
}

export function drawColorLegend(ctx: LegendContext, scale: ColorScale, opts: ColorLegendOptions): void {
  const position = positionOf(ctx)
  const noDataColor = opts.noDataColor ?? defaultNoDataFill(ctx.config)
  const content = measureContent(scale, { ...opts, noDataColor }, position, ctx.width)
  if (content.height === 0) {
    return
  }
  const block = appendBlock(ctx, content)
  const rowAnchor = rowAnchorOf(ctx)
  const share = anchorShare(rowAnchor)
  let top = 0
  if (content.title) {
    const titleX = ctx.width * share
    drawTitle(block, content.title, { x: titleX, anchor: rowAnchor }, top)
    top += TITLE_HEIGHT
  }
  if (content.hasGradient) {
    const gradientX = (ctx.width - GRADIENT_WIDTH) * share
    drawGradient(block, scale, gradientX, top, opts.numberFormat)
    top += GRADIENT_HEIGHT
  }
  if (content.entries.length > 0) {
    drawEntries(ctx, block, content.entries, rowAnchor, top)
  }
}
