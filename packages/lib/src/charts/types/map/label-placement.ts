import * as d3 from 'd3'
import { clearTangles, searchWith, untangleInChains } from './label-chains'
import { calloutsOf, lineBoxOf, marksInReach, roomOf, withPlacements } from './label-clearance'
import { shorten } from './label-positions'
import { findPlacement, findRequiredPlacement, placesBeside, searchPlaces } from './label-search'
import { isInCrowd, restoreSides, settleLabels, untangle } from './label-settling'
import { countAllTangles, countTangled, easeTangles, leaveOutTangled, NAME_WEIGHT } from './label-tangles'
import type { Bounds, LabelBox, LabelCandidate, Obstacles, PlacedLabel, Placement } from './label-types'

/** With more tangled labels than this, a second search is too long. */
const MAX_TANGLED = 25

/** Places each label in turn, then moves those whose line crosses a box. */
function arrangeInTurn(candidates: LabelCandidate[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const placements: Placement[] = []
  const tangled: Placement[] = []
  const taken = withPlacements(obstacles, [])
  for (const candidate of candidates) {
    const { clear, crossing } = findPlacement(candidate, bounds, taken)
    const [beside] = crossing ? placesBeside(candidate, bounds, taken) : []
    const found = clear ?? beside ?? crossing
    const placement = !found && candidate.required ? findRequiredPlacement(candidate, bounds, taken) : found
    if (crossing && !beside) {
      tangled.push(crossing)
    }
    if (placement) {
      placements.push(placement)
      taken.boxes.push(lineBoxOf(placement))
      taken.rooms.push(roomOf(placement))
      taken.lines.push(...calloutsOf([placement]))
    }
  }
  return tangled.reduce((arranged, placement) => {
    // An earlier turn may have moved it already.
    return arranged.includes(placement) ? untangle(placement, arranged, bounds, obstacles) : arranged
  }, placements)
}

/** The same, even where a label is nearer to the mark of another. */
function arrangeAnywhere(candidates: LabelCandidate[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const originals = new Map(candidates.map(candidate => [{ ...candidate, mark: undefined, marks: [] }, candidate]))
  const placements = arrangeInTurn([...originals.keys()], bounds, obstacles)
  return placements.map(placement => ({ ...placement, candidate: originals.get(placement.candidate)! }))
}

export function arrangeLabels(candidates: LabelCandidate[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const byPriority = d3.sort(candidates, candidate => -candidate.priority)
  const fitted = byPriority.map((candidate): LabelCandidate => {
    const shortened = candidate.required ? shorten(candidate, bounds.width) : candidate
    return { ...shortened, marks: marksInReach(shortened) }
  })
  const placesOf = searchPlaces(bounds, obstacles)
  const inDrawingOrder = (placements: Placement[]) => d3.sort(placements, ({ candidate }) => fitted.indexOf(candidate))
  const inTurn = arrangeInTurn(fitted, bounds, obstacles)
  const { settled, stuck } = settleLabels(inTurn, bounds, obstacles, placesOf)
  const isAllRequired = fitted.every(({ required }) => required)
  const movable = fitted.filter(candidate => !isInCrowd(candidate, stuck))
  if (movable.length < fitted.length && isAllRequired) {
    const freed = untangleInChains(movable, settled, obstacles, searchWith(placesOf))
    return inDrawingOrder(freed)
  }
  const arranged = restoreSides(settled, bounds, obstacles)
  const tangledCount = countTangled(arranged, obstacles)
  const missingCount = fitted.length - arranged.length
  if (tangledCount + missingCount === 0) {
    return arranged
  }
  // An optional label is left out rather than written nearer to the mark of another.
  if (tangledCount === 0 || !isAllRequired) {
    const eased = easeTangles(arranged, obstacles, placesOf)
    const kept = leaveOutTangled(inDrawingOrder(eased), placesOf)
    const refilled = untangleInChains(fitted, kept, obstacles, searchWith(placesOf))
    return inDrawingOrder(refilled)
  }
  const anywhere = arrangeAnywhere(fitted, bounds, obstacles)
  if (countTangled(anywhere, obstacles) === 0) {
    return anywhere
  }
  const countAll = (placements: Placement[]) => countAllTangles(placements, obstacles)
  const [best, second] = d3.sort([arranged, anywhere], countAll)
  const cleared = clearTangles(fitted, best, obstacles, placesOf)
  if (countAll(cleared) < NAME_WEIGHT || tangledCount > MAX_TANGLED) {
    return inDrawingOrder(cleared)
  }
  // Two names still cover each other.
  const secondCleared = clearTangles(fitted, second, obstacles, placesOf)
  const clearest = d3.least([cleared, secondCleared], countAll)!
  return inDrawingOrder(clearest)
}

/** Greedy placement, highest priority first. A label that fits nowhere is dropped. `obstacles` are boxes labels must avoid. */
export function placeLabels(candidates: LabelCandidate[], bounds: Bounds, obstacles: LabelBox[] = []): PlacedLabel[] {
  const placements = arrangeLabels(candidates, bounds, { boxes: obstacles, rooms: obstacles, lines: [] })
  return placements.map(({ label }) => label)
}
