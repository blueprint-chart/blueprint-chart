import * as d3 from 'd3'
import type { MapConfig, PATTERN_TYPES } from './config'

export type PatternType = typeof PATTERN_TYPES[number]

const TILE_PX = 6
const LINE_PX = 1
const DOT_RADIUS = 1.2
/** Pale, unlike the pattern of an author, which contrasts with the region. */
const NO_DATA_LINE = 'rgba(255, 255, 255, 0.5)'
/** Faint, or missing data would outshine the low values. */
const DARK_NO_DATA_LINE = 'rgba(255, 255, 255, 0.13)'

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

/** Paint that goes over the default fill of what has no data. */
export function noDataHatch(svg: SVGSVGElement, { isDark }: MapConfig): string {
  const line = isDark ? DARK_NO_DATA_LINE : NO_DATA_LINE
  const id = ensurePattern(svg, 'hatch', line)
  return `url(#${id})`
}
