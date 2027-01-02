import * as d3 from 'd3'
import { areCrossing, crosses, isWithin, overlaps, pointToBox, runsInto, widen } from './label-geometry'
import { DEFAULT_OFFSET, displacementsOf, FAR_DISPLACEMENTS, labelSize } from './label-positions'
import type { Bounds, LabelBox, LabelCandidate, LabelledMark, Line, Obstacles, Placement, Point } from './label-types'

/** How much nearer to its own mark than to any other an optional label without a line is, for nobody to confuse them. */
const OWN_MARK_MARGIN = 3
/** Two marks nearer than this look like one. */
const SAME_PLACE_DISTANCE = 2.5
/** How far from the middle of a mark a line passes when it starts on that mark. */
const CENTER_CLEARANCE = 3
/** Nobody sees which of two marks is nearer below this difference. */
const VISIBLE_DIFFERENCE = 1
/** Between two required labels on the same line, for them not to read as one. */
export const NEIGHBOR_GAP = 4
/** Between a line and the ends of an optional label it passes. */
const LINE_GAP = 2
/** Between two distances that are the same but for their last decimals. */
const ROUNDING = 1e-6

export function calloutsOf(placements: Placement[]): Line[] {
  const callouts = placements.map(({ label }) => label.callout)
  return callouts.filter(callout => callout !== undefined)
}

/** The other marks a label can come too close to, wherever it ends up. */
export function marksInReach(candidate: LabelCandidate): LabelledMark[] {
  const { anchor: [x, y], text, fontSize, fontWeight, letterSpacing, offset = DEFAULT_OFFSET, mark, marks = [] } = candidate
  const { width, height } = labelSize(text, fontSize, fontWeight, letterSpacing)
  const displacements = displacementsOf(candidate, FAR_DISPLACEMENTS)
  const farthestStart = (mark?.reach ?? 0) + offset + Math.max(...displacements)
  const reach = farthestStart + Math.hypot(width, height) + offset + OWN_MARK_MARGIN
  const distanceTo = (other: LabelledMark) => Math.hypot(other.x - x, other.y - y)
  const inReach = marks.filter(other => other !== mark && distanceTo(other) <= reach + other.reach)
  // The nearest ones are the most likely to be in the way.
  return d3.sort(inReach, distanceTo)
}

/** The outline is only measured when the mark could reach that close to the box. */
export function isFartherThan({ x, y, reach, gapTo }: LabelledMark, box: LabelBox, gap: number): boolean {
  return pointToBox([x, y], box) - reach > gap || gapTo(box) > gap
}

/** Right above, below or beside the mark. */
function isAlignedWith({ x, y }: LabelledMark, box: LabelBox): boolean {
  const across = Math.abs(box.x + box.width / 2 - x)
  const down = Math.abs(box.y + box.height / 2 - y)
  return Math.min(across, down) < ROUNDING
}

/** Whether the mark covers the point. */
function isOver({ x, y, reach, gapTo }: LabelledMark, [px, py]: Point): boolean {
  const isNear = Math.hypot(x - px, y - py) <= reach
  return isNear && gapTo({ x: px, y: py, width: 0, height: 0 }) === 0
}

/** Whether a line that starts on the mark goes on through its middle, unless it starts from there. */
function runsThroughMiddle([start, end]: Line, mark: LabelledMark): boolean {
  const [dx, dy] = [end[0] - start[0], end[1] - start[1]]
  const [toX, toY] = [mark.x - start[0], mark.y - start[1]]
  const length = Math.hypot(dx, dy)
  const ahead = (toX * dx + toY * dy) / length
  const aside = Math.abs(toX * dy - toY * dx) / length
  const isApart = Math.hypot(toX, toY) >= SAME_PLACE_DISTANCE
  return isApart && ahead > 0 && aside < CENTER_CLEARANCE && isOver(mark, start)
}

/** How far a label without a line has to be from another mark, given the gap to its own. */
function unlinkedGap({ candidate, box }: Placement, other: LabelledMark, ownGap: number): number {
  const { mark, required } = candidate
  if (!required) {
    return ownGap + OWN_MARK_MARGIN
  }
  if (!mark) {
    return ownGap
  }
  const distance = Math.hypot(other.x - mark.x, other.y - mark.y)
  // A line could not tell them apart either.
  if (distance < SAME_PLACE_DISTANCE) {
    return 0
  }
  // The edges of a mark that covers the middle of another do not tell which one is nearer.
  if (isOver(other, [mark.x, mark.y])) {
    const ownDistance = pointToBox([mark.x, mark.y], box)
    const otherDistance = pointToBox([other.x, other.y], box)
    return otherDistance > ownDistance - VISIBLE_DIFFERENCE ? 0 : Infinity
  }
  // A wide label is as close to the marks beside its own.
  const isTieWon = isAlignedWith(mark, box) && !isAlignedWith(other, box)
  return isTieWon ? ownGap - ROUNDING : ownGap
}

