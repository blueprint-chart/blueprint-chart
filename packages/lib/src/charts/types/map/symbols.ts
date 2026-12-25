import * as d3 from 'd3'
import { needAsset } from '../../../render/assets'
import { featureJoin, getSceneTransition } from '../../../transitions'
import { formatValueLabel } from '../../format-helpers'
import { parseNumericCell } from '../../number-parse'
import { DEFAULT_COLORS } from '../../palettes'
import { numberRepeatedLabels } from '../../parse-data'
import type { ChartData, LayerConfig } from '../../types'
import { buildColorScale, colorScaleSpec, type ColorScale } from './color-scale'
import { columnValues } from './columns'
import { isPlacedByName, layersOf, parseInRange, parseLonLat } from './config'
import { registerMapLayer, registerMapLegend, type LegendContext, type MapContext } from './context'
import { loadGazetteer, peekGazetteer } from './gazetteer'
import { drawLabels, type LabelCandidate, type LabelPosition } from './labels'
import { drawColorLegend, drawSizeLegend, NO_DATA_FILL } from './legend'
import { clippedRegion, regionCentre } from './region-labels'
import { addTooltips, afterJoin, formatCell, legendKeyOf, matchRows, noticeRows, textProp, type RegionSource } from './regions'
import { buildSizeScale, sizeLegendValues, type SizeScale } from './size-scale'
import { resolveShape, symbolExtent, symbolPath, symbolTop, type SymbolShapeName } from './symbol-shapes'

type Cell = number | string | undefined
type LonLat = [number, number]

export const SYMBOL_GROUP_SELECTOR = 'g.bc-map__symbols'
const SYMBOL_SELECTOR = 'g.bc-map__symbol'
const SHAPE_SELECTOR = 'path.bc-map__symbol__shape'
const SYMBOLS_ORDER = 40
const DEFAULT_MAX_RADIUS = 30
const DEFAULT_OPACITY = 0.75
const SYMBOL_STROKE = 'var(--bc-map-symbol-stroke, #333)'
const SYMBOL_STROKE_WIDTH = 1
const SINGLE_COLOR_KEY = 'single'
const REPEAT_NUMBER = / \(\d+\)$/
/** An empty path has nothing to interpolate from. */
const COLLAPSED_RADIUS = 0.01
/** On a very small map, cut spikes are better than hardly any map. */
const MIN_SPIKE_FIT_RATIO = 0.5
const LABEL_GAP = 3
const LABEL_POSITIONS: LabelPosition[] = ['E', 'W', 'N', 'S', 'NE', 'NW', 'SE', 'SW']

export interface SymbolDatum {
  /** Unique in the layer, unlike the id: rows may share a label. */
  key: string
  /** Region id, or the row label of a symbol placed by coordinates or by name. */
  id: string
  label: string
  lonLat: LonLat
  x: number
  y: number
  r: number
  value: number | undefined
  color: string
  colorValue: Cell
  legendKey: string
  shape: SymbolShapeName
  /** In degrees. */
  angle: number
  /** Labels of the data rows the symbol stands for. */
  members: string[]
}

interface PlacedRow {
  key: string
  id: string
  label: string
  /** Index in the data. */
  row: number
  lonLat: LonLat
}

interface Placement {
  placed: PlacedRow[]
  /** Labels of the rows without usable coordinates. */
  skipped: string[]
  /** Labels of the rows that name no region, or the places that are unknown. */
  unmatched: string[]
}

type SizedRow = PlacedRow & { value: number | undefined }

/** What the marks and their legend share, before the map is projected. */
interface ScaledLayer extends Placement {
  placed: SizedRow[]
  sizeScale: SizeScale
  colorColumn?: Cell[]
  colorScale?: ColorScale
}

export interface SymbolLayerData {
  /** From back to front. */
  symbols: SymbolDatum[]
  skipped: string[]
  unmatched: string[]
  colorScale?: ColorScale
  sizeMax: number
}

function isPlacedByLonLat(layer: LayerConfig): boolean {
  return layer.props.at === 'lonlat'
}

export function isPlacedByCoordinates(layer: LayerConfig): boolean {
  return isPlacedByLonLat(layer) || isPlacedByName(layer)
}

