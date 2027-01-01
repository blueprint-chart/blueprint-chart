import * as d3 from 'd3'
import { needAsset } from '../../../render/assets'
import { featureJoin, getSceneTransition } from '../../../transitions'
import { formatValueLabel } from '../../format-helpers'
import { parseNumericCell } from '../../number-parse'
import { DEFAULT_COLORS } from '../../palettes'
import { numberRepeatedLabels } from '../../parse-data'
import type { ChartData, LayerConfig } from '../../types'
import { clusterPoints } from './cluster'
import { buildColorScale, colorScaleSpec, type ColorScale } from './color-scale'
import { columnValues, hasUnreadNumbers } from './columns'
import { CLUSTER_RANGE, isPlacedByName, layersOf, parseInRange, parseLonLat, type MapConfig } from './config'
import { registerMapLayer, registerMapLegend, type LegendContext, type MapContext } from './context'
import { emphasisMembers } from './emphasis'
import { loadGazetteer, peekGazetteer } from './gazetteer'
import { labelInk } from './ink'
import { drawLabels, HALO_WIDTH, labelSize, POSITIONS_AROUND, reserveBoxes, type LabelBox, type LabelCandidate, type LabelledMark } from './labels'
import { drawColorLegend, drawSizeLegend, NO_DATA_FILL } from './legend'
import type { NamedPlace } from './named-places'
import { clippedRegion, keepRegionLabelsOff, regionCentre } from './region-labels'
import { addTooltips, afterJoin, describeRows, formatCell, legendKeyOf, matchRows, noticeRows, textProp, type RegionSource } from './regions'
import { buildSizeScale, sizeLegendValues, type SizeScale } from './size-scale'
import { outlineReach, symbolCrossing, symbolGap, symbolSlide } from './symbol-gap'
import { fitMarks, type MarkReach, type ViewFit } from './symbol-room'
import { resolveShape, symbolExtent, symbolPath, type SymbolShapeName } from './symbol-shapes'
import { labelFill } from './tile-labels'
import { groundPoint } from './tilt'
import { followPlaces } from './view-tween'

type Cell = number | string | undefined
type LonLat = [number, number]

export const SYMBOL_GROUP_SELECTOR = 'g.bc-map__symbols'
export const SYMBOL_SELECTOR = 'g.bc-map__symbol'
const SHAPE_SELECTOR = 'path.bc-map__symbol__shape'
/** Before the regions, whose labels then make room. */
const SYMBOL_ROOM_ORDER = 7
const SYMBOLS_ORDER = 40
const DEFAULT_MAX_RADIUS = 30
/** Of the shortest side of the canvas. */
const MAX_SYMBOL_SHARE = 1 / 4
const DEFAULT_OPACITY = 0.75
const SYMBOL_STROKE = 'var(--bc-map-symbol-stroke, #333)'
const SYMBOL_STROKE_WIDTH = 1
const SINGLE_COLOR_KEY = 'single'
const REPEAT_NUMBER = / \(\d+\)$/
/** An empty path has nothing to interpolate from. */
const COLLAPSED_RADIUS = 0.01
const LABEL_GAP = 3
/** Of a label beside its symbol. */
const OUTSIDE_HALO_WIDTH = 3
const MAX_LISTED_MEMBERS = 5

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
  /** Labels of the rows the symbol stands for, largest first. */
  members: string[]
  /** Ids of the same rows. */
  memberIds: string[]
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

/** One symbol on the screen: a row, or the largest one of a cluster. */
interface ProjectedRow extends SizedRow {
  x: number
  y: number
  members: string[]
  memberIds: string[]
}

/** The project function is missing before the map is projected. */
type ScaleSource = RegionSource & Partial<Pick<MapContext, 'project'>>

/** What the marks and their legend share. */
interface ScaledLayer extends Placement {
  placed: SizedRow[]
  /** None before the map is projected. */
  projected: ProjectedRow[]
  sizeScale: SizeScale
  colorColumn?: Cell[]
  colorScale?: ColorScale
}

