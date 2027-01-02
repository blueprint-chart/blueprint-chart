import * as d3 from 'd3'
import { D3Blueprint } from 'd3-blueprint'
import { featureJoin, getSceneTransition } from '../../../transitions'
import type { AttrMap } from '../../../transitions/types'
import { formatValueLabel } from '../../format-helpers'
import { DEFAULT_COLORS } from '../../palettes'
import { createTooltipPlugin } from '../../plugins/tooltip'
import type { LayerConfig, MapFrame } from '../../types'
import type { Basemap, RegionFeature } from './basemaps'
import { buildColorScale, colorScaleSpec, isOtherLabel, isTextOnly, OTHER_LABEL, type ColorScale } from './color-scale'
import { columnValues, hasUnreadNumbers } from './columns'
import { hasSharedScale, layersOf, REGION_LABELS } from './config'
import { registerMapLayer, registerMapLegend, type LegendContext, type MapContext } from './context'
import { highlightedRegionIds } from './emphasis'
import { fillOverMap } from './ink'
import { TEXT_FILL } from './labels'
import { defaultNoDataFill, drawColorLegend, NO_DATA_KEY, NO_DATA_LABEL, type ColorLegendOptions } from './legend'
import { MATCH_KEYS, matchRegions, type MatchResult } from './match'
import { columnIssue, noticeText } from './references'
import { clippedRegion, drawRegionLabels, type RegionLabel } from './region-labels'
import { isSmallerThanDot, regionDot, regionOutline } from './small-regions'
import { drawTileLabels, tileCode } from './tile-labels'
import { RELIEF_SELECTOR } from './tiles/relief'
import { TILES_SELECTOR, visiblePlaces } from './tiles/tile-layer'
import { followOutlines } from './view-tween'

export const REGION_SELECTOR = 'path.bc-map__region'
export const LAND_FILL = 'var(--bc-map-land, #e9e9e6)'
export const BORDER_STROKE = 'var(--bc-map-border, #fff)'
export const BORDER_WIDTH = 0.5
const HIGHLIGHT_STROKE = TEXT_FILL
const HIGHLIGHT_WIDTH = 1.5
const REGIONS_ORDER = 10
const MAX_LISTED_ROWS = 3
const CONTINUOUS_KEY = 'continuous'

type LabelContent = typeof REGION_LABELS[number]

export interface RegionDatum {
  id: string
  name: string
  value: number | string | undefined
  /** Undefined when the region has no data. */
  color: string | undefined
  /** Bin index, category label, `continuous` or `no-data`. */
  legendKey: string
}

type RegionValues = RegionDatum['value'][]

/** Apart, since text and numbers never color on one scale. */
interface SharedValues {
  texts: RegionValues
  numbers: RegionValues
}

/** What coloring needs: the map does not have to be projected yet. */
export type RegionSource = Pick<MapContext, 'basemap' | 'data' | 'options' | 'config'>

interface RegionLayerData {
  regions: RegionDatum[]
  match: MatchResult
  scale: ColorScale
}

export interface RegionShape {
  id: string
  feature: RegionFeature
  /** Undefined when the region has no data. */
  color?: string
}

type RegionMark = RegionDatum & RegionShape

/** Host of the tooltip plugin: the marks are drawn by featureJoin. */
class MarkTooltips extends D3Blueprint<unknown[]> {}

/** Marks outlive a render, so the listeners of the previous one must go. */
const tooltipsByContainer = new WeakMap<HTMLElement, MarkTooltips[]>()

/** Every part of a map reads the scale, at each step of a drag: the scenes are matched once. */
const sharedValuesByBasemap = new WeakMap<Basemap, WeakMap<MapFrame[], SharedValues>>()

export function legendKeyOf(scale: ColorScale, value: RegionDatum['value']): string {
  if (scale.color(value) === undefined) {
    return NO_DATA_KEY
  }
  if (scale.kind === 'categorical') {
    const label = String(value)
    return scale.grouped.includes(label) ? OTHER_LABEL : label
  }
  if (scale.bins.length === 0) {
    return CONTINUOUS_KEY
  }
  const thresholds = scale.bins.slice(1).map(bin => bin.from)
  const index = d3.bisectRight(thresholds, Number(value))
  return String(index)
}