function columnIssue(source: RegionSource, layer: LayerConfig, key: string): string | undefined {
  const name = textProp(layer, key)
  if (name) {
    return columnValues(source.data, name) ? undefined : `Column "${name}" not found`
  }
  // By default a symbol is sized by the first column, which may well be a longitude here.
  return isPlacedByLonLat(layer) ? `Symbols need a ${key} column` : undefined
}

function placementColumns(layer: LayerConfig): string[] {
  if (isPlacedByLonLat(layer)) {
    return ['lon', 'lat']
  }
  // Without a place column, the row labels are the places.
  return isPlacedByName(layer) && layer.props.place ? ['place'] : []
}

function gazetteerIssue(): string | undefined {
  const gazetteer = peekGazetteer()
  if (!gazetteer) {
    return 'Loading places…'
  }
  return 'error' in gazetteer ? gazetteer.error : undefined
}

/** Why the layer cannot be drawn at all, or not yet. */
function layerIssue(source: RegionSource, layer: LayerConfig): string | undefined {
  const keys = [...placementColumns(layer), 'size']
  const issues = keys.map(key => columnIssue(source, layer, key))
  const issue = issues.find(message => message !== undefined)
  return issue ?? (isPlacedByName(layer) ? gazetteerIssue() : undefined)
}

function placeOnRegions(source: RegionSource, layer: LayerConfig): Placement {
  const features = source.basemap?.features ?? []
  const { rowByRegion, unmatched } = matchRows(source, layer)
  const clipRegion = clippedRegion(source)
  const shown = clipRegion ? [clipRegion] : features
  const placed: PlacedRow[] = []
  const skipped: string[] = []
  for (const feature of shown) {
    const { id, name } = feature.properties
    const row = rowByRegion.get(id)
    if (row === undefined) {
      continue
    }
    const lonLat = regionCentre(feature)
    if (lonLat) {
      placed.push({ key: id, id, label: name, row, lonLat })
    }
    else {
      skipped.push(source.data.labels[row])
    }
  }
  return { placed, skipped, unmatched }
}

/** The rows that have a point, with the label of their row for both name and id. */
function placedRows({ labels }: ChartData, points: (LonLat | undefined)[]): PlacedRow[] {
  const keys = numberRepeatedLabels(labels)
  return labels.flatMap((label, row) => {
    const lonLat = points[row]
    return lonLat ? [{ key: keys[row], id: label, label, row, lonLat }] : []
  })
}

function placeOnCoordinates({ data }: RegionSource, { props }: LayerConfig): Placement {
  const lons = columnValues(data, props.lon) ?? []
  const lats = columnValues(data, props.lat) ?? []
  const points = data.labels.map((_, row) => parseLonLat(`${lons[row]},${lats[row]}`))
  const skipped = data.labels.filter((_, row) => !points[row])
  return { placed: placedRows(data, points), skipped, unmatched: [] }
}

function placeNames({ data }: RegionSource, layer: LayerConfig): string[] {
  const column = textProp(layer, 'place')
  if (!column) {
    // The parser numbers the rows that share a label.
    return data.labels.map(label => label.replace(REPEAT_NUMBER, ''))
  }
  const cells = columnValues(data, column) ?? []
  return data.labels.map((label, row) => String(cells[row] ?? '') || label)
}

function placeOnNames(source: RegionSource, layer: LayerConfig): Placement {
  const gazetteer = peekGazetteer()
  if (!gazetteer || 'error' in gazetteer) {
    return { placed: [], skipped: [], unmatched: [] }
  }
  const names = placeNames(source, layer)
  const points = names.map(name => gazetteer.resolve(name)?.lonLat)
  const notFound = names.filter((_, row) => !points[row])
  return { placed: placedRows(source.data, points), skipped: [], unmatched: [...new Set(notFound)] }
}

function placeRows(source: RegionSource, layer: LayerConfig): Placement {
  if (isPlacedByName(layer)) {
    return placeOnNames(source, layer)
  }
  return isPlacedByLonLat(layer) ? placeOnCoordinates(source, layer) : placeOnRegions(source, layer)
}

/** Where the symbols placed by coordinates are, to frame them. */
export function symbolPoints(source: RegionSource, layer: LayerConfig): LonLat[] {
  if (!isPlacedByCoordinates(layer) || layerIssue(source, layer)) {
    return []
  }
  const { placed } = placeRows(source, layer)
  return placed.map(({ lonLat }) => lonLat)
}