export interface SymbolLayerData {
  /** From back to front. */
  symbols: SymbolDatum[]
  /** Rows with a place on the map, those out of sight or in a cluster included. */
  rowCount: number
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
export function layerIssue(source: RegionSource, layer: LayerConfig): string | undefined {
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

/** In px on the screen. Zero leaves every symbol on its own. */
export function clusterTolerance({ props }: LayerConfig): number {
  return parseInRange(props.cluster, CLUSTER_RANGE) ?? 0
}

function projectRows(project: MapContext['project'], rows: SizedRow[]): ProjectedRow[] {
  return rows.flatMap((row) => {
    const point = project(row.lonLat)
    return point ? [{ ...row, x: point[0], y: point[1], members: [row.label], memberIds: [row.id] }] : []
  })
}

function clusterRows(rows: ProjectedRow[], tolerance: number): ProjectedRow[] {
  const rowByKey = new Map(rows.map(row => [row.key, row]))
  const points = rows.map(({ key, x, y, value }) => ({ id: key, x, y, value: value ?? 0 }))
  const clusters = clusterPoints(points, tolerance)
  return clusters.map(({ id, x, y, value, members }) => {
    const largest = rowByKey.get(id)!
    const merged = members.map(key => rowByKey.get(key)!)
    const labels = merged.map(({ label }) => label)
    const memberIds = merged.map(row => row.id)
    return { ...largest, x, y, value, members: labels, memberIds }
  })
}

/** Any cluster may turn out to be the largest, so the legend gets the most room it can need. */
function widestSizeScale(rows: SizedRow[], maxRadius: number): SizeScale {
  const max = d3.sum(rows, ({ value }) => value)
  return { radius: () => maxRadius, max }
}

function layerMaxRadius({ props }: LayerConfig): number {
  return parseInRange(props.maxSize, [0, Infinity]) ?? DEFAULT_MAX_RADIUS
}

/** Keeps the largest symbol, which the size legend repeats above the map, from taking the place of the map. */
export function limitSymbolSizes(config: MapConfig, width: number, height: number): MapConfig {
  const maxExtent = Math.min(width, height) * MAX_SYMBOL_SHARE
  const layers = config.layers.map((layer) => {
    if (layer.kind !== 'symbols') {
      return layer
    }
    const shape = layerShape(layer)
    const { top, bottom } = symbolExtent(shape, 1)
    const largestRadius = maxExtent / (top + bottom)
    const maxSize = Math.min(layerMaxRadius(layer), largestRadius)
    return { ...layer, props: { ...layer.props, maxSize } }
  })
  return { ...config, layers }
}

function sizeRows({ project }: ScaleSource, layer: LayerConfig, rows: SizedRow[]): Pick<ScaledLayer, 'placed' | 'projected' | 'sizeScale'> {
  const maxRadius = layerMaxRadius(layer)
  // A row that is not on the map, such as a "World" total, must not stretch the scales.
  const rowScale = buildSizeScale(rows.map(({ value }) => value), maxRadius)
  const placed = rows.filter(({ value }) => rowScale.radius(value) > 0)
  const tolerance = clusterTolerance(layer)
  if (!project) {
    const sizeScale = tolerance > 0 ? widestSizeScale(placed, maxRadius) : rowScale
    return { placed, projected: [], sizeScale }
  }
  const projected = projectRows(project, placed)
  if (tolerance === 0 || projected.length === 0) {
    return { placed, projected, sizeScale: rowScale }
  }
  const clusters = clusterRows(projected, tolerance)
  const sizeScale = buildSizeScale(clusters.map(({ value }) => value), maxRadius)
  return { placed, projected: clusters, sizeScale }
}

function scaleLayer(source: ScaleSource, layer: LayerConfig): ScaledLayer {
  const { data, options } = source
  const { props } = layer
  const placement = placeRows(source, layer)
  const sizes = columnValues(data, props.size)
  const rows = placement.placed.map((placedRow): SizedRow => ({ ...placedRow, value: numberIn(sizes, placedRow.row) }))
  const sized = sizeRows(source, layer, rows)
  const colorName = textProp(layer, 'color')
  const colorColumn = colorName ? columnValues(data, colorName) : undefined
  if (!colorColumn || hasUnreadNumbers(colorColumn, layer)) {
    return { ...placement, ...sized }
  }
  const colorValues = sized.placed.map(({ row }) => colorColumn[row])
  const spec = colorScaleSpec(props, options.colors ?? DEFAULT_COLORS, colorValues)
  const colorScale = buildColorScale(colorValues, spec)
  return { ...placement, ...sized, colorColumn, colorScale }
}

/** Out of the projection itself, unlike a point that is only out of sight in this view. */
export function isOutsideProjection({ projection }: MapContext, lonLat: LonLat): boolean {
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

/** A cluster stands between its rows rather than on the largest one. */
function placeOf({ projection, config, width, height, readerTransform }: MapContext, { x, y, lonLat, members }: Omit<ProjectedRow, 'row'>): LonLat {
  if (members.length === 1) {
    return lonLat
  }
  const authored = readerTransform.invert([x, y])
  const ground = groundPoint(authored, config.view.tilt, [width, height])
  return projection.invert?.(ground) ?? lonLat
}

export function symbolData(ctx: MapContext, layer: LayerConfig): SymbolLayerData {
  const { placed, projected, skipped, unmatched, sizeScale, colorColumn, colorScale } = scaleLayer(ctx, layer)
  const [singleColor] = ctx.options.colors ?? DEFAULT_COLORS
  const angleName = textProp(layer, 'angle')
  const angles = angleName ? columnValues(ctx.data, angleName) : undefined
  const shape = layerShape(layer)
  const outsideRows = placed.filter(({ lonLat }) => isOutsideProjection(ctx, lonLat))
  const outside = outsideRows.map(({ row }) => ctx.data.labels[row])
  const symbols = projected.map(({ row, ...mark }): SymbolDatum => {
    const colorValue = colorColumn?.[row]
    const scaledColor = colorScale?.color(colorValue) ?? NO_DATA_FILL
    return {
      ...mark,
      lonLat: placeOf(ctx, mark),
      r: sizeScale.radius(mark.value),
      color: colorScale ? scaledColor : singleColor,
      colorValue,
      legendKey: colorScale ? legendKeyOf(colorScale, colorValue) : SINGLE_COLOR_KEY,
      shape,
      angle: numberIn(angles, row) ?? 0,
    }
  })
  return {
    symbols: d3.sort(symbols, depthOrder(shape)),
    rowCount: placed.length - outsideRows.length,
    skipped: [...skipped, ...outside],
    unmatched,
    colorScale,
    sizeMax: sizeScale.max,
  }
}

/** A cluster gets smaller as the map zooms in. A value none reaches would be drawn larger than the room left for the legend. */
function layerLegendValues(layer: LayerConfig, max: number): number[] {
  const custom = textProp(layer, 'sizeLegendValues')
  const values = sizeLegendValues(max, custom)
  if (clusterTolerance(layer) === 0) {
    return values
  }
  const reached = values.filter(value => value <= max)
  return reached.length > 0 ? reached : sizeLegendValues(max)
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
    const values = layerLegendValues(layer, sizeScale.max)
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

export function symbolOutline({ shape, r, angle }: SymbolDatum): string {
  return symbolPath(shape, r, angle)
}

function collapsedOutline({ shape, angle }: SymbolDatum): string {
  return symbolPath(shape, COLLAPSED_RADIUS, angle)
}

function joinSymbols(ctx: MapContext, group: SVGGElement, symbols: SymbolDatum[], opacity: number, keyPrefix: string): void {
  const scene = getSceneTransition(ctx.container)
  const carried = new Set(group.querySelectorAll(SYMBOL_SELECTOR))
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
      ...(ctx.flight ? {} : { transform: `translate(${x},${y})` }),
    }),
    // Its shape shrinks instead: the emphasis owns the opacity.
    exitTo: () => ({}),
  })
  followPlaces<SymbolDatum>(ctx, group, SYMBOL_SELECTOR)
  featureJoin<SymbolDatum>(scene, {
    role: 'mark-per-category',
    parent: group,
    selector: SHAPE_SELECTOR,
    data: symbols,
    key: symbol => symbol.key,
    // Each shape enters with its symbol, in the join above.
    insert: enter => enter.append('path'),
    attrs: symbol => ({
      'd': symbolOutline(symbol),
      'fill': symbol.color,
      'fill-opacity': opacity,
      'stroke': SYMBOL_STROKE,
      'stroke-width': SYMBOL_STROKE_WIDTH,
    }),
    exitTo: symbol => ({ d: collapsedOutline(symbol) }),
  })
  afterJoin(ctx, () => hideStrays(ctx, group, symbols, carried))
}