function toDatum({ properties }: RegionFeature, value: RegionDatum['value'], scale: ColorScale): RegionDatum {
  return {
    id: properties.id,
    name: properties.name,
    value,
    color: scale.color(value),
    legendKey: legendKeyOf(scale, value),
  }
}

/** Data rows matched to regions, with the key of the regions layer if there is one. */
export function matchRows({ data, basemap }: Pick<RegionSource, 'data' | 'basemap'>, layer?: LayerConfig): MatchResult {
  const features = basemap?.features ?? []
  const matchKey = MATCH_KEYS.find(key => key === layer?.props.key) ?? 'auto'
  return matchRegions(data.labels, features, matchKey)
}

/** One value for each region. A row that is not on the map, such as a "World" total, must not stretch the scale. */
function regionValues({ data, basemap }: Pick<RegionSource, 'data' | 'basemap'>, layer: LayerConfig, match: MatchResult): RegionValues {
  const features = basemap?.features ?? []
  const cells = columnValues(data, layer.props.value) ?? []
  const column = hasUnreadNumbers(cells, layer) ? [] : cells
  return features.map(({ properties }) => {
    const row = match.rowByRegion.get(properties.id)
    return row === undefined ? undefined : column[row]
  })
}

/** One that a region keeps in several scenes counts once, or it would weigh on the quantiles. */
function distinctValues(valueLists: RegionValues[]): RegionValues {
  return valueLists.flatMap((values, index) => {
    const earlier = valueLists.slice(0, index)
    return values.filter((value, region) => !earlier.some(list => list[region] === value))
  })
}

/** The values of all the scenes that share the scale. */
function sharedValues(basemap: Basemap, frames: MapFrame[]): SharedValues {
  const byFrames = sharedValuesByBasemap.get(basemap) ?? new WeakMap<MapFrame[], SharedValues>()
  sharedValuesByBasemap.set(basemap, byFrames)
  const known = byFrames.get(frames)
  if (known) {
    return known
  }
  const sharing = frames.filter(({ layers }) => hasSharedScale(layers))
  const valueLists = sharing.map(({ data, layers }) => {
    const [regions] = layersOf({ layers }, 'regions')
    const match = matchRows({ data, basemap }, regions)
    return regionValues({ data, basemap }, regions, match)
  })
  const texts = valueLists.filter(isTextOnly)
  const numbers = valueLists.filter(values => !isTextOnly(values))
  const shared = { texts: distinctValues(texts), numbers: distinctValues(numbers) }
  byFrames.set(frames, shared)
  return shared
}

/** The values that set the scale. */
function scaleValues({ basemap, options }: RegionSource, layer: LayerConfig, ownValues: RegionValues): RegionValues {
  if (!basemap || !options.mapFrames || !hasSharedScale([layer])) {
    return ownValues
  }
  // Other scenes may have data for a region that this one leaves out.
  const wholeBasemap = basemap.whole ?? basemap
  const { texts, numbers } = sharedValues(wholeBasemap, options.mapFrames)
  const shared = isTextOnly(ownValues) ? texts : numbers
  return shared.length > 0 ? shared : ownValues
}

export function regionData(source: RegionSource, layer: LayerConfig): RegionLayerData {
  const { options, basemap, config } = source
  const features = basemap?.features ?? []
  const match = matchRows(source, layer)
  const values = regionValues(source, layer, match)
  const valuesOfScale = scaleValues(source, layer, values)
  const spec = colorScaleSpec(layer.props, options.colors ?? DEFAULT_COLORS, valuesOfScale, config.isDark)
  const scale = buildColorScale(valuesOfScale, spec)
  const regions = features.map((feature, index) => toDatum(feature, values[index], scale))
  return { regions, match, scale }
}

export function textProp(layer: LayerConfig, key: string): string | undefined {
  return String(layer.props[key] ?? '') || undefined
}