function numberIn(column: Cell[] | undefined, row: number): number | undefined {
  return parseNumericCell(String(column?.[row] ?? ''))
}

function scaleLayer(source: RegionSource, layer: LayerConfig): ScaledLayer {
  const { data, options } = source
  const { props } = layer
  const placement = placeRows(source, layer)
  const sizes = columnValues(data, props.size)
  const rows = placement.placed.map((placedRow): SizedRow => ({ ...placedRow, value: numberIn(sizes, placedRow.row) }))
  const maxRadius = parseInRange(props.maxSize, [0, Infinity]) ?? DEFAULT_MAX_RADIUS
  // A row that is not on the map, such as a "World" total, must not stretch the scales.
  const sizeScale = buildSizeScale(rows.map(({ value }) => value), maxRadius)
  const placed = rows.filter(({ value }) => sizeScale.radius(value) > 0)
  const colorName = textProp(layer, 'color')
  const colorColumn = colorName ? columnValues(data, colorName) : undefined
  if (!colorColumn) {
    return { ...placement, placed, sizeScale }
  }
  const colorValues = placed.map(({ row }) => colorColumn[row])
  const spec = colorScaleSpec(props, options.colors ?? DEFAULT_COLORS, colorValues)
  const colorScale = buildColorScale(colorValues, spec)
  return { ...placement, placed, sizeScale, colorColumn, colorScale }
}

/** Out of the projection itself, unlike a point that is only out of sight in this view. */
function isOutsideProjection({ projection }: MapContext, lonLat: LonLat): boolean {
  const point = projection(lonLat)
  return !point?.every(Number.isFinite)
}

function layerShape(layer: LayerConfig): SymbolShapeName {
  const name = textProp(layer, 'shape')
  return resolveShape(name)
}

type SymbolOrder = (a: SymbolDatum, b: SymbolDatum) => number

/** Large symbols go behind small ones, and spikes behind those standing in front of them. */
function depthOrder(shape: SymbolShapeName): SymbolOrder {
  return shape === 'spike' ? (a, b) => a.y - b.y : (a, b) => b.r - a.r
}

export function symbolData(ctx: MapContext, layer: LayerConfig): SymbolLayerData {
  const { placed, skipped, unmatched, sizeScale, colorColumn, colorScale } = scaleLayer(ctx, layer)
  const [singleColor] = ctx.options.colors ?? DEFAULT_COLORS
  const angleName = textProp(layer, 'angle')
  const angles = angleName ? columnValues(ctx.data, angleName) : undefined
  const shape = layerShape(layer)
  const outside: string[] = []
  const symbols: SymbolDatum[] = []
  for (const { key, id, label, row, lonLat, value } of placed) {
    const rowLabel = ctx.data.labels[row]
    const point = ctx.project(lonLat)
    if (!point) {
      if (isOutsideProjection(ctx, lonLat)) {
        outside.push(rowLabel)
      }
      continue
    }
    const [x, y] = point
    const colorValue = colorColumn?.[row]
    const scaledColor = colorScale?.color(colorValue) ?? NO_DATA_FILL
    symbols.push({
      key,
      id,
      label,
      lonLat,
      x,
      y,
      r: sizeScale.radius(value),
      value,
      color: colorScale ? scaledColor : singleColor,
      colorValue,
      legendKey: colorScale ? legendKeyOf(colorScale, colorValue) : SINGLE_COLOR_KEY,
      shape,
      angle: numberIn(angles, row) ?? 0,
      members: [rowLabel],
    })
  }
  return {
    symbols: d3.sort(symbols, depthOrder(shape)),
    skipped: [...skipped, ...outside],
    unmatched,
    colorScale,
    sizeMax: sizeScale.max,
  }
}

/** Regions and other symbol layers number their bins the same way. */
function legendKeyPrefix(layerIndex: number): string {
  return `symbols-${layerIndex}-`
}

