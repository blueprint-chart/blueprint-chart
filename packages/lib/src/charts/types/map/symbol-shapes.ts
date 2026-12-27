import * as d3 from 'd3'

type Point = [number, number]

export interface SymbolExtent {
  /** Above the anchor. */
  top: number
  /** Below the anchor. */
  bottom: number
  halfWidth: number
}

const SHAPE_NAMES = ['circle', 'square', 'triangle', 'diamond', 'spike', 'arrow'] as const

export type SymbolShapeName = typeof SHAPE_NAMES[number]

const AREA_SHAPES: Partial<Record<SymbolShapeName, d3.SymbolType>> = {
  square: d3.symbolSquare,
  triangle: d3.symbolTriangle,
  diamond: d3.symbolDiamond,
}

const SPIKE_HALF_WIDTH = 3.5
const PATH_DIGITS = 3

/** Pointing up, tip first, for a radius of 1. */
const ARROW_OUTLINE: Point[] = [[0, -1.5], [0.75, -0.3], [0.25, -0.3], [0.25, 1.5], [-0.25, 1.5], [-0.25, -0.3], [-0.75, -0.3]]

const SQUARE_HALF_SIDE = Math.sqrt(Math.PI) / 2
const TRIANGLE_BOTTOM = Math.sqrt(Math.PI / (3 * Math.sqrt(3)))
const DIAMOND_TOP = Math.sqrt(Math.PI * Math.sqrt(3) / 2)

/** For a radius of 1. The width of a spike does not depend on the radius. */
const UNIT_EXTENTS: Record<Exclude<SymbolShapeName, 'arrow'>, SymbolExtent> = {
  circle: { top: 1, bottom: 1, halfWidth: 1 },
  square: { top: SQUARE_HALF_SIDE, bottom: SQUARE_HALF_SIDE, halfWidth: SQUARE_HALF_SIDE },
  triangle: { top: 2 * TRIANGLE_BOTTOM, bottom: TRIANGLE_BOTTOM, halfWidth: Math.sqrt(3) * TRIANGLE_BOTTOM },
  diamond: { top: DIAMOND_TOP, bottom: DIAMOND_TOP, halfWidth: DIAMOND_TOP / Math.sqrt(3) },
  spike: { top: 4, bottom: 0, halfWidth: 0 },
}

/** Unknown shapes are drawn as circles. */
export function resolveShape(name: string | undefined): SymbolShapeName {
  return SHAPE_NAMES.find(shape => shape === name) ?? 'circle'
}

function polygonPath(points: Point[]): string {
  const path = d3.pathRound(PATH_DIGITS)
  const [[startX, startY], ...others] = points
  path.moveTo(startX, startY)
  for (const [x, y] of others) {
    path.lineTo(x, y)
  }
  path.closePath()
  return path.toString()
}

function arrowPoints(r: number, angleDeg: number): Point[] {
  const angle = angleDeg * Math.PI / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  return ARROW_OUTLINE.map(([x, y]): Point => [
    r * (x * cos - y * sin),
    r * (x * sin + y * cos),
  ])
}

function arrowExtent(r: number, angleDeg: number): SymbolExtent {
  const points = arrowPoints(r, angleDeg)
  const reaches = points.map(([x]) => Math.abs(x))
  const ys = points.map(([, y]) => y)
  return {
    top: -Math.min(...ys),
    bottom: Math.max(...ys),
    halfWidth: Math.max(...reaches),
  }
}

/** Around 0,0. */
export function symbolCorners(shape: Exclude<SymbolShapeName, 'circle'>, r: number, angleDeg = 0): Point[] {
  if (shape === 'arrow') {
    return arrowPoints(r, angleDeg)
  }
  const { top, bottom, halfWidth } = symbolExtent(shape, r)
  if (shape === 'square') {
    return [[-halfWidth, -top], [halfWidth, -top], [halfWidth, bottom], [-halfWidth, bottom]]
  }
  if (shape === 'diamond') {
    return [[0, -top], [halfWidth, 0], [0, bottom], [-halfWidth, 0]]
  }
  return [[-halfWidth, bottom], [0, -top], [halfWidth, bottom]]
}

/** SVG path centred on 0,0. For circle/square/triangle/diamond the path AREA equals PI * r * r. For spike, height = 4 * r and base width is fixed at 7 px. For arrow, length = 3 * r, rotated by angleDeg (0 = up, clockwise). */
export function symbolPath(shape: SymbolShapeName, r: number, angleDeg = 0): string {
  if (r <= 0) {
    return ''
  }
  if (shape === 'spike' || shape === 'arrow') {
    const corners = symbolCorners(shape, r, angleDeg)
    return polygonPath(corners)
  }
  const type = AREA_SHAPES[shape] ?? d3.symbolCircle
  const area = Math.PI * r * r
  return d3.symbol(type, area)() ?? ''
}

/** Room a symbol takes around its anchor. Only arrows turn. */
export function symbolExtent(shape: SymbolShapeName, r: number, angleDeg = 0): SymbolExtent {
  if (shape === 'arrow') {
    return arrowExtent(r, angleDeg)
  }
  const { top, bottom, halfWidth } = UNIT_EXTENTS[shape]
  return {
    top: top * r,
    bottom: bottom * r,
    halfWidth: shape === 'spike' ? SPIKE_HALF_WIDTH : halfWidth * r,
  }
}

/** Vertical extent above the anchor, for label placement. */
export function symbolTop(shape: SymbolShapeName, r: number): number {
  return symbolExtent(shape, r).top
}