/** Only a symbol that both drawings have finds its way from one to the other: the others would stand on the wrong regions. */
function hideStrays({ isTurning }: MapContext, group: SVGGElement, symbols: SymbolDatum[], carried: Set<Element>): void {
  const drawn = new Set(symbols)
  const marks = d3.select(group).selectAll<SVGGElement, SymbolDatum>(SYMBOL_SELECTOR)
  marks.attr('visibility', (symbol, index, elements) => {
    const isShared = carried.has(elements[index]) && drawn.has(symbol)
    return isTurning && !isShared ? 'hidden' : null
  })
}

/** The join leaves the symbols of the previous scene where they were in the stack. */
function sortSymbols(group: SVGGElement, order: SymbolOrder): void {
  d3.select(group)
    .selectAll<SVGGElement, SymbolDatum>(SYMBOL_SELECTOR)
    .sort(order)
}

/** Out of the join, which would interpolate the ids between two scenes. */
function markMembers(group: SVGGElement): void {
  d3.select(group)
    .selectAll<SVGGElement, SymbolDatum>(SYMBOL_SELECTOR)
    .attr('data-emphasis-members', ({ memberIds }) => emphasisMembers(memberIds))
}

export function isInView({ width, height }: MapContext, { x, y }: Pick<SymbolDatum, 'x' | 'y'>): boolean {
  return x >= 0 && x <= width && y >= 0 && y <= height
}

