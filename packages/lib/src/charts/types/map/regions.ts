import * as d3 from 'd3'
import { D3Blueprint } from 'd3-blueprint'
import { featureJoin, getSceneTransition } from '../../../transitions'
import type { AttrMap } from '../../../transitions/types'
import { formatValueLabel } from '../../format-helpers'
import { DEFAULT_COLORS } from '../../palettes'
import { createTooltipPlugin } from '../../plugins/tooltip'
import type { LayerConfig, Margin } from '../../types'
import type { RegionFeature } from './basemaps'
import { buildColorScale, colorScaleSpec, type ColorScale } from './color-scale'
import { columnValues } from './columns'
import { layersOf } from './config'
import { registerMapLayer, type MapContext } from './context'
import { drawColorLegend, legendInset, NO_DATA_FILL, NO_DATA_KEY, NO_DATA_LABEL, type ColorLegendOptions } from './legend'
import { MATCH_KEYS, matchRegions, type MatchResult } from './match'
import { drawRegionLabels, type RegionLabel } from './region-labels'
import { drawTileLabels, tileCode } from './tile-labels'

export const REGION_SELECTOR = 'path.bc-map__region'
const LAND_FILL = 'var(--bc-map-land, #e9e9e6)'
const BORDER_STROKE = 'var(--bc-map-border, #fff)'
const BORDER_WIDTH = 0.5
const REGIONS_ORDER = 10
const MAX_LISTED_ROWS = 3
const CONTINUOUS_KEY = 'continuous'
const LABEL_CONTENTS = ['name', 'value', 'both'] as const

type LabelContent = typeof LABEL_CONTENTS[number]

export interface RegionDatum {
  id: string
  name: string
  value: number | string | undefined
  /** Undefined when the region has no data. */
  color: string | undefined
  /** Bin index, category label, `continuous` or `no-data`. */
  legendKey: string
}

/** What coloring needs: the map does not have to be projected yet. */
export type RegionSource = Pick<MapContext, 'basemap' | 'data' | 'options' | 'config'>

interface RegionLayerData {
  regions: RegionDatum[]
  match: MatchResult
  scale: ColorScale
}

interface RegionShape {
  id: string
  outline: string
}

type RegionMark = RegionDatum & RegionShape

/** Host of the tooltip plugin: the marks are drawn by featureJoin. */
class RegionTooltips extends D3Blueprint<RegionDatum[]> {}

/** Region elements outlive a render, so the listeners of the previous one must go. */
const tooltipsByContainer = new WeakMap<HTMLElement, RegionTooltips>()

