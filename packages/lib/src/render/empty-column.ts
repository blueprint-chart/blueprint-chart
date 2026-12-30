import * as d3 from 'd3'
import type { ChartData, ChartOptions } from '../charts/types'
import { contentSize, DEFAULT_HEIGHT, DEFAULT_WIDTH } from '../charts/canvas/canvas'
import { resolveBackgroundColor } from '../charts/contrast'
import { OVERLAY_CHART_TYPES } from '../charts/overlays/overlays'
import { UNNAMED_COLUMN } from '../charts/parse-data'
import { wrapToWidth } from '../charts/text-measure'
import { resolveScatterMapping } from '../charts/types/scatter/mapping'
import { numericColumn } from '../charts/types/scatter/points'
import { ChartType } from '../enums'
import { plotSvg } from './post-render'

const SINGLE_COLUMN_TYPES: ReadonlySet<string> = new Set([
  ChartType.Pie,
  ChartType.Donut,
  ChartType.BarVertical,
  ChartType.BarHorizontal,
  ChartType.VerticalBar,
  ChartType.HorizontalBar,
  ChartType.Line,
  ChartType.Area,
])
const SEVERAL_COLUMN_TYPES: ReadonlySet<string> = new Set([
  ChartType.BarGrouped,
  ChartType.BarSplit,
  ChartType.BarStacked,
  ChartType.ColumnStacked,
  ChartType.BarMulti,
  ChartType.LineMulti,
  ChartType.AreaStacked,
  ChartType.DotPlot,
])
const FONT_PX = 14
const LINE_PX = 18
const INSET = 16
const HALO_WIDTH = 4

function hasNumbers(values: number[]): boolean {
  return values.some(value => Number.isFinite(value))
}

function emptyScatterColumn(data: ChartData, options: ChartOptions): string | undefined {
  const { x, y, size } = resolveScatterMapping(data, options)
  const empty = [x, y, size].find((name) => {
    const values = numericColumn(data, name)
    return values !== undefined && !hasNumbers(values)
  })
  const isUnplaced = x === undefined || y === undefined
  return empty ?? (isUnplaced ? data.textColumns?.[0]?.name : undefined)
}

function emptyColumn(chartType: string, data: ChartData, options: ChartOptions): string | undefined {
  const overlays = OVERLAY_CHART_TYPES.has(chartType) ? options.overlays : undefined
  const claimed = new Set(overlays?.flatMap(overlay => overlay.columns))
  const columns = data.series ?? [{ name: UNNAMED_COLUMN, values: data.values }]
  const unclaimed = columns.filter(column => !claimed.has(column.name))
  const candidates = unclaimed.length > 0 ? unclaimed : columns
  const drawn = SINGLE_COLUMN_TYPES.has(chartType) ? candidates.slice(0, 1) : candidates
  const hasNumber = drawn.some(({ values }) => hasNumbers(values))
  return hasNumber ? undefined : drawn[0]?.name
}

/** The column that leaves a chart with nothing to draw, as it holds no number. The first one when several are drawn. */
export function findEmptyColumn(chartType: string, data: ChartData, options: ChartOptions): string | undefined {
  if (data.labels.length === 0) {
    return undefined
  }
  if (chartType === ChartType.Scatter) {
    return emptyScatterColumn(data, options)
  }
  const isSupported = SINGLE_COLUMN_TYPES.has(chartType) || SEVERAL_COLUMN_TYPES.has(chartType)
  return isSupported ? emptyColumn(chartType, data, options) : undefined
}

/** Part of the SVG, so that exports show it too. */
export function drawEmptyColumn(container: HTMLElement, column: string): void {
  const svg = plotSvg(container)
  const body = svg?.parentElement
  if (!svg || !body) {
    return
  }
  // Stacked bars write a missing value as 0.
  svg.querySelectorAll('.bc-value-label').forEach(label => label.remove())
  const size = contentSize(body)
  const width = size.width || DEFAULT_WIDTH
  const height = size.height || DEFAULT_HEIGHT
  // The header and the footer of a chart of fixed height cover its plot.
  const top = Number(body.dataset.headerH ?? 0)
  const bottom = height - Number(body.dataset.footerH ?? 0)
  const message = `Column "${column}" has no numbers`
  const lines = wrapToWidth(message, width - 2 * INSET, FONT_PX)
  const middle = (top + bottom) / 2
  const firstLine = middle - (lines.length - 1) * LINE_PX / 2
  d3.select(svg)
    .append('text')
    .attr('class', 'bc-empty-message')
    .attr('font-size', `${FONT_PX}px`)
    .attr('text-anchor', 'middle')
    .attr('fill', 'var(--bc-text-color, #555)')
    .attr('stroke', resolveBackgroundColor(container))
    .attr('stroke-width', HALO_WIDTH)
    .attr('stroke-linejoin', 'round')
    .attr('paint-order', 'stroke')
    .selectAll('tspan')
    .data(lines)
    .join('tspan')
    .attr('x', width / 2)
    .attr('y', (_, i) => firstLine + i * LINE_PX)
    .attr('dy', '0.35em')
    .text(line => line)
}