function symbolReach({ x, y, r, shape, angle }: SymbolDatum): MarkReach {
  const { top, bottom, halfWidth } = symbolExtent(shape, r, angle)
  const side = halfWidth + SYMBOL_STROKE_WIDTH
  return {
    x: { place: x, before: side, after: side },
    y: { place: y, before: top + SYMBOL_STROKE_WIDTH, after: bottom + SYMBOL_STROKE_WIDTH },
  }
}

/** Those of every layer that can be drawn. */
export function allSymbols(ctx: MapContext): SymbolDatum[] {
  const layers = layersOf(ctx.config, 'symbols')
  const drawable = layers.filter(layer => !layerIssue(ctx, layer))
  return drawable.flatMap(layer => symbolData(ctx, layer).symbols)
}

/** How to shrink a fitted map for the symbols in sight to be whole. Undefined when none is cut. */
export function fitSymbols(ctx: MapContext, minRatio: number): ViewFit | undefined {
  const symbols = allSymbols(ctx)
  const shown = symbols.filter(symbol => isInView(ctx, symbol))
  const reaches = shown.map(symbolReach)
  return fitMarks(reaches, [ctx.width, ctx.height], minRatio)
}

interface SymbolMark extends LabelledMark {
  symbol: SymbolDatum
}

function markOf(symbol: SymbolDatum): SymbolMark {
  const { x, y } = symbol
  return {
    symbol,
    x,
    y,
    reach: outlineReach(symbol),
    gapTo: symbolGap(symbol),
    slideOff: symbolSlide(symbol),
    isCrossedBy: symbolCrossing(symbol),
  }
}

function labelCandidate(mark: SymbolMark, marks: SymbolMark[], callout: boolean): LabelCandidate {
  const { id, label, x, y, r } = mark.symbol
  return {
    id,
    text: label,
    anchor: [x, y],
    priority: r,
    positions: POSITIONS_AROUND,
    offset: LABEL_GAP,
    mark,
    marks,
    callout,
    haloWidth: OUTSIDE_HALO_WIDTH,
  }
}

function symbolBox({ x, y, r, shape, angle }: SymbolDatum): LabelBox {
  const { top, bottom, halfWidth } = symbolExtent(shape, r, angle)
  return { x: x - halfWidth, y: y - top, width: 2 * halfWidth, height: top + bottom }
}

function isCluster({ members }: SymbolDatum): boolean {
  return members.length > 1
}

/** Spikes and arrows are too thin to be written on. */
function holdsText({ shape, r }: SymbolDatum, text: string): boolean {
  if (shape === 'spike' || shape === 'arrow') {
    return false
  }
  const { top, bottom, halfWidth } = symbolExtent(shape, r)
  const { width, height } = labelSize(text)
  return width / 2 <= halfWidth && height / 2 <= Math.min(top, bottom)
}

/** How many rows a cluster stands for, inside its symbol when there is room. */
function countCandidate(mark: SymbolMark, marks: SymbolMark[], callout: boolean): LabelCandidate {
  const { symbol } = mark
  const { memberIds } = symbol
  const text = String(memberIds.length)
  const beside = { ...labelCandidate(mark, marks, callout), text, memberIds }
  if (!holdsText(symbol, text)) {
    return beside
  }
  const { color } = symbol
  const inside = { color: labelFill(color), halo: color, haloWidth: HALO_WIDTH }
  return { ...beside, positions: ['C', ...POSITIONS_AROUND], inside }
}

/** Undefined for a symbol whose region is not in the basemap. */
function namedPlace({ basemap }: MapContext, layer: LayerConfig, { id, label, lonLat }: SymbolDatum): NamedPlace | undefined {
  if (!isPlacedByCoordinates(layer)) {
    return basemap?.features.find(({ properties }) => properties.id === id)
  }
  return { type: 'Feature', geometry: { type: 'Point', coordinates: lonLat }, properties: { name: label } }
}

function nameCandidate(ctx: MapContext, layer: LayerConfig, mark: SymbolMark, marks: SymbolMark[], callout: boolean): LabelCandidate {
  const place = namedPlace(ctx, layer, mark.symbol)
  return { ...labelCandidate(mark, marks, callout), place }
}