function legendKeyOf(scale: ColorScale, value: RegionDatum['value']): string {
  if (scale.color(value) === undefined) {
    return NO_DATA_KEY
  }
  if (scale.kind === 'categorical') {
    return String(value)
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

export function regionData(source: RegionSource, layer: LayerConfig): RegionLayerData {
  const { data, options, basemap } = source
  const { props } = layer
  const features = basemap?.features ?? []
  const match = matchRows(source, layer)
  const column = columnValues(data, props.value) ?? []
  const valueOf = ({ properties }: RegionFeature) => {
    const row = match.rowByRegion.get(properties.id)
    return row === undefined ? undefined : column[row]
  }
  // A row that is not on the map, such as a "World" total, must not stretch the scale.
  const values = features.map(valueOf)
  const spec = colorScaleSpec(props, options.colors ?? DEFAULT_COLORS, values)
  const scale = buildColorScale(values, spec)
  const regions = features.map((feature, index) => toDatum(feature, values[index], scale))
  return { regions, match, scale }
}

export function textProp(layer: LayerConfig, key: string): string | undefined {
  return String(layer.props[key] ?? '') || undefined
}

function hasColumn(source: RegionSource, layer: LayerConfig): boolean {
  return columnValues(source.data, layer.props.value) !== undefined
}

function legendOptions(layer: LayerConfig, regions: RegionDatum[]): ColorLegendOptions {
  return {
    title: textProp(layer, 'legendTitle'),
    numberFormat: textProp(layer, 'numberFormat'),
    noData: regions.some(region => region.color === undefined),
    noDataColor: textProp(layer, 'noDataColor'),
  }
}

/** Room to keep free around the map for the regions legend. */
export function regionsLegendInset(source: RegionSource, size: [number, number]): Margin {
  const [layer] = layersOf(source.config, 'regions')
  if (!layer || source.options.legend === false || !hasColumn(source, layer)) {
    return { top: 0, right: 0, bottom: 0, left: 0 }
  }
  const { regions, scale } = regionData(source, layer)
  return legendInset(scale, legendOptions(layer, regions), source.options, size)
}

function joinRegions<D extends RegionShape>(ctx: MapContext, data: D[], styleOf: (region: D) => AttrMap): void {
  featureJoin<D>(getSceneTransition(ctx.container), {
    role: 'mark-per-category',
    parent: ctx.plane,
    selector: REGION_SELECTOR,
    data,
    key: region => region.id,
    // During a scene change, regions enter after the patterns are drawn.
    insert: enter => enter.insert('path', '.bc-map__patterns').attr('class', 'bc-map__region'),
    attrs: region => ({
      'data-region-id': region.id,
      'd': region.outline,
      ...styleOf(region),
    }),
  })
}

function outlineOf(ctx: MapContext, feature: RegionFeature): string {
  return ctx.path(feature) ?? ''
}

function drawLand(ctx: MapContext): void {
  const features = ctx.basemap?.features ?? []
  const shapes = features.map(feature => ({ id: feature.properties.id, outline: outlineOf(ctx, feature) }))
  // The previous scene may have colored these elements.
  d3.select(ctx.plane).selectAll(REGION_SELECTOR).attr('data-legend-key', null)
  joinRegions(ctx, shapes, () => ({
    'class': 'bc-map__region',
    'fill': LAND_FILL,
    'stroke': BORDER_STROKE,
    'stroke-width': BORDER_WIDTH,
  }))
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

function drawColoredRegions(ctx: MapContext, layer: LayerConfig, regions: RegionDatum[]): void {
  const features = ctx.basemap?.features ?? []
  const marks = regions.map((region, index): RegionMark => ({ ...region, outline: outlineOf(ctx, features[index]) }))
  const noDataFill = textProp(layer, 'noDataColor') ?? NO_DATA_FILL
  const stroke = textProp(layer, 'stroke') ?? BORDER_STROKE
  const strokeWidth = textProp(layer, 'strokeWidth') ?? BORDER_WIDTH
  joinRegions(ctx, marks, ({ color, legendKey }) => ({
    'class': color === undefined ? 'bc-map__region bc-map__region--no-data' : 'bc-map__region',
    'data-legend-key': legendKey,
    'fill': color ?? noDataFill,
    stroke,
    'stroke-width': strokeWidth,
  }))
  const fills = regions.map(({ color }) => color ?? noDataFill)
  const content = LABEL_CONTENTS.find(name => name === layer.props.labels)
  if (!content) {
    drawTileLabels(ctx, fills)
    return
  }
  const numberFormat = textProp(layer, 'numberFormat')
  const labels = regions.map((region, index): RegionLabel => {
    const feature = features[index]
    const name = ctx.basemap?.entry.planar ? tileCode(feature) : region.name
    const text = labelText({ ...region, name }, content, numberFormat)
    return { feature, text, fill: fills[index] }
  })
  const written = labels.filter(({ text }) => text !== '')
  drawRegionLabels(ctx, written)
}

function noticeUnmatched(ctx: MapContext, unmatched: string[]): void {
  if (unmatched.length === 0) {
    return
  }
  const rows = unmatched.length === 1 ? '1 row' : `${unmatched.length} rows`
  const listed = unmatched.slice(0, MAX_LISTED_ROWS).join(', ')
  const hiddenCount = unmatched.length - MAX_LISTED_ROWS
  const more = hiddenCount > 0 ? ` and ${hiddenCount} more` : ''
  ctx.notice(`${rows} not matched: ${listed}${more}`)
}

function formatRegionValue({ value, color }: RegionDatum, numberFormat?: string): string {
  if (color === undefined) {
    return NO_DATA_LABEL
  }
  return typeof value === 'number' ? formatValueLabel(value, numberFormat ?? ',') : String(value)
}

function removeTooltips(container: HTMLElement): void {
  tooltipsByContainer.get(container)?.destroy()
  tooltipsByContainer.delete(container)
}

function addTooltips(ctx: MapContext, regions: RegionDatum[], numberFormat?: string): void {
  const format = (datum: unknown) => {
    const region = datum as RegionDatum
    return `${region.name}: ${formatRegionValue(region, numberFormat)}`
  }
  const tooltips = new RegionTooltips(d3.select(ctx.plane))
  tooltips.use(createTooltipPlugin({ format }))
  tooltips.draw(regions)
  tooltipsByContainer.set(ctx.container, tooltips)
}

/** During a scene change, the join only inserts the new regions when the transition commits. */
function afterJoin(ctx: MapContext, work: () => void): void {
  const scene = getSceneTransition(ctx.container)
  if (scene.state === 'committing') {
    scene.register(work)
    return
  }
  work()
}

function drawRegions(ctx: MapContext, layers: LayerConfig[]): void {
  removeTooltips(ctx.container)
  const [layer] = layers
  if (!layer) {
    drawLand(ctx)
    return
  }
  if (!hasColumn(ctx, layer)) {
    ctx.notice(`Column "${layer.props.value}" not found`)
    drawLand(ctx)
    return
  }
  const { regions, match, scale } = regionData(ctx, layer)
  drawColoredRegions(ctx, layer, regions)
  noticeUnmatched(ctx, match.unmatched)
  if (ctx.options.legend !== false) {
    drawColorLegend(ctx, scale, legendOptions(layer, regions))
  }
  if (ctx.options.tooltips) {
    afterJoin(ctx, () => addTooltips(ctx, regions, textProp(layer, 'numberFormat')))
  }
}

// One join draws land and colored regions alike: a second join on the same
// elements would cancel the outline tween of the first during a scene change.
registerMapLayer('regions', drawRegions, REGIONS_ORDER, true)
