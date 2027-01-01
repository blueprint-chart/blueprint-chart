import * as d3 from 'd3'
import type { LayerConfig } from '../../types'
import type { RegionFeature } from './basemaps'
import { columnValues } from './columns'
import { layersOf, PATTERN_TYPES } from './config'
import { registerMapLayer, type MapContext } from './context'
import { defaultNoDataFill } from './legend'
import { findRegion } from './match'
import { ensurePattern, noDataHatch, type PatternType } from './pattern-defs'
import { hasColumn, matchRows, noDataFillOf, regionData, textProp } from './regions'
import { labelFill } from './tile-labels'
import { followOutlines } from './view-tween'

const PATTERN_ORDER = 12
/** Cells that say no in a column of text. */
const NEGATIVE_CELLS = ['', '0', 'false', 'no']

interface RegionPattern {
  type: PatternType
  /** Undefined to contrast with the region. */
  color: string | undefined
  /** What the pattern says about the region, in words. */
  meaning: string
}

const TYPE_WORDS: Record<PatternType, string> = { hatch: 'hatched', cross: 'cross-hatched', dots: 'dotted' }

function isTruthyCell(value: number | string | undefined): boolean {
  if (typeof value === 'number') {
    return Boolean(value)
  }
  const text = (value ?? '').trim().toLowerCase()
  return !NEGATIVE_CELLS.includes(text)
}

function columnPatterns(ctx: MapContext, layer: LayerConfig | undefined): Map<string, RegionPattern> {
  const patterns = new Map<string, RegionPattern>()
  const column = layer && textProp(layer, 'pattern')
  if (!column) {
    return patterns
  }
  const cells = columnValues(ctx.data, column)
  if (!cells) {
    ctx.notice(`Column "${column}" not found`)
    return patterns
  }
  const meaning = column.toLowerCase()
  const { rowByRegion } = matchRows(ctx, layer)
  for (const [id, row] of rowByRegion) {
    if (isTruthyCell(cells[row])) {
      patterns.set(id, { type: 'hatch', color: undefined, meaning })
    }
  }
  return patterns
}

function addBlockPatterns(ctx: MapContext, layers: LayerConfig[], patterns: Map<string, RegionPattern>): void {
  const features = ctx.basemap?.features ?? []
  for (const layer of layers) {
    const target = layer.target ?? ''
    const region = findRegion(target, features)
    if (!region) {
      ctx.notice(`Region "${target}" not found`)
      continue
    }
    const type = PATTERN_TYPES.find(name => name === layer.props.type) ?? 'hatch'
    const { id } = region.properties
    const meaning = patterns.get(id)?.meaning ?? TYPE_WORDS[type]
    patterns.set(id, { type, color: textProp(layer, 'color'), meaning })
  }
}

/** By region id. */
export function regionPatterns(ctx: MapContext): Map<string, RegionPattern> {
  const [regionsLayer] = layersOf(ctx.config, 'regions')
  const patterns = columnPatterns(ctx, regionsLayer)
  addBlockPatterns(ctx, layersOf(ctx.config, 'pattern'), patterns)
  return patterns
}

function regionFills(ctx: MapContext, layer: LayerConfig | undefined): Map<string, string> {
  if (!layer) {
    return new Map()
  }
  const noDataFill = noDataFillOf(ctx, layer)
  const { regions } = regionData(ctx, layer)
  return new Map(regions.map(({ id, color }) => [id, color ?? noDataFill]))
}

/** The regions in the default color of missing data, which a pale class could pass for. */
function noDataIds(ctx: MapContext, layer: LayerConfig | undefined): Set<string> {
  if (!layer || !hasColumn(ctx, layer) || textProp(layer, 'noDataColor')) {
    return new Set()
  }
  const { regions } = regionData(ctx, layer)
  const empty = regions.filter(({ color }) => color === undefined)
  return new Set(empty.map(({ id }) => id))
}

function drawOverRegions(ctx: MapContext, group: SVGGElement, className: string, features: RegionFeature[], fillOf: (feature: RegionFeature) => string): void {
  d3.select(group)
    .selectAll(`path.${className}`)
    .data(features)
    .join('path')
    .attr('class', className)
    .attr('data-region-id', ({ properties }) => properties.id)
    .attr('data-emphasis-id', ({ properties }) => properties.id)
    .attr('d', feature => ctx.flight ? null : ctx.path(feature))
    .attr('fill', fillOf)
  followOutlines<RegionFeature>(ctx, group, `path.${className}`, (frame, feature) => frame.path(feature) ?? '')
}

function drawNoDataHatch(ctx: MapContext, group: SVGGElement, layer: LayerConfig | undefined, patterns: Map<string, RegionPattern>): void {
  const ids = noDataIds(ctx, layer)
  const features = ctx.basemap?.features ?? []
  const hatched = features.filter(({ properties: { id } }) => ids.has(id) && !patterns.has(id))
  if (hatched.length === 0) {
    return
  }
  const hatch = noDataHatch(ctx.svg, ctx.config)
  drawOverRegions(ctx, group, 'bc-map__no-data-hatch', hatched, () => hatch)
}

function drawPatterns(ctx: MapContext): void {
  const [regionsLayer] = layersOf(ctx.config, 'regions')
  const patterns = regionPatterns(ctx)
  const group = d3.select(ctx.plane)
    .append<SVGGElement>('g')
    .attr('class', 'bc-map__patterns')
    .attr('pointer-events', 'none')
    .node()!
  drawNoDataHatch(ctx, group, regionsLayer, patterns)
  if (patterns.size === 0) {
    return
  }
  const features = ctx.basemap?.features ?? []
  const patterned = features.filter(({ properties }) => patterns.has(properties.id))
  const fills = regionFills(ctx, regionsLayer)
  const patternFill = ({ properties }: RegionFeature) => {
    const { type, color } = patterns.get(properties.id)!
    const regionFill = fills.get(properties.id) ?? defaultNoDataFill(ctx.config)
    const id = ensurePattern(ctx.svg, type, color ?? labelFill(regionFill))
    return `url(#${id})`
  }
  drawOverRegions(ctx, group, 'bc-map__region-pattern', patterned, patternFill)
}

registerMapLayer('pattern', drawPatterns, PATTERN_ORDER, true)