/** Whether the basemap is `none`, which leaves nothing to color. */
function hasNoRegions({ basemap }: RegionSource): boolean {
  return basemap?.features.length === 0
}

export function hasColumn(source: RegionSource, layer: LayerConfig): boolean {
  return columnValues(source.data, layer.props.value) !== undefined
}

function columnName({ data }: Pick<RegionSource, 'data'>, layer: LayerConfig): string | undefined {
  return textProp(layer, 'value') ?? data.series?.[0]?.name
}

/** An empty title removes the default one. */
function legendTitle(source: RegionSource, layer: LayerConfig): string | undefined {
  const { legendTitle: title } = layer.props
  return title === undefined ? columnName(source, layer) : String(title)
}

function legendOptions(source: RegionSource, layer: LayerConfig, regions: RegionDatum[]): ColorLegendOptions {
  return {
    title: legendTitle(source, layer),
    numberFormat: textProp(layer, 'numberFormat'),
    noData: regions.some(region => region.color === undefined),
    noDataColor: textProp(layer, 'noDataColor'),
    hatchesNoData: !textProp(layer, 'noDataColor'),
  }
}

function drawRegionsLegend(ctx: LegendContext, [layer]: LayerConfig[]): void {
  if (hasNoRegions(ctx) || !hasColumn(ctx, layer)) {
    return
  }
  const { regions, scale } = regionData(ctx, layer)
  const options = legendOptions(ctx, layer, regions)
  drawColorLegend(ctx, scale, options)
}

function joinRegions<D extends RegionShape>(ctx: MapContext, data: D[], styleOf: (region: D) => AttrMap, above = '.bc-map__patterns'): void {
  featureJoin<D>(getSceneTransition(ctx.container), {
    role: 'mark-per-category',
    parent: ctx.plane,
    selector: REGION_SELECTOR,
    data,
    key: region => region.id,
    // During a scene change, regions enter after what goes above them is drawn.
    insert: enter => enter.insert('path', above).attr('class', 'bc-map__region'),
    attrs: region => ({
      'data-region-id': region.id,
      'data-emphasis-id': region.id,
      ...(ctx.flight ? {} : { d: outlineOf(ctx, region) }),
      ...styleOf(region),
    }),
  })
  followOutlines<D>(ctx, ctx.plane, REGION_SELECTOR, outlineOf)
  afterJoin(ctx, () => raiseRegions(ctx, data))
}

function hasDot(ctx: MapContext, { feature, color }: RegionShape): boolean {
  return color !== undefined && regionDot(ctx, feature) !== undefined
}

function isSmallShape(ctx: MapContext, { feature, color }: RegionShape): boolean {
  return color !== undefined && isSmallerThanDot(ctx, feature)
}

/** The borders of the regions drawn after a highlighted one would cover its outline. Any region would cover the dots inside it, and the dots would cover the smallest regions. */
function raiseRegions(ctx: MapContext, shapes: RegionShape[]): void {
  const ids = highlightedRegionIds(ctx)
  const regions = [...ctx.plane.querySelectorAll<SVGElement>(REGION_SELECTOR)]
  const highlighted = regions.filter(({ dataset }) => ids.has(dataset.regionId!))
  const dotIds = new Set(shapes.filter(shape => hasDot(ctx, shape)).map(({ id }) => id))
  const dots = regions.filter(({ dataset }) => dotIds.has(dataset.regionId!))
  const smallIds = new Set(shapes.filter(shape => dots.length > 0 && isSmallShape(ctx, shape)).map(({ id }) => id))
  const small = regions.filter(({ dataset }) => smallIds.has(dataset.regionId!) && !dotIds.has(dataset.regionId!))
  const others = highlighted.filter(region => !dots.includes(region) && !small.includes(region))
  regions.at(-1)?.after(...others, ...dots, ...small)
}

export function outlineOf(ctx: MapContext, { feature, color }: RegionShape): string {
  return color === undefined ? ctx.path(feature) ?? '' : regionOutline(ctx, feature)
}

