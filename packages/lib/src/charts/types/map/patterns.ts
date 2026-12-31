import * as d3 from 'd3'
import type { LayerConfig } from '../../types'
import type { RegionFeature } from './basemaps'
import { columnValues } from './columns'
import { layersOf } from './config'
import { registerMapLayer, type MapContext } from './context'
import { NO_DATA_FILL } from './legend'
import { findRegion } from './match'
import { columnIssue, noticeText } from './references'
import { matchRows, regionData, textProp } from './regions'
import { labelFill } from './tile-labels'
import { followOutlines } from './view-tween'

const PATTERN_TYPES = ['hatch', 'cross', 'dots'] as const
const PATTERN_ORDER = 12
const TILE_PX = 6
const LINE_PX = 1
const DOT_RADIUS = 1.2
/** Cells that say no in a column of text. */
const NEGATIVE_CELLS = ['', '0', 'false', 'no']

export type PatternType = typeof PATTERN_TYPES[number]

interface RegionPattern {
  type: PatternType
  /** Undefined to contrast with the region. */
  color: string | undefined
  /** What the pattern says about the region, in words. */
  meaning: string
}

const TYPE_WORDS: Record<PatternType, string> = { hatch: 'hatched', cross: 'cross-hatched', dots: 'dotted' }

let patternCounter = 0

function appendPattern(svg: SVGSVGElement, type: PatternType, color: string): SVGPatternElement {
  const root = d3.select(svg)
  const existingDefs = root.select<SVGDefsElement>('defs')
  const defs = existingDefs.empty() ? root.append('defs') : existingDefs
  const pattern = defs.append('pattern')
    .attr('id', `bc-map-pattern-${++patternCounter}`)
    .attr('data-pattern-type', type)
    .attr('data-pattern-color', color)
    .attr('patternUnits', 'userSpaceOnUse')
    .attr('patternTransform', 'rotate(45)')
    .attr('width', TILE_PX)
    .attr('height', TILE_PX)
  if (type === 'dots') {
    const middle = TILE_PX / 2
    pattern.append('circle').attr('cx', middle).attr('cy', middle).attr('r', DOT_RADIUS).attr('fill', color)
    return pattern.node()!
  }
  pattern.append('rect').attr('width', LINE_PX).attr('height', TILE_PX).attr('fill', color)
  if (type === 'cross') {
    pattern.append('rect').attr('width', TILE_PX).attr('height', LINE_PX).attr('fill', color)
  }
  return pattern.node()!
}

/** Returns the id of the pattern, which is added to the SVG the first time. */
export function ensurePattern(svg: SVGSVGElement, type: PatternType, color: string): string {
  const patterns = [...svg.querySelectorAll<SVGPatternElement>('defs pattern')]
  const existing = patterns.find(({ dataset }) => dataset.patternType === type && dataset.patternColor === color)
  const pattern = existing ?? appendPattern(svg, type, color)
  return pattern.id
}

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

function regionFills(ctx: MapContext, layer: LayerConfig | undefined): Map<string, string> {
  if (!layer) {
    return new Map()
  }
  const noDataFill = textProp(layer, 'noDataColor') ?? NO_DATA_FILL
  const { regions } = regionData(ctx, layer)
  return new Map(regions.map(({ id, color }) => [id, color ?? noDataFill]))
}

function drawPatterns(ctx: MapContext): void {
  const [regionsLayer] = layersOf(ctx.config, 'regions')
  const patterns = regionPatterns(ctx)
  const group = d3.select(ctx.plane)
    .append<SVGGElement>('g')
    .attr('class', 'bc-map__patterns')
    .attr('pointer-events', 'none')
  if (patterns.size === 0) {
    return
  }
  const features = ctx.basemap?.features ?? []
  const patterned = features.filter(({ properties }) => patterns.has(properties.id))
  const fills = regionFills(ctx, regionsLayer)
  const patternFill = ({ properties }: RegionFeature) => {
    const { type, color } = patterns.get(properties.id)!
    const regionFill = fills.get(properties.id) ?? NO_DATA_FILL
    const id = ensurePattern(ctx.svg, type, color ?? labelFill(regionFill))
    return `url(#${id})`
  }
  group.selectAll('path')
    .data(patterned)
    .join('path')
    .attr('class', 'bc-map__region-pattern')
    .attr('data-region-id', ({ properties }) => properties.id)
    .attr('data-emphasis-id', ({ properties }) => properties.id)
    .attr('d', feature => ctx.flight ? null : ctx.path(feature))
    .attr('fill', patternFill)
  followOutlines<RegionFeature>(ctx, group.node()!, 'path', (frame, feature) => frame.path(feature) ?? '')
}

registerMapLayer('pattern', drawPatterns, PATTERN_ORDER, true)
