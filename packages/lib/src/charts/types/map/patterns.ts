import * as d3 from 'd3'
import type { LayerConfig } from '../../types'
import { columnValues } from './columns'
import { layersOf, PATTERN_TYPES } from './config'
import { registerMapLayer, type MapContext } from './context'
import { defaultNoDataFill } from './legend'
import { findRegion } from './match'
import { ensurePattern, noDataHatch, type PatternType } from './pattern-defs'
import { columnIssue, noticeText } from './references'
import { hasColumn, matchRows, noDataFillOf, outlineOf, regionData, textProp, type RegionShape } from './regions'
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
  const issue = columnIssue(ctx.data, layer, 'pattern')
  if (issue) {
    ctx.notice(noticeText(issue))
    return patterns
  }
  const cells = columnValues(ctx.data, column) ?? []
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

function regionColors(ctx: MapContext, layer: LayerConfig | undefined): Map<string, string | undefined> {
  const regions = layer ? regionData(ctx, layer).regions : []
  return new Map(regions.map(({ id, color }) => [id, color]))
}

function drawOverRegions(ctx: MapContext, group: SVGGElement, className: string, shapes: RegionShape[], fillOf: (shape: RegionShape) => string): void {
  d3.select(group)
    .selectAll(`path.${className}`)
    .data(shapes)
    .join('path')
    .attr('class', className)
    .attr('data-region-id', ({ id }) => id)
    .attr('data-emphasis-id', ({ id }) => id)
    .attr('d', shape => ctx.flight ? null : outlineOf(ctx, shape))
    .attr('fill', fillOf)
  followOutlines<RegionShape>(ctx, group, `path.${className}`, outlineOf)
}

function regionShapes(ctx: MapContext, layer: LayerConfig | undefined): RegionShape[] {
  const features = ctx.basemap?.features ?? []
  const colors = regionColors(ctx, layer)
  return features.map((feature) => {
    const { id } = feature.properties
    return { id, feature, color: colors.get(id) }
  })
}

/** The regions in the default color of missing data, which a pale class could pass for. */
function noDataShapes(ctx: MapContext, layer: LayerConfig | undefined): RegionShape[] {
  if (!layer || !hasColumn(ctx, layer) || textProp(layer, 'noDataColor')) {
    return []
  }
  const shapes = regionShapes(ctx, layer)
  return shapes.filter(({ color }) => color === undefined)
}

function drawNoDataHatch(ctx: MapContext, group: SVGGElement, layer: LayerConfig | undefined, patterns: Map<string, RegionPattern>): void {
  const shapes = noDataShapes(ctx, layer)
  const hatched = shapes.filter(({ id }) => !patterns.has(id))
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
  const shapes = regionShapes(ctx, regionsLayer)
  const patterned = shapes.filter(({ id }) => patterns.has(id))
  const noDataFill = regionsLayer ? noDataFillOf(ctx, regionsLayer) : defaultNoDataFill(ctx.config)
  const patternFill = ({ id, color: regionColor }: RegionShape) => {
    const { type, color } = patterns.get(id)!
    const regionFill = regionColor ?? noDataFill
    const patternId = ensurePattern(ctx.svg, type, color ?? labelFill(regionFill))
    return `url(#${patternId})`
  }
  drawOverRegions(ctx, group, 'bc-map__region-pattern', patterned, patternFill)
}

registerMapLayer('pattern', drawPatterns, PATTERN_ORDER, true)