/** The dot of a region with data, on the plane. */
export function drawnDot(ctx: MapContext, feature: RegionFeature): [number, number] | undefined {
  const [layer] = layersOf(ctx.config, 'regions')
  const dot = regionDot(ctx, feature)
  if (!dot || !layer || !hasColumn(ctx, layer)) {
    return undefined
  }
  const { regions } = regionData(ctx, layer)
  const region = regions.find(({ id }) => id === feature.properties.id)
  return region?.color === undefined ? undefined : dot
}

/** Leaves at least half of a small region in the color of its data, unless the borders are wider. */
function highlightWidth(ctx: MapContext, region: RegionShape, borderWidth: number): number {
  if (hasDot(ctx, region)) {
    return Math.max(HIGHLIGHT_WIDTH, borderWidth)
  }
  const { path } = ctx
  const { feature } = region
  const halfCoverWidth = path.area(feature) / path.measure(feature) || 0
  const width = Math.min(HIGHLIGHT_WIDTH, halfCoverWidth)
  return Math.max(width, borderWidth)
}

/** A pale region would look like the faded ones around it without an outline. */
function borderStyle(ctx: MapContext, stroke: string, strokeWidth: string | number): (region: RegionShape) => AttrMap {
  const highlighted = highlightedRegionIds(ctx)
  const borderWidth = Number(strokeWidth) || 0
  const border = { stroke, 'stroke-width': strokeWidth }
  return (region) => {
    if (!highlighted.has(region.id)) {
      return border
    }
    const outlineWidth = highlightWidth(ctx, region, borderWidth)
    return { 'stroke': HIGHLIGHT_STROKE, 'stroke-width': outlineWidth }
  }
}

function drawLand(ctx: MapContext): void {
  const features = ctx.basemap?.features ?? []
  const shapes = features.map(feature => ({ id: feature.properties.id, feature }))
  // The previous scene may have colored these elements.
  d3.select(ctx.plane).selectAll(REGION_SELECTOR).attr('data-legend-key', null)
  const tiles = ctx.plane.querySelector(TILES_SELECTOR)
  // The tiles draw the same land in more detail, beside which these borders look misplaced.
  // Those held during a flight do not fill the view: the land shows around them.
  const hasTiles = tiles !== null && !ctx.flight
  const aboveSelector = tiles ? TILES_SELECTOR : RELIEF_SELECTOR
  const above = hasTiles ? null : ctx.plane.querySelector(aboveSelector)
  if (above) {
    ctx.plane.append(above)
  }
  const borderOf = borderStyle(ctx, BORDER_STROKE, BORDER_WIDTH)
  const landStyle = (shape: RegionShape) => ({
    class: 'bc-map__region',
    fill: hasTiles ? 'none' : LAND_FILL,
    ...borderOf(shape),
    ...(hasTiles ? { stroke: 'none' } : {}),
  })
  joinRegions(ctx, shapes, landStyle, above ? aboveSelector : undefined)
  drawTileLabels(ctx, features.map(() => LAND_FILL))
}

/** A region without data has no value to write. */
function labelText(region: RegionDatum, content: LabelContent, numberFormat?: string): string {
  const name = content === 'value' ? '' : region.name
  const hasValue = content !== 'name' && region.color !== undefined
  const value = hasValue ? formatRegionValue(region, numberFormat) : ''
  const lines = [name, value].filter(line => line !== '')
  return lines.join('\n')
}

/** The value first: it says more than the code. */
function shortTextsOf(region: RegionDatum, { properties }: RegionFeature, numberFormat?: string): string[] {
  const value = labelText(region, 'value', numberFormat)
  const code = properties.iso2 ?? ''
  return [value, code].filter(text => text !== '')
}

export function noDataFillOf({ config }: Pick<MapContext, 'config'>, layer: LayerConfig): string {
  return textProp(layer, 'noDataColor') ?? defaultNoDataFill(config)
}

/** A color d3 cannot read, such as a CSS variable, counts as opaque. */
function isOpaque(fill: string): boolean {
  const opacity = d3.color(fill)?.opacity ?? 1
  return fill !== 'none' && opacity === 1
}

