import * as d3 from 'd3'
import { pointToBox, type GapTo, type LabelBox, type LabelledMark, type SlideOff } from './labels'
import { symbolCorners, type SymbolShapeName } from './symbol-shapes'

type Point = [number, number]
type Segment = [Point, Point]

const LINE_STEP_PX = 0.5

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

/** How far a box moves before it leaves a point behind. Zero when it never meets it. */
function distancePastPoint([px, py]: Point, { x, y, width, height }: LabelBox, [dx, dy]: Point): number {
  // Without a move along an axis, these are infinite: of opposite signs when the point is within the box, of the same sign otherwise.
  const [left, right] = [(px - x) / dx, (px - x - width) / dx]
  const [top, bottom] = [(py - y) / dy, (py - y - height) / dy]
  const start = Math.max(Math.min(left, right), Math.min(top, bottom))
  const end = Math.min(Math.max(left, right), Math.max(top, bottom))
  return start < end ? end : 0
}

/** How far a point moves before it crosses an edge. Zero when it never does. */
function distanceToEdge([px, py]: Point, [[x1, y1], [x2, y2]]: Segment, [dx, dy]: Point): number {
  const [edgeX, edgeY] = [x2 - x1, y2 - y1]
  const [toEdgeX, toEdgeY] = [x1 - px, y1 - py]
  const slope = dx * edgeY - dy * edgeX
  const share = (toEdgeX * dy - toEdgeY * dx) / slope
  const isMet = slope !== 0 && share >= 0 && share <= 1
  return isMet ? (toEdgeX * edgeY - toEdgeY * edgeX) / slope : 0
}

type PolygonSymbol = PlacedSymbol & { shape: Exclude<SymbolShapeName, 'circle'> }

function outlineOf({ x, y, r, shape, angle }: PolygonSymbol): { polygon: Point[], edges: Segment[] } {
  const corners = symbolCorners(shape, r, angle)
  const polygon = corners.map(([dx, dy]): Point => [x + dx, y + dy])
  return { polygon, edges: d3.pairs([...polygon, polygon[0]]) }
}

/** How far the outline of a symbol goes from its anchor. */
export function outlineReach({ r, shape, angle }: PlacedSymbol): number {
  if (shape === 'circle') {
    return r
  }
  const reaches = symbolCorners(shape, r, angle).map(([dx, dy]) => Math.hypot(dx, dy))
  return Math.max(...reaches)
}

/** How far a label that touches the anchor moves to leave the drawn outline of the symbol. */
export function symbolSlide(symbol: PlacedSymbol): SlideOff {
  const { r, shape } = symbol
  if (shape === 'circle') {
    return () => r
  }
  const { polygon, edges } = outlineOf({ ...symbol, shape })
  return (box, direction) => {
    let farthest = 0
    for (const point of polygon) {
      const distance = distancePastPoint(point, box, direction)
      farthest = Math.max(farthest, distance)
    }
    for (const corner of cornersOf(box)) {
      for (const edge of edges) {
        const distance = distanceToEdge(corner, edge, direction)
        farthest = Math.max(farthest, distance)
      }
    }
    return farthest
  }
}

/** Room between a box and the drawn outline of a symbol. Zero when they overlap. */
export function symbolGap(symbol: PlacedSymbol): GapTo {
  const { x, y, r, shape } = symbol
  if (shape === 'circle') {
    return box => Math.max(pointToBox([x, y], box) - r, 0)
  }
  const { polygon, edges } = outlineOf({ ...symbol, shape })
  return box => polygonToBox(polygon, edges, box)
}

/** Whether a line that starts out of a symbol runs over its drawn outline. */
export function symbolCrossing(symbol: PlacedSymbol): LabelledMark['isCrossedBy'] {
  const { x, y, r, shape } = symbol
  if (shape === 'circle') {
    return (line) => {
      const [[startX, startY]] = line
      const isOutside = Math.hypot(startX - x, startY - y) >= r
      return isOutside && pointToSegment([x, y], line) < r
    }
  }
  const { polygon, edges } = outlineOf({ ...symbol, shape })
  const reach = outlineReach(symbol)
  return (line) => {
    const isNear = pointToSegment([x, y], line) < reach
    return isNear && !d3.polygonContains(polygon, line[0]) && edges.some(edge => crosses(line, edge))
  }
}

export function gapToSymbol([x, y]: Point, symbol: PlacedSymbol): number {
  const gapTo = symbolGap(symbol)
  return gapTo({ x, y, width: 0, height: 0 })
}

/** Where a line has to end to stay off a mark. Undefined when it starts on it. */
export function endBeforeMark([start, end]: Segment, isOnMark: (point: Point) => boolean): Point | undefined {
  const length = Math.hypot(end[0] - start[0], end[1] - start[1])
  const steps = Math.max(1, Math.ceil(length / LINE_STEP_PX))
  const pointAt = d3.interpolateArray(start, end)
  const points = d3.range(steps + 1).map((step): Point => {
    const [x, y] = pointAt(step / steps)
    return [x, y]
  })
  const reached = points.findIndex(isOnMark)
  return reached === -1 ? end : points[reached - 1]
}

/** Only for a symbol the line ends on: another one on its way does not stop it. */
export function endBeforeSymbols(line: Segment, symbols: PlacedSymbol[], gap: number): Point | undefined {
  const [, end] = line
  const reached = symbols.filter(symbol => gapToSymbol(end, symbol) <= gap)
  return endBeforeMark(line, point => reached.some(symbol => gapToSymbol(point, symbol) <= gap))
}
