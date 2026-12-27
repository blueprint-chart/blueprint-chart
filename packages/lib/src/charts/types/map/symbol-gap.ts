import * as d3 from 'd3'
import type { GapTo, LabelBox } from './labels'
import { symbolCorners, type SymbolShapeName } from './symbol-shapes'

type Point = [number, number]
type Segment = [Point, Point]

/** Larger than the gap between a label and its own symbol, the only one others are compared to. */
const FAR_GAP = 10

export interface PlacedSymbol {
  x: number
  y: number
  r: number
  shape: SymbolShapeName
  /** In degrees. */
  angle: number
}

function cornersOf({ x, y, width, height }: LabelBox): Point[] {
  return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]
}

function pointToBox([px, py]: Point, { x, y, width, height }: LabelBox): number {
  const across = Math.max(x - px, 0, px - x - width)
  const down = Math.max(y - py, 0, py - y - height)
  return Math.hypot(across, down)
}

function pointToSegment([px, py]: Point, [[x1, y1], [x2, y2]]: Segment): number {
  const [dx, dy] = [x2 - x1, y2 - y1]
  const squaredLength = dx * dx + dy * dy || 1
  const share = ((px - x1) * dx + (py - y1) * dy) / squaredLength
  const nearest = Math.min(Math.max(share, 0), 1)
  return Math.hypot(px - x1 - nearest * dx, py - y1 - nearest * dy)
}

function sideOf([[x1, y1], [x2, y2]]: Segment, [px, py]: Point): number {
  return Math.sign((x2 - x1) * (py - y1) - (y2 - y1) * (px - x1))
}

function crosses(a: Segment, b: Segment): boolean {
  const isSplitByA = sideOf(a, b[0]) !== sideOf(a, b[1])
  const isSplitByB = sideOf(b, a[0]) !== sideOf(b, a[1])
  return isSplitByA && isSplitByB
}

function polygonToBox(polygon: Point[], edges: Segment[], box: LabelBox): number {
  const boxCorners = cornersOf(box)
  const [topLeft, topRight, bottomRight, bottomLeft] = boxCorners
  // An edge that runs through a box without ending in it crosses one of its diagonals.
  const diagonals: Segment[] = [[topLeft, bottomRight], [topRight, bottomLeft]]
  const isCrossed = edges.some(edge => diagonals.some(diagonal => crosses(edge, diagonal)))
  if (isCrossed || d3.polygonContains(polygon, topLeft)) {
    return 0
  }
  const fromPolygon = polygon.map(point => pointToBox(point, box))
  const fromBox = boxCorners.flatMap(corner => edges.map(edge => pointToSegment(corner, edge)))
  return Math.min(...fromPolygon, ...fromBox)
}

/** Room between a box and the drawn outline of a symbol. Zero when they overlap, and an underestimate above FAR_GAP. */
export function symbolGap({ x, y, r, shape, angle }: PlacedSymbol): GapTo {
  const anchor: Point = [x, y]
  if (shape === 'circle') {
    return box => Math.max(pointToBox(anchor, box) - r, 0)
  }
  const corners = symbolCorners(shape, r, angle)
  const reaches = corners.map(([dx, dy]) => Math.hypot(dx, dy))
  const reach = Math.max(...reaches)
  const polygon = corners.map(([dx, dy]): Point => [x + dx, y + dy])
  const edges: Segment[] = d3.pairs([...polygon, polygon[0]])
  return (box) => {
    const leastGap = pointToBox(anchor, box) - reach
    return leastGap > FAR_GAP ? leastGap : polygonToBox(polygon, edges, box)
  }
}
