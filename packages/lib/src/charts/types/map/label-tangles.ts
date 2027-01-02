import * as d3 from 'd3'
import { isClearOfMarks, isLineOver, isMarkCrossed, isTangled, lineGapOf, neighborGapOf, roomsToAvoid } from './label-clearance'
import { crosses, overlapArea, overlaps, runsInto } from './label-geometry'
import { areaOf, findFartherPlacement, isNear, obstaclesWithin, type Places, type PlacesOf } from './label-search'
import type { Obstacles, Placement } from './label-types'

/** Two names over each other are worse than any number of crossings. */
export const NAME_WEIGHT = 1000
/** How many square pixels of a mark a label covers before it is worse than one more crossing. */
const AREA_PER_CROSSING = 40

/** How much a label and its line are in the way of what the map already shows. */
function countMapTangles(placement: Placement, obstacles: Obstacles): number {
  const { candidate: { mark, marks = [], markBox }, label: { callout, position }, box } = placement
  const covered = roomsToAvoid(placement, obstacles).filter(room => overlaps(box, room))
  const ownBox = position === 'C' ? markBox : undefined
  const coveredArea = d3.sum(covered, room => room === ownBox ? 0 : overlapArea(box, room))
  const gap = lineGapOf(placement)
  const linesOver = obstacles.lines.filter(line => crosses(line, box, gap))
  const boxCount = coveredArea / AREA_PER_CROSSING + covered.length + linesOver.length
  if (!callout) {
    return boxCount
  }
  const crossedBoxes = obstacles.boxes.filter(other => runsInto(callout, other))
  const crossedMarks = marks.filter(other => other !== mark && isMarkCrossed(other, callout))
  return boxCount + crossedBoxes.length + crossedMarks.length
}

/** How much two labels and their lines are in the way of each other. */
function countTanglesBetween(a: Placement, b: Placement): number {
  const nameCount = overlaps(a.box, b.box) ? NAME_WEIGHT : 0
  const others = [overlaps(a.box, b.box, neighborGapOf(b)), isLineOver(a, b), isLineOver(b, a)]
  return nameCount + others.filter(Boolean).length
}

function countTangles(placement: Placement, others: Placement[], obstacles: Obstacles): number {
  const mapCount = countMapTangles(placement, obstacles)
  return mapCount + d3.sum(others, other => countTanglesBetween(placement, other))
}

/** Where the label is in the way of the fewest others. */
function leastTangled(placement: Placement, others: Placement[], obstacles: Obstacles, { roomy }: Places): Placement {
  const places = [placement, ...roomy]
  // The label can be farther than the places it was not found at.
  const area = areaOf(placement.candidate.anchor, places)
  const nearby = obstaclesWithin(area, obstacles)
  const near = others.filter(other => isNear(other, area))
  const byTangles = d3.sort(places, place => countTangles(place, near, nearby))
  // The marks take the longest to check.
  return byTangles.find(place => place === placement || isClearOfMarks(place))!
}

/** Moves the labels that no chain could clear to where they are in the way of the fewest others. */
export function easeTangles(placements: Placement[], obstacles: Obstacles, placesOf: PlacesOf): Placement[] {
  return placements.reduce((arranged, placement) => {
    const others = arranged.filter(other => other !== placement)
    if (!isTangled(placement, others, obstacles)) {
      return arranged
    }
    const eased = leastTangled(placement, others, obstacles, placesOf(placement.candidate))
    return eased === placement ? arranged : [...others, eased]
  }, placements)
}

function isOverName({ label: { callout }, box }: Placement, other: Placement): boolean {
  return overlaps(box, other.box) || (callout !== undefined && runsInto(callout, other.box))
}

/** Moves the optional labels tangled with one of a higher priority, or else leaves them out. */
export function leaveOutTangled(placements: Placement[], placesOf: PlacesOf): Placement[] {
  return placements.reduce((arranged, placement) => {
    const index = arranged.indexOf(placement)
    const above = arranged.slice(0, index)
    const isTangledAbove = above.some(other => isOverName(placement, other) || isOverName(other, placement))
    if (placement.candidate.required || !isTangledAbove) {
      return arranged
    }
    const below = arranged.slice(index + 1)
    const places = placesOf(placement.candidate)
    const moved = findFartherPlacement(places, [...above, ...below]) ?? findFartherPlacement(places, above)
    return moved ? [...above, moved, ...below] : [...above, ...below]
  }, placements)
}

/** How many labels are in the way of something. */
export function countTangled(placements: Placement[], obstacles: Obstacles): number {
  const tangled = placements.filter(placement => isTangled(placement, placements, obstacles))
  return tangled.length
}

/** Counts two labels in the way of each other once. */
export function countAllTangles(placements: Placement[], obstacles: Obstacles): number {
  return d3.sum(placements, (placement, index) => countTangles(placement, placements.slice(0, index), obstacles))
}
