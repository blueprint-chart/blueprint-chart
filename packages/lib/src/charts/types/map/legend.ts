import * as d3 from 'd3'
import { Anchor, LegendPosition } from '../../../enums'
import { formatValueLabel } from '../../format-helpers'
import { NARROW_THRESHOLD } from '../../legend/direct-labels'
import { renderLegend } from '../../legend/legend'
import { estimateLegendSize } from '../../legend/legend-size'
import { measureTextWidth, truncateToWidth } from '../../text-measure'
import type { ChartOptions, Margin } from '../../types'
import type { ColorBin, ColorScale } from './color-scale'
import type { MapContext } from './context'

export const NO_DATA_KEY = 'no-data'
export const NO_DATA_LABEL = 'No data'
export const NO_DATA_FILL = 'var(--bc-map-no-data, #d9d9d6)'

const TEXT_FILL = 'var(--bc-text-color, #555)'
const PLOT_GAP = 10
const EDGE_GAP = 5
const TITLE_FONT_PX = 12
const TITLE_HEIGHT = 20
const TITLE_BASELINE = 11
const GRADIENT_WIDTH = 160
const GRADIENT_BAR_HEIGHT = 10
const GRADIENT_HEIGHT = 32
const GRADIENT_FONT_PX = 11
const GRADIENT_LABEL_BASELINE = 22
/** Share of the canvas the legend may take, so that some map is always left. */
const MAX_INSET_SHARE = 0.6
const SIDE_POSITIONS: string[] = [LegendPosition.Left, LegendPosition.Right]

export interface LegendEntry {
  key: string
  label: string
  color: string
}

export interface ColorLegendOptions {
  title?: string
  numberFormat?: string
  noData: boolean
  noDataColor?: string
}

type LegendPlacement = Pick<ChartOptions, 'legendPosition' | 'legendAnchor'>

interface LegendBlock {
  entries: LegendEntry[]
  title: string
  hasGradient: boolean
  width: number
  height: number
}

interface TextAnchor {
  x: number
  anchor: Anchor
}

let gradientCounter = 0

function isSide(position: string): boolean {
  return SIDE_POSITIONS.includes(position)
}

/** A side legend would squeeze the map on a narrow container, so it goes above. */
export function resolveLegendPosition(position: LegendPosition | undefined, width: number): LegendPosition {
  const requested = position ?? LegendPosition.Top
  return isSide(requested) && width < NARROW_THRESHOLD ? LegendPosition.Top : requested
}

function roundEdge(value: number): number {
  return Math.abs(value) >= 1000 ? Math.round(value) : Number(value.toPrecision(4))
}

function edgeLabel(value: number, numberFormat?: string): string {
  return numberFormat ? formatValueLabel(value, numberFormat) : formatValueLabel(roundEdge(value), ',')
}

function binLabel({ from, to }: ColorBin, numberFormat?: string): string {
  const start = edgeLabel(from, numberFormat)
  return from === to ? start : `${start} – ${edgeLabel(to, numberFormat)}`
}

/** Bins or categories, plus "No data" when some region has none. */
export function colorLegendEntries(scale: ColorScale, opts: ColorLegendOptions): LegendEntry[] {
  const bins = scale.bins.map((bin, index) => ({
    key: String(index),
    label: binLabel(bin, opts.numberFormat),
    color: bin.color,
  }))
  const categories = scale.categories.map(({ label, color }) => ({ key: label, label, color }))
  const noData = { key: NO_DATA_KEY, label: NO_DATA_LABEL, color: opts.noDataColor ?? NO_DATA_FILL }
  return [...bins, ...categories, ...(opts.noData ? [noData] : [])]
}

function needsGradient(scale: ColorScale): boolean {
  const hasValues = scale.domain.some(edge => edge !== 0)
  return scale.kind !== 'categorical' && scale.bins.length === 0 && hasValues
}

