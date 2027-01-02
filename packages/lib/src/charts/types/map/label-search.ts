import * as d3 from 'd3'
import { isClearOfLines, isClearOfMarks, isClearOfRooms, isFartherThan, isInTheWay, isUnderLine, NEIGHBOR_GAP, roomsToAvoid } from './label-clearance'
import { crosses, isWithin, overlapArea, overlaps } from './label-geometry'
import { CALLOUT_GAP, DEFAULT_OFFSET, DISPLACEMENTS, FAR_DISPLACEMENTS, HALFWAY_POSITIONS, placementsOf, POSITIONS_AROUND, slideInside } from './label-positions'
import type { Bounds, LabelBox, LabelCandidate, Line, Obstacles, Placement, Point } from './label-types'

/** Where a label can go before the other labels are placed. */
export interface Places {
  /** Clear of everything, those without a line last. */
  clear: Placement[]
  /** With room, even when their line crosses something. */
  roomy: Placement[]
  /** Holds all the places and their lines. */
  area: LabelBox
}

export type PlacesOf = (candidate: LabelCandidate) => Places
/** How far from its mark a label may be without a line. */
const MAX_UNLINKED_GAP = 16

/** The first place with room where no line crosses a box. Otherwise the first place with room, as `crossing`. */
export function findPlacement(candidate: LabelCandidate, bounds: Bounds, obstacles: Obstacles, displacements = DISPLACEMENTS): { clear?: Placement, crossing?: Placement } {
  let crossing: Placement | undefined
  for (const placement of placementsOf(candidate, displacements)) {
    if (!isWithin(placement.box, bounds) || !isClearOfRooms(placement, obstacles)) {
      continue
    }
    const isUncrossed = isClearOfLines(placement, obstacles)
    const isUseful = isUncrossed || (!crossing && candidate.maxCallout === undefined)
    if (!isUseful || !isClearOfMarks(placement)) {
      continue
    }
    if (isUncrossed) {
      return { clear: placement }
    }
    crossing = placement
  }
  return { crossing }
}

/** The position of the author first, then any other. Covers as little as possible when there is no room left. */
export function findRequiredPlacement(candidate: LabelCandidate, bounds: Bounds, obstacles: Obstacles): Placement | undefined {
  const preferred = [...placementsOf(candidate)]
  const isAnySide = candidate.positions === POSITIONS_AROUND
  const others = isAnySide ? preferred : [...placementsOf(candidate, DISPLACEMENTS, POSITIONS_AROUND)]
  const slide = (placement: Placement) => slideInside(placement, bounds)
  const slidPreferred = preferred.map(slide)
  const slidOthers = isAnySide ? [] : others.map(slide)
  const inside = [...slidPreferred, ...others, ...slidOthers].filter(({ box }) => isWithin(box, bounds))
  const uncovered = inside.filter(placement => isClearOfRooms(placement, obstacles))
  const attributed = uncovered.filter(isClearOfMarks)
  const roomy = attributed.length > 0 ? attributed : uncovered
  const clear = roomy.find(placement => isClearOfLines(placement, obstacles))
  const coveredBy = (placement: Placement) => {
    const rooms = roomsToAvoid(placement, obstacles)
    return d3.sum(rooms, room => overlapArea(placement.box, room))
  }
  return clear ?? roomy[0] ?? d3.least([...slidPreferred, ...slidOthers], coveredBy)
}

/** Without its line, a label has to stay close to its mark, and nearer to it than to any other. */
function unlink({ candidate, label, box }: Placement): Placement | undefined {
  const { mark, alwaysCallout } = candidate
  const isBeside = mark !== undefined && !isFartherThan(mark, box, MAX_UNLINKED_GAP)
  if (!isBeside || alwaysCallout) {
    return undefined
  }
  const unlinked = { candidate, label: { ...label, callout: undefined }, box }
  return isClearOfMarks(unlinked) ? unlinked : undefined
}