/** Whether colored regions cover the whole view. The sea counts as uncovered: small islands are missing from some basemaps. Highlights dim the other regions, which then show what is under them. */
export function coversView(ctx: MapContext): boolean {
  const { basemap, config, options, projection, path } = ctx
  const [layer] = layersOf(config, 'regions')
  const hasHighlights = (options.highlights ?? []).length > 0
  if (!basemap || !layer || !hasColumn(ctx, layer) || hasHighlights) {
    return false
  }
  const noDataFill = noDataFillOf(ctx, layer)
  const { regions } = regionData(ctx, layer)
  if (!regions.every(({ color }) => isOpaque(color ?? noDataFill))) {
    return false
  }
  if (clippedRegion(ctx)) {
    return true
  }
  const outlines = basemap.features.map(feature => ({ feature, bounds: path.bounds(feature) }))
  const isCovered = (place: [number, number]) => {
    const [x, y] = projection(place)!
    // Much faster to rule out than on the globe, with thousands of regions.
    const nearby = outlines.filter(({ bounds: [[left, top], [right, bottom]] }) => x >= left && x <= right && y >= top && y <= bottom)
    return nearby.some(({ feature }) => d3.geoContains(feature, place))
  }
  return visiblePlaces(ctx).every(isCovered)
}

function drawColoredRegions(ctx: MapContext, layer: LayerConfig, regions: RegionDatum[]): void {
  const features = ctx.basemap?.features ?? []
  const marks = regions.map((region, index): RegionMark => ({ ...region, feature: features[index] }))
  const noDataFill = noDataFillOf(ctx, layer)
  const stroke = textProp(layer, 'stroke') ?? BORDER_STROKE
  const strokeWidth = textProp(layer, 'strokeWidth') ?? BORDER_WIDTH
  const borderOf = borderStyle(ctx, stroke, strokeWidth)
  joinRegions(ctx, marks, ({ id, feature, color, legendKey }) => ({
    'class': color === undefined ? 'bc-map__region bc-map__region--no-data' : 'bc-map__region',
    'data-legend-key': legendKey,
    'fill': color ?? noDataFill,
    ...borderOf({ id, feature, color }),
  }))
  const visibleFill = fillOverMap(ctx)
  const fills = regions.map(({ color }) => visibleFill(color ?? noDataFill))
  const content = REGION_LABELS.find(name => name === layer.props.labels)
  if (!content) {
    drawTileLabels(ctx, fills)
    return
  }
  const numberFormat = textProp(layer, 'numberFormat')
  const labels = regions.map((region, index): RegionLabel => {
    const feature = features[index]
    const name = ctx.basemap?.entry.planar ? tileCode(feature) : region.name
    const text = labelText({ ...region, name }, content, numberFormat)
    const hasData = region.color !== undefined
    const shortTexts = content === 'both' ? shortTextsOf(region, feature, numberFormat) : []
    return { feature, text, hasName: content !== 'value', hasData, shortTexts, fill: fills[index] }
  })
  const written = labels.filter(({ text }) => text !== '')
  drawRegionLabels(ctx, written)
}