function drawSymbolLabels(ctx: MapContext, layer: LayerConfig, symbols: SymbolDatum[]): void {
  const { props } = layer
  const hasCallouts = String(props.callouts) === 'true'
  const marks = symbols.map(markOf)
  const shown = marks.filter(({ symbol }) => isInView(ctx, symbol))
  const clusters = shown.filter(({ symbol }) => isCluster(symbol))
  const singles = shown.filter(({ symbol }) => !isCluster(symbol))
  const inkAt = labelInk(ctx)
  if (clusters.length > 0) {
    const counts = clusters.map(mark => countCandidate(mark, marks, hasCallouts))
    drawLabels(ctx, 'bc-map__cluster-labels', counts, inkAt)
  }
  if (props.labels === 'name') {
    const names = singles.map(mark => nameCandidate(ctx, layer, mark, marks, hasCallouts))
    drawLabels(ctx, 'bc-map__symbol-labels', names, inkAt)
  }
}

function clusterTooltip({ members, value }: SymbolDatum, sizeName: string | undefined, numberFormat: string): string {
  const largest = members.slice(0, MAX_LISTED_MEMBERS)
  const size = formatValueLabel(value ?? 0, numberFormat)
  const lines = [`${members.length} places`, ...largest, `${sizeName ?? 'Total'}: ${size}`]
  return lines.join('\n')
}

/** What to say about each symbol of a layer, on several lines. */
export function symbolText(layer: LayerConfig, colorScale: ColorScale | undefined): (symbol: SymbolDatum) => string {
  const sizeName = textProp(layer, 'size')
  const colorName = textProp(layer, 'color')
  const numberFormat = textProp(layer, 'numberFormat') ?? ','
  return (symbol) => {
    if (isCluster(symbol)) {
      return clusterTooltip(symbol, sizeName, numberFormat)
    }
    const { label, value, colorValue } = symbol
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

function describeLeftOut(layer: LayerConfig, { unmatched, skipped }: Pick<Placement, 'unmatched' | 'skipped'>): string[] {
  const unknown = isPlacedByName(layer)
    ? describeRows(unmatched, 'not found', 'place')
    : describeRows(unmatched, 'not matched')
  return [...unknown, ...describeRows(skipped, 'could not be placed')]
}

/** Without the rows that the projection cannot show, which are only known once the map is drawn. */
export function symbolRowNotices(source: RegionSource, layer: LayerConfig): string[] {
  return layerIssue(source, layer) ? [] : describeLeftOut(layer, placeRows(source, layer))
}

function drawLayer(ctx: MapContext, group: SVGGElement, layer: LayerConfig, index: number): SymbolDatum[] {
  const { symbols, skipped, unmatched, colorScale } = symbolData(ctx, layer)
  const opacity = parseInRange(layer.props.opacity, [0, 1]) ?? DEFAULT_OPACITY
  joinSymbols(ctx, group, symbols, opacity, legendKeyPrefix(index))
  const shape = layerShape(layer)
  const order = depthOrder(shape)
  afterJoin(ctx, () => {
    sortSymbols(group, order)
    markMembers(group)
  })
  drawSymbolLabels(ctx, layer, symbols)
  noticeRows(ctx, describeLeftOut(layer, { unmatched, skipped }))
  const colorCells = columnValues(ctx.data, layer.props.color) ?? []
  if (layer.props.color && hasUnreadNumbers(colorCells, layer)) {
    ctx.notice(`Column "${layer.props.color}" has no numbers`)
  }
  for (const key of ['color', 'angle']) {
    const issue = layer.props[key] && columnIssue(ctx, layer, key)
    if (issue) {
      ctx.notice(issue)
    }
  }
  if (ctx.options.tooltips) {
    const textOf = symbolText(layer, colorScale)
    afterJoin(ctx, () => addTooltips(ctx, group, symbols, datum => textOf(datum as SymbolDatum)))
  }
  return symbols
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
  const drawn: SymbolDatum[] = []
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
    const symbols = drawLayer(ctx, group, layer, index)
    drawn.push(...symbols)
  })
  // Once every layer is drawn: the labels of one may stand over the symbols of another.
  reserveBoxes(ctx, drawn.map(symbolBox))
}

function reserveSymbolRoom(ctx: MapContext): void {
  const symbols = allSymbols(ctx)
  keepRegionLabelsOff(ctx, symbols.map(symbolBox))
}

registerMapLayer('symbol-room', reserveSymbolRoom, SYMBOL_ROOM_ORDER, true)
// Also called without a layer, so that the symbols of the previous scene leave.
registerMapLayer('symbols', drawSymbols, SYMBOLS_ORDER, true)
registerMapLegend('symbols', drawSymbolsLegend)