/** Holds the anchor, every place and the line to each. */
export function areaOf([x, y]: Point, placements: Placement[]): LabelBox {
  const boxes = placements.map(({ box }) => box)
  const left = d3.min(boxes, box => box.x) ?? x
  const top = d3.min(boxes, box => box.y) ?? y
  const right = d3.max(boxes, box => box.x + box.width) ?? x
  const bottom = d3.max(boxes, box => box.y + box.height) ?? y
  const start: Point = [Math.min(left, x) - CALLOUT_GAP, Math.min(top, y) - CALLOUT_GAP]
  const end: Point = [Math.max(right, x) + CALLOUT_GAP, Math.max(bottom, y) + CALLOUT_GAP]
  return { x: start[0], y: start[1], width: end[0] - start[0], height: end[1] - start[1] }
}

export function obstaclesWithin(area: LabelBox, { boxes, rooms, lines }: Obstacles): Obstacles {
  const isInside = (box: LabelBox) => overlaps(box, area)
  const isAcross = (line: Line) => crosses(line, area)
  return { boxes: boxes.filter(isInside), rooms: rooms.filter(isInside), lines: lines.filter(isAcross) }
}

export function isNear(placement: Placement, area: LabelBox): boolean {
  const { callout } = placement.label
  return overlaps(area, placement.box, NEIGHBOR_GAP) || (callout !== undefined && crosses(callout, area))
}

/** The places of a label, near and far, that nothing drawn before the labels takes. */
function fartherPlaces(candidate: LabelCandidate, bounds: Bounds, obstacles: Obstacles): Places {
  const { required, positions = ['C'] } = candidate
  const usual = required ? POSITIONS_AROUND : positions
  // An optional label held to one side stays there.
  const allPositions = usual.length > 1 ? [...usual, ...HALFWAY_POSITIONS] : usual
  const placed = [...placementsOf(candidate, FAR_DISPLACEMENTS, allPositions)]
  const inside = placed.map(placement => slideInside(placement, bounds))
  // Spares each of the many places a check against the whole map.
  const area = areaOf(candidate.anchor, inside)
  const nearby = obstaclesWithin(area, obstacles)
  const roomy = inside.filter(placement => isClearOfRooms(placement, nearby))
  const linked = roomy.filter(placement => isClearOfLines(placement, nearby) && isClearOfMarks(placement))
  const isPreferred = ({ label }: Placement) => positions.includes(label.position)
  const byPreference = d3.sort(roomy, placement => isPreferred(placement) ? 0 : 1)
  const unlinked = byPreference.map(unlink).filter(placement => placement !== undefined)
  const beside = unlinked.filter(placement => isClearOfLines(placement, nearby))
  return { clear: [...linked, ...beside], roomy, area }
}

/** Searches each label once, however many times it is moved. */
export function searchPlaces(bounds: Bounds, obstacles: Obstacles): PlacesOf {
  const known = new Map<LabelCandidate, Places>()
  return (candidate) => {
    const places = known.get(candidate) ?? fartherPlaces(candidate, bounds, obstacles)
    known.set(candidate, places)
    return places
  }
}

export function findFartherPlacement({ clear, area }: Places, others: Placement[]): Placement | undefined {
  const near = others.filter(other => isNear(other, area))
  return clear.find(place => !near.some(other => isInTheWay(other, place)))
}

/** How much nearer to its own mark than to any other the label is. */
function ownMarkMargin({ candidate, box }: Placement): number {
  const { offset = DEFAULT_OFFSET, mark, marks = [] } = candidate
  const others = marks.filter(other => other !== mark)
  const nearestGap = d3.min(others, other => other.gapTo(box)) ?? Infinity
  const ownGap = mark?.gapTo(box) ?? offset
  return nearestGap - ownGap
}

/** Right beside its mark without a line, even when another mark is as near or nearer. An optional label is left out instead. */
export function placesBeside(candidate: LabelCandidate, bounds: Bounds, obstacles: Obstacles): Placement[] {
  if (!candidate.required) {
    return []
  }
  const isOpen = (placement: Placement) => {
    const isInside = isWithin(placement.box, bounds)
    return isInside && isClearOfRooms(placement, obstacles) && !isUnderLine(placement, obstacles)
  }
  const open = [...placementsOf(candidate, [0])].filter(isOpen)
  return d3.sort(open, placement => -ownMarkMargin(placement))
}