function describeName(name: string): string {
  if (name.trim() === '') {
    return '(empty)'
  }
  const isAmbiguous = /[",]/.test(name)
  return isAmbiguous ? JSON.stringify(name) : name
}

/** One message, or none without labels. */
export function describeRows(labels: string[], problem: string, noun = 'row'): string[] {
  if (labels.length === 0) {
    return []
  }
  const rows = labels.length === 1 ? `1 ${noun}` : `${labels.length} ${noun}s`
  const names = labels.slice(0, MAX_LISTED_ROWS).map(describeName)
  const listed = names.join(', ')
  const hiddenCount = labels.length - MAX_LISTED_ROWS
  const more = hiddenCount > 0 ? ` and ${hiddenCount} more` : ''
  return [`${rows} ${problem}: ${listed}${more}`]
}

/** Says which data rows are left out of the map, unless the author hides it. */
export function noticeRows(ctx: MapContext, messages: string[]): void {
  if (ctx.config.rowNotice) {
    messages.forEach(ctx.notice)
  }
}

function describeUnmatched({ unmatched }: MatchResult): string[] {
  return describeRows(unmatched, 'not matched')
}

export function regionRowNotices(source: RegionSource, layer: LayerConfig): string[] {
  if (!hasColumn(source, layer)) {
    return []
  }
  const match = matchRows(source, layer)
  return describeUnmatched(match)
}

/** Says which categories have no color of their own. */
export function noticeExtra(ctx: MapContext, { extra, grouped }: ColorScale): void {
  const labels = extra.filter(label => !isOtherLabel(label))
  const problem = grouped.length > 0 ? `grouped as "${OTHER_LABEL}"` : 'has no color of its own'
  const messages = describeRows(labels, problem, 'value')
  messages.forEach(ctx.notice)
}

/** `color` is undefined for a value the scale knows nothing about. */
export function formatCell(value: RegionDatum['value'], color: string | undefined, numberFormat = ','): string {
  if (color === undefined) {
    return NO_DATA_LABEL
  }
  return typeof value === 'number' ? formatValueLabel(value, numberFormat) : String(value)
}

function formatRegionValue({ value, color }: RegionDatum, numberFormat?: string): string {
  return formatCell(value, color, numberFormat)
}

export function regionText(region: RegionDatum, numberFormat?: string): string {
  return `${region.name}: ${formatRegionValue(region, numberFormat)}`
}

export function removeTooltips(container: HTMLElement): void {
  const tooltips = tooltipsByContainer.get(container) ?? []
  tooltips.forEach(tooltip => tooltip.destroy())
  tooltipsByContainer.delete(container)
}

/** The regions layer, which always draws first, removes the tooltips of the previous render. */
export function addTooltips(ctx: MapContext, group: SVGGElement, marks: unknown[], format: (datum: unknown) => string, anchorSelector?: string): void {
  const tooltips = new MarkTooltips(d3.select(group))
  tooltips.use(createTooltipPlugin({ format, anchorSelector }))
  tooltips.draw(marks)
  const others = tooltipsByContainer.get(ctx.container) ?? []
  tooltipsByContainer.set(ctx.container, [...others, tooltips])
}

function addRegionTooltips(ctx: MapContext, regions: RegionDatum[], numberFormat?: string): void {
  addTooltips(ctx, ctx.plane, regions, datum => regionText(datum as RegionDatum, numberFormat))
}

/** During a scene change, the join only inserts the new regions when the transition commits. */
export function afterJoin({ container }: Pick<MapContext, 'container'>, work: () => void): void {
  const scene = getSceneTransition(container)
  if (scene.state === 'committing') {
    scene.register(work)
    return
  }
  work()
}

function drawRegions(ctx: MapContext, layers: LayerConfig[]): void {
  removeTooltips(ctx.container)
  const [layer] = layers
  if (!layer || hasNoRegions(ctx)) {
    drawLand(ctx)
    return
  }
  const issue = columnIssue(ctx.data, layer, 'value')
  if (issue) {
    ctx.notice(noticeText(issue))
    drawLand(ctx)
    return
  }
  const { regions, match, scale } = regionData(ctx, layer)
  drawColoredRegions(ctx, layer, regions)
  const cells = columnValues(ctx.data, layer.props.value) ?? []
  if (hasUnreadNumbers(cells, layer)) {
    const name = columnName(ctx, layer)
    ctx.notice(`Column "${name}" has no numbers`)
  }
  noticeRows(ctx, describeUnmatched(match))
  noticeExtra(ctx, scale)
  if (ctx.options.tooltips) {
    afterJoin(ctx, () => addRegionTooltips(ctx, regions, textProp(layer, 'numberFormat')))
  }
}

// One join draws land and colored regions alike: a second join on the same
// elements would cancel the outline tween of the first during a scene change.
registerMapLayer('regions', drawRegions, REGIONS_ORDER, true)
registerMapLegend('regions', drawRegionsLegend)
