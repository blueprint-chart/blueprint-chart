import * as d3 from 'd3'
import { measureMaxTextWidth, truncateToWidth } from '../../text-measure'
import { boxAt, moveBy, shiftWithin } from './label-geometry'
import type { AnyPosition, Bounds, HalfwayPosition, LabelCandidate, LabelPosition, LabelSize, PlacedLabel, Placement, Point } from './label-types'

export const LABEL_FONT_PX = 11
export const LABEL_LINE_HEIGHT = 1.2
export const DEFAULT_OFFSET = 4
/** Extra distances to try, nearest first, once every position beside the anchor is taken. */
export const DISPLACEMENTS = [0, 12, 24, 36, 48]
/** A label may also come a little nearer to its mark rather than let a line cross a box. */
export const TIGHT_DISPLACEMENTS = [0, -2, 12, 24, 36, 48]
/** For a line that crosses something wherever it usually goes. */
export const FAR_DISPLACEMENTS = [0, -2, 12, 24, 36, 48, 60, 72]
export const CALLOUT_GAP = 2
export const POSITIONS_AROUND: LabelPosition[] = ['E', 'W', 'N', 'S', 'NE', 'NW', 'SE', 'SW']
export const HALFWAY_POSITIONS: HalfwayPosition[] = ['ENE', 'ESE', 'WNW', 'WSW', 'NNE', 'NNW', 'SSE', 'SSW']

const DIRECTIONS: Record<AnyPosition, Point> = {
  C: [0, 0],
  N: [0, -1],
  NE: [1, -1],
  E: [1, 0],
  SE: [1, 1],
  S: [0, 1],
  SW: [-1, 1],
  W: [-1, 0],
  NW: [-1, -1],
  NNE: [0.5, -1],
  ENE: [1, -0.5],
  ESE: [1, 0.5],
  SSE: [0.5, 1],
  SSW: [-0.5, 1],
  WSW: [-1, 0.5],
  WNW: [-1, -0.5],
  NNW: [-0.5, -1],
}

export function labelSize(text: string, fontSize = LABEL_FONT_PX, fontWeight?: number, letterSpacing = 0): LabelSize {
  const lines = text.split('\n')
  const letterCount = d3.max(lines, line => [...line].length) ?? 0
  const width = measureMaxTextWidth(lines, fontSize, fontWeight) + letterCount * letterSpacing
  const height = lines.length * fontSize * LABEL_LINE_HEIGHT
  return { width, height }
}

/** A label that touches its point by neither side is written from its middle. */
function textAnchorOf(direction: number): PlacedLabel['textAnchor'] {
  if (Math.abs(direction) < 1) {
    return 'middle'
  }
  return direction > 0 ? 'start' : 'end'
}

/** Where a label that does not have to move away touches its mark, the gap included. */
function nearestPoint({ anchor, offset = DEFAULT_OFFSET, extent, mark }: LabelCandidate, position: AnyPosition, size: LabelSize): Point {
  const direction = DIRECTIONS[position]
  if (position === 'C') {
    return anchor
  }
  if (mark?.slideOff) {
    const box = boxAt(anchor, direction, size)
    const unit = moveBy([0, 0], direction, 1)
    const distance = mark.slideOff(box, unit)
    return moveBy(anchor, direction, distance + offset)
  }
  if (!extent) {
    return moveBy(anchor, direction, offset)
  }
  const [x, y] = anchor
  const [dx, dy] = direction
  const reach = dy < 0 ? extent.top : extent.bottom
  return [x + dx * (extent.halfWidth + offset), y + dy * (reach + offset)]
}

function placeAt(candidate: LabelCandidate, position: AnyPosition, displacement: number, size: LabelSize, nearest: Point): Placement {
  const { id, text, anchor } = candidate
  const direction = DIRECTIONS[position]
  const [dx] = direction
  const point = moveBy(nearest, direction, displacement)
  const box = boxAt(point, direction, size)
  const textAnchor = textAnchorOf(dx)
  const x = textAnchor === 'middle' ? box.x + size.width / 2 : point[0]
  const label: PlacedLabel = { id, text, x, y: box.y + size.height / 2, textAnchor, position }
  if (displacement > 0) {
    const end = moveBy(nearest, direction, displacement - CALLOUT_GAP)
    label.callout = [anchor, end]
  }
  return { candidate, label, box }
}

export function displacementsOf({ callout, alwaysCallout }: LabelCandidate, displacements: number[]): number[] {
  if (alwaysCallout) {
    return displacements.filter(displacement => displacement > 0)
  }
  return callout === false ? [0] : displacements
}

export function* placementsOf(candidate: LabelCandidate, displacements = DISPLACEMENTS, positions = candidate.positions ?? ['C']): Generator<Placement> {
  const { text, fontSize, fontWeight, letterSpacing } = candidate
  const size = labelSize(text, fontSize, fontWeight, letterSpacing)
  const nearestPoints = new Map<AnyPosition, Point>()
  for (const displacement of displacementsOf(candidate, displacements)) {
    for (const position of positions) {
      if (position !== 'C' || displacement === 0) {
        const nearest = nearestPoints.get(position) ?? nearestPoint(candidate, position, size)
        nearestPoints.set(position, nearest)
        yield placeAt(candidate, position, displacement, size, nearest)
      }
    }
  }
}

/** The same placement, slid along the edges it crosses. The callout follows the label. */
export function slideInside({ candidate, label, box }: Placement, bounds: Bounds): Placement {
  const dx = shiftWithin(box.x, box.width, bounds.width)
  const dy = shiftWithin(box.y, box.height, bounds.height)
  const slid: PlacedLabel = { ...label, x: label.x + dx, y: label.y + dy }
  if (label.callout) {
    const [start, [endX, endY]] = label.callout
    slid.callout = [start, [endX + dx, endY + dy]]
  }
  return { candidate, label: slid, box: { ...box, x: box.x + dx, y: box.y + dy } }
}

export function shorten(candidate: LabelCandidate, maxWidth: number): LabelCandidate {
  const { text, fontSize = LABEL_FONT_PX, fontWeight } = candidate
  const lines = text.split('\n').map(line => truncateToWidth(line, maxWidth, fontSize, '…', fontWeight))
  return { ...candidate, text: lines.join('\n') }
}