function drawLayerLegend(ctx: LegendContext, layer: LayerConfig, index: number): void {
  if (layerIssue(ctx, layer)) {
    return
  }
  const { placed, sizeScale, colorColumn, colorScale } = scaleLayer(ctx, layer)
  const legendTitle = textProp(layer, 'legendTitle')
  const hasSizeLegend = String(layer.props.sizeLegend) !== 'false'
  if (hasSizeLegend && placed.length > 0) {
    const values = sizeLegendValues(sizeScale.max, textProp(layer, 'sizeLegendValues'))
    const title = legendTitle ?? textProp(layer, 'size')
    const numberFormat = textProp(layer, 'numberFormat')
    drawSizeLegend(ctx, values, sizeScale.radius, { title, numberFormat, shape: layerShape(layer) })
  }
  if (colorScale) {
    const colorName = textProp(layer, 'color')
    const title = hasSizeLegend ? colorName : legendTitle ?? colorName
    const noData = placed.some(({ row }) => colorScale.color(colorColumn?.[row]) === undefined)
    drawColorLegend(ctx, colorScale, { title, noData, keyPrefix: legendKeyPrefix(index) })
  }
}

function drawSymbolsLegend(ctx: LegendContext, layers: LayerConfig[]): void {
  layers.forEach((layer, index) => drawLayerLegend(ctx, layer, index))
}

function outlineOf({ shape, r, angle }: SymbolDatum): string {
  return symbolPath(shape, r, angle)
}

function collapsedOutline({ shape, angle }: SymbolDatum): string {
  return symbolPath(shape, COLLAPSED_RADIUS, angle)
}

function joinSymbols(ctx: MapContext, group: SVGGElement, symbols: SymbolDatum[], opacity: number, keyPrefix: string): void {
  const scene = getSceneTransition(ctx.container)
  featureJoin<SymbolDatum>(scene, {
    role: 'mark-per-category',
    parent: group,
    selector: SYMBOL_SELECTOR,
    data: symbols,
    key: symbol => symbol.key,
    insert: (enter) => {
      const entered = enter.append('g').attr('class', 'bc-map__symbol')
      entered.append('path').attr('class', 'bc-map__symbol__shape').attr('d', collapsedOutline)
      return entered
    },
    attrs: ({ id, legendKey, x, y }) => ({
      'data-emphasis-id': id,
      'data-legend-key': `${keyPrefix}${legendKey}`,
      'transform': `translate(${x},${y})`,
    }),
    // Its shape shrinks instead: the emphasis owns the opacity.
    exitTo: () => ({}),
  })
  featureJoin<SymbolDatum>(scene, {
    role: 'mark-per-category',
    parent: group,
    selector: SHAPE_SELECTOR,
    data: symbols,
    key: symbol => symbol.key,
    // Each shape enters with its symbol, in the join above.
    insert: enter => enter.append('path'),
    attrs: symbol => ({
      'd': outlineOf(symbol),
      'fill': symbol.color,
      'fill-opacity': opacity,
      'stroke': SYMBOL_STROKE,
      'stroke-width': SYMBOL_STROKE_WIDTH,
    }),
    exitTo: symbol => ({ d: collapsedOutline(symbol) }),
  })
}

/** The join leaves the symbols of the previous scene where they were in the stack. */
function sortSymbols(group: SVGGElement, order: SymbolOrder): void {
  d3.select(group)
    .selectAll<SVGGElement, SymbolDatum>(SYMBOL_SELECTOR)
    .sort(order)
}

function isInView({ width, height }: MapContext, { x, y }: SymbolDatum): boolean {
  return x >= 0 && x <= width && y >= 0 && y <= height
}

/** How much to shrink a fitted map toward its bottom edge for its spikes, whose height is their value, to stand in the plot. */
export function spikeFitRatio(ctx: MapContext): number {
  const layers = layersOf(ctx.config, 'symbols')
  const spikeLayers = layers.filter(layer => layerShape(layer) === 'spike' && !layerIssue(ctx, layer))
  const spikes = spikeLayers.flatMap(layer => symbolData(ctx, layer).symbols)
  const shown = spikes.filter(spike => isInView(ctx, spike))
  const ratios = shown.map(({ y, r }) => {
    const top = symbolTop('spike', r) + SYMBOL_STROKE_WIDTH
    return top > y ? (ctx.height - top) / (ctx.height - y) : 1
  })
  const ratio = d3.min(ratios) ?? 1
  return Math.max(ratio, MIN_SPIKE_FIT_RATIO)
}