function measureBlock(scale: ColorScale, opts: ColorLegendOptions, position: string, plotWidth: number): LegendBlock {
  const entries = colorLegendEntries(scale, opts)
  const hasGradient = needsGradient(scale)
  if (entries.length === 0 && !hasGradient) {
    return { entries, title: '', hasGradient, width: 0, height: 0 }
  }
  const labels = entries.map(entry => entry.label)
  const items = estimateLegendSize(labels, position, plotWidth)
  const bodyWidth = Math.max(items.width, GRADIENT_WIDTH)
  const titleSpace = isSide(position) ? bodyWidth : plotWidth
  const title = truncateToWidth(opts.title ?? '', titleSpace, TITLE_FONT_PX)
  const titleHeight = title ? TITLE_HEIGHT : 0
  const gradientHeight = hasGradient ? GRADIENT_HEIGHT : 0
  const contentWidth = hasGradient ? bodyWidth : items.width
  return {
    entries,
    title,
    hasGradient,
    width: Math.max(contentWidth, measureTextWidth(title, TITLE_FONT_PX)),
    height: titleHeight + gradientHeight + items.height,
  }
}

/** Room the legend needs around the plot, known before the map is fitted into what is left. */
export function legendInset(
  scale: ColorScale,
  opts: ColorLegendOptions,
  placement: LegendPlacement,
  [width, height]: [number, number],
): Margin {
  const position = placement.legendPosition ?? LegendPosition.Top
  const block = measureBlock(scale, opts, position, width)
  const inset: Margin = { top: 0, right: 0, bottom: 0, left: 0 }
  if (block.height > 0) {
    const [needed, available] = isSide(position) ? [block.width, width] : [block.height, height]
    inset[position] = Math.min(needed + PLOT_GAP + EDGE_GAP, available * MAX_INSET_SHARE)
  }
  return inset
}

function blockLeft(ctx: MapContext, block: LegendBlock, position: string): number {
  if (position === LegendPosition.Left) {
    return -(block.width + PLOT_GAP)
  }
  return position === LegendPosition.Right ? ctx.width + PLOT_GAP : 0
}

function anchorShare(anchor: Anchor): number {
  const shares = { [Anchor.Start]: 0, [Anchor.Middle]: 0.5, [Anchor.End]: 1 }
  return shares[anchor] ?? 0
}

function blockTop(ctx: MapContext, block: LegendBlock, position: string, anchor: Anchor): number {
  if (isSide(position)) {
    return (ctx.height - block.height) * anchorShare(anchor)
  }
  return position === LegendPosition.Bottom ? ctx.height + PLOT_GAP : -(block.height + PLOT_GAP)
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
  text.attr('class', 'bc-map__legend__title').attr('font-weight', 600)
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

function drawGradient(parent: SVGGElement, scale: ColorScale, x: number, top: number, numberFormat?: string): void {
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
  appendText(group, edgeLabel(min, numberFormat), { x: 0, anchor: Anchor.Start }, GRADIENT_LABEL_BASELINE, GRADIENT_FONT_PX)
  appendText(group, edgeLabel(max, numberFormat), { x: GRADIENT_WIDTH, anchor: Anchor.End }, GRADIENT_LABEL_BASELINE, GRADIENT_FONT_PX)
}

function drawEntries(ctx: MapContext, entries: LegendEntry[], position: string, anchor: Anchor, [left, top]: [number, number]): void {
  const labels = entries.map(entry => entry.label)
  const colors = entries.map(entry => entry.color)
  const items = renderLegend(ctx.legend, labels, colors, top, position, anchor, ctx.width, ctx.height, left)
  d3.select(items)
    .selectAll('.bc-legend-item')
    .classed('bc-map__legend__item', true)
    .attr('data-legend-key', (_, index) => entries[index].key)
}

export function drawColorLegend(ctx: MapContext, scale: ColorScale, opts: ColorLegendOptions): void {
  const position = ctx.options.legendPosition ?? LegendPosition.Top
  const anchor = ctx.options.legendAnchor ?? Anchor.Start
  const block = measureBlock(scale, opts, position, ctx.width)
  const left = blockLeft(ctx, block, position)
  // Along the plot the anchor moves each row; beside it, it moves the whole block down.
  const rowAnchor = isSide(position) ? Anchor.Start : anchor
  const share = anchorShare(rowAnchor)
  let top = blockTop(ctx, block, position, anchor)
  if (block.title) {
    const titleX = left + ctx.width * share
    drawTitle(ctx.legend, block.title, { x: titleX, anchor: rowAnchor }, top)
    top += TITLE_HEIGHT
  }
  if (block.hasGradient) {
    const gradientX = left + (ctx.width - GRADIENT_WIDTH) * share
    drawGradient(ctx.legend, scale, gradientX, top, opts.numberFormat)
    top += GRADIENT_HEIGHT
  }
  if (block.entries.length > 0) {
    drawEntries(ctx, block.entries, position, rowAnchor, [left, top])
  }
}