export function isClearOfMarks(placement: Placement): boolean {
  const { candidate, label, box } = placement
  const { offset = DEFAULT_OFFSET, mark, marks = [] } = candidate
  if (label.position === 'C') {
    return true
  }
  // A line tells which mark a label belongs to once it had to move away.
  if (label.callout) {
    const isOffMark = mark ? isFartherThan(mark, box, 0) : offset > 0
    return isOffMark && marks.every(other => isFartherThan(other, box, offset))
  }
  const ownGap = mark?.gapTo(box) ?? offset
  return ownGap > 0 && marks.every(other => isFartherThan(other, box, unlinkedGap(placement, other, ownGap)))
}

export function roomsToAvoid({ candidate, label }: Placement, { rooms }: Obstacles): LabelBox[] {
  const { avoid, markBox } = candidate
  if (label.position === 'C') {
    return rooms.filter(room => room !== markBox)
  }
  return avoid ? [...rooms, ...avoid] : rooms
}

function isLineOverBox({ label: { callout } }: Placement, { boxes }: Obstacles): boolean {
  return callout !== undefined && boxes.some(box => runsInto(callout, box))
}

/** When a line touches the end of a name, it reads as one more letter. Required labels have no room to spare. */
export function lineGapOf({ candidate }: Placement): number {
  return candidate.required ? 0 : LINE_GAP
}

/** What a line may not cross. */
export function lineBoxOf(placement: Placement): LabelBox {
  const gap = lineGapOf(placement)
  return widen(placement.box, gap)
}

export function isUnderLine(placement: Placement, { lines }: Obstacles): boolean {
  const gap = lineGapOf(placement)
  return lines.some(line => crosses(line, placement.box, gap))
}

export function isMarkCrossed(mark: LabelledMark, line: Line): boolean {
  return mark.isCrossedBy(line) || runsThroughMiddle(line, mark)
}

function isLineApart(line: Line, maxLength: number, { lines }: Obstacles): boolean {
  const [[x1, y1], [x2, y2]] = line
  const isShort = Math.hypot(x2 - x1, y2 - y1) <= maxLength
  return isShort && !lines.some(other => areCrossing(line, other))
}

export function isLineClear(placement: Placement, obstacles: Obstacles): boolean {
  const { mark, marks = [], maxCallout } = placement.candidate
  const { callout } = placement.label
  if (!callout) {
    return true
  }
  if (maxCallout !== undefined && !isLineApart(callout, maxCallout, obstacles)) {
    return false
  }
  const others = marks.filter(other => other !== mark)
  return !isLineOverBox(placement, obstacles) && !others.some(other => isMarkCrossed(other, callout))
}

export function isClearOfLines(placement: Placement, obstacles: Obstacles): boolean {
  return !isUnderLine(placement, obstacles) && isLineClear(placement, obstacles)
}

export function isClearOfRooms(placement: Placement, obstacles: Obstacles): boolean {
  const rooms = roomsToAvoid(placement, obstacles)
  const { gap } = placement.candidate
  return !rooms.some(room => overlaps(placement.box, room, gap))
}

export function hasRoom(placement: Placement, bounds: Bounds, obstacles: Obstacles): boolean {
  return isWithin(placement.box, bounds) && isClearOfRooms(placement, obstacles) && isClearOfMarks(placement)
}

export function isClear(placement: Placement, bounds: Bounds, obstacles: Obstacles): boolean {
  const isOpen = isWithin(placement.box, bounds) && isClearOfRooms(placement, obstacles)
  // The marks take the longest to check.
  return isOpen && isClearOfLines(placement, obstacles) && isClearOfMarks(placement)
}

export function neighborGapOf({ candidate }: Placement): number {
  return candidate.required ? NEIGHBOR_GAP : 0
}

export function roomOf(placement: Placement): LabelBox {
  const gap = neighborGapOf(placement)
  return widen(placement.box, gap)
}

export function withPlacements({ boxes, rooms, lines }: Obstacles, placements: Placement[]): Obstacles {
  const placedBoxes = placements.map(lineBoxOf)
  const placedRooms = placements.map(roomOf)
  return {
    boxes: [...boxes, ...placedBoxes],
    rooms: [...rooms, ...placedRooms],
    lines: [...lines, ...calloutsOf(placements)],
  }
}

export function isLineOver({ label: { callout } }: Placement, other: Placement): boolean {
  return callout !== undefined && runsInto(callout, other.box, lineGapOf(other))
}

export function isInTheWay(other: Placement, moved: Placement): boolean {
  const { callout } = other.label
  const isLineCrossed = moved.candidate.maxCallout !== undefined && moved.label.callout && callout && areCrossing(moved.label.callout, callout)
  if (isLineCrossed || overlaps(moved.box, other.box, neighborGapOf(other)) || isLineOver(moved, other)) {
    return true
  }
  return callout !== undefined && crosses(callout, moved.box, lineGapOf(moved))
}

export function isTangled(placement: Placement, others: Placement[], obstacles: Obstacles): boolean {
  const isClearOfMap = isClearOfRooms(placement, obstacles) && isClearOfLines(placement, obstacles)
  return !isClearOfMap || others.some(other => other !== placement && isInTheWay(other, placement))
}