function labelCandidate({ id, label, x, y, r, shape }: SymbolDatum, callout: boolean): LabelCandidate {
  const candidate: LabelCandidate = { id, text: label, anchor: [x, y], priority: r, positions: LABEL_POSITIONS, callout }
  // A circle reaches as far in every direction, and so may an arrow, which turns.
  if (shape === 'circle' || shape === 'arrow') {
    return { ...candidate, offset: symbolTop(shape, r) + LABEL_GAP }
  }
  return { ...candidate, offset: LABEL_GAP, extent: symbolExtent(shape, r) }
}

function drawSymbolLabels(ctx: MapContext, { props }: LayerConfig, symbols: SymbolDatum[]): void {
  if (props.labels !== 'name') {
    return
  }
  const hasCallouts = String(props.callouts) === 'true'
  const shown = symbols.filter(symbol => isInView(ctx, symbol))
  const candidates = shown.map(symbol => labelCandidate(symbol, hasCallouts))
  drawLabels(ctx, 'bc-map__symbol-labels', candidates)
}

function tooltipFormat(layer: LayerConfig, colorScale: ColorScale | undefined): (datum: unknown) => string {
  const sizeName = textProp(layer, 'size')
  const colorName = textProp(layer, 'color')
  const numberFormat = textProp(layer, 'numberFormat') ?? ','
  return (datum) => {
    const { label, value, colorValue } = datum as SymbolDatum
    const size = formatValueLabel(value ?? 0, numberFormat)
    if (!sizeName && !colorScale) {
      return `${label}: ${size}`
    }
    const lines = [label, sizeName ? `${sizeName}: ${size}` : size]
    if (colorScale) {
      const color = formatCell(colorValue, colorScale.color(colorValue))
      lines.push(`${colorName}: ${color}`)
    }
    return lines.join('\n')
  }
}

function drawLayer(ctx: MapContext, group: SVGGElement, layer: LayerConfig, index: number): void {
  const { symbols, skipped, unmatched, colorScale } = symbolData(ctx, layer)
  const opacity = parseInRange(layer.props.opacity, [0, 1]) ?? DEFAULT_OPACITY
  joinSymbols(ctx, group, symbols, opacity, legendKeyPrefix(index))
  const shape = layerShape(layer)
  const order = depthOrder(shape)
  afterJoin(ctx, () => sortSymbols(group, order))
  drawSymbolLabels(ctx, layer, symbols)
  if (isPlacedByName(layer)) {
    noticeRows(ctx, unmatched, 'not found', 'place')
  }
  else {
    noticeRows(ctx, unmatched, 'not matched')
  }
  noticeRows(ctx, skipped, 'could not be placed')
  for (const key of ['color', 'angle']) {
    const issue = layer.props[key] && columnIssue(ctx, layer, key)
    if (issue) {
      ctx.notice(issue)
    }
  }
  if (ctx.options.tooltips) {
    const format = tooltipFormat(layer, colorScale)
    afterJoin(ctx, () => addTooltips(ctx, group, symbols, format))
  }
}

/** Reuses the groups carried over from the previous scene, above what the other layers have drawn so far. */
function layerGroups({ overlay }: MapContext, layerCount: number): SVGGElement[] {
  const groups = [...overlay.querySelectorAll<SVGGElement>(SYMBOL_GROUP_SELECTOR)]
  while (groups.length < layerCount) {
    const group = d3.create<SVGGElement>('svg:g').attr('class', 'bc-map__symbols')
    groups.push(group.node()!)
  }
  overlay.append(...groups)
  return groups
}

function drawSymbols(ctx: MapContext, layers: LayerConfig[]): void {
  // A failed load is not asked for again: the map would be drawn forever.
  if (layers.some(isPlacedByName) && !peekGazetteer()) {
    needAsset(ctx.container, loadGazetteer())
  }
  const groups = layerGroups(ctx, layers.length)
  groups.forEach((group, index) => {
    const layer = layers[index]
    const issue = layer && layerIssue(ctx, layer)
    if (issue) {
      ctx.notice(issue)
    }
    if (!layer || issue) {
      joinSymbols(ctx, group, [], DEFAULT_OPACITY, '')
      return
    }
    drawLayer(ctx, group, layer, index)
  })
}

// Also called without a layer, so that the symbols of the previous scene leave.
registerMapLayer('symbols', drawSymbols, SYMBOLS_ORDER, true)
registerMapLegend('symbols', drawSymbolsLegend)
