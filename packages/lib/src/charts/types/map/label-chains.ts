import * as d3 from 'd3'
import { isClearOfRooms, isInTheWay, isLineClear, withPlacements } from './label-clearance'
import { findFartherPlacement, isNear, type PlacesOf } from './label-search'
import { easeTangles } from './label-tangles'
import type { LabelCandidate, Obstacles, Placement, Point } from './label-types'

/** A search for a clear place for one label. */
interface Attempt {
  candidate: LabelCandidate
  moveCount: number
  isPlaced: boolean
}

interface Search {
  placesOf: PlacesOf
  /** How many more places can be freed for the label at hand. */
  movesLeft: number
  attempts: Attempt[]
}

/** How many of the labels in the way of another are asked to make way for it, each in turn. */
export const MAX_BLOCKERS = 2
/** How many labels make way one after the other. */
const MAX_CHAIN = 2
/** How many of its places a label tries to have freed. */
const MAX_PLACES_TO_FREE = 8
/** How many places are freed around a label, for the search to end soon on any map. */
const MAX_MOVES = 400
/** How far around a label the others share its crowd. */
const CROWD_RADIUS = 100
/** After this many labels in a row that no chain of moves could place, those left out around them stay out. */
const MAX_FAILURES = 10
/** The same for the whole map, in a row or not, for many crowds not to make the search long. */
const MAX_ALL_FAILURES = 40

export function searchWith(placesOf: PlacesOf): Search {
  return { placesOf, movesLeft: MAX_MOVES, attempts: [] }
}

/** The labels to move for this place to be free, or nothing when there are too many. */
function fewBlockers(place: Placement, others: Placement[]): Placement[] | undefined {
  const blockers: Placement[] = []
  for (const other of others) {
    if (isInTheWay(other, place)) {
      blockers.push(other)
    }
    if (blockers.length > MAX_BLOCKERS) {
      return undefined
    }
  }
  return blockers
}

/** Places a label where nothing is in its way, once the labels that are have moved in turn. */
function makeRoom(candidate: LabelCandidate, others: Placement[], search: Search, depth: number): Placement[] | undefined {
  const places = search.placesOf(candidate)
  const free = findFartherPlacement(places, others)
  if (free) {
    return [...others, free]
  }
  if (depth === 0) {
    return undefined
  }
  const near = others.filter(other => isNear(other, places.area))
  const movable = places.clear.flatMap((place) => {
    const blockers = fewBlockers(place, near)
    return blockers ? [{ place, blockers }] : []
  })
  const byBlockers = d3.sort(movable, ({ blockers }) => blockers.length)
  for (const { place, blockers } of byBlockers.slice(0, MAX_PLACES_TO_FREE)) {
    if (search.movesLeft <= 0) {
      return undefined
    }
    search.movesLeft -= 1
    const settled = others.filter(other => !blockers.includes(other))
    const arranged = blockers.reduce<Placement[] | undefined>((placed, blocker) => {
      return placed && makeRoom(blocker.candidate, placed, search, depth - 1)
    }, [...settled, place])
    if (arranged?.includes(place)) {
      return arranged
    }
  }
  return undefined
}

export function isAround([x, y]: Point, { anchor }: LabelCandidate): boolean {
  return Math.hypot(anchor[0] - x, anchor[1] - y) <= CROWD_RADIUS
}

/** The required labels are drawn in any case, so they all share their moves. */
function attemptsAround({ required, anchor }: LabelCandidate, attempts: Attempt[]): Attempt[] {
  return required ? attempts : attempts.filter(({ candidate }) => isAround(anchor, candidate))
}

function isHopeless(around: Attempt[], attempts: Attempt[]): boolean {
  const latest = around.slice(-MAX_FAILURES)
  const isFailing = latest.length === MAX_FAILURES && latest.every(({ isPlaced }) => !isPlaced)
  const failures = attempts.filter(({ isPlaced }) => !isPlaced)
  return isFailing || failures.length >= MAX_ALL_FAILURES
}

/** Clears the way of each label it can, and finds room for those left out. A crowd only uses up the moves of the labels around it. */
export function untangleInChains(candidates: LabelCandidate[], placements: Placement[], obstacles: Obstacles, search: Search): Placement[] {
  return candidates.reduce((arranged, candidate) => {
    const placement = arranged.find(other => other.candidate === candidate)
    const others = arranged.filter(other => other !== placement)
    const taken = withPlacements(obstacles, others)
    // A line over a label is moved, rather than the label under it.
    const isClear = placement && isClearOfRooms(placement, taken) && isLineClear(placement, taken)
    // A label held to one place stays there, or is left out.
    const isHeld = !placement && !candidate.mark
    if (isClear || isHeld) {
      return arranged
    }
    const around = attemptsAround(candidate, search.attempts)
    const spent = d3.sum(around, ({ moveCount }) => moveCount)
    const movesLeft = Math.max(0, MAX_MOVES - spent)
    if (!placement && (movesLeft === 0 || isHopeless(around, search.attempts))) {
      return arranged
    }
    search.movesLeft = movesLeft
    const freed = makeRoom(candidate, others, search, MAX_CHAIN)
    const moveCount = movesLeft - search.movesLeft
    search.attempts.push({ candidate, moveCount, isPlaced: freed !== undefined })
    return freed ?? arranged
  }, placements)
}

/** Frees what it can, eases the rest, then tries again with the room that made. */
export function clearTangles(candidates: LabelCandidate[], placements: Placement[], obstacles: Obstacles, placesOf: PlacesOf): Placement[] {
  const search = searchWith(placesOf)
  const freed = untangleInChains(candidates, placements, obstacles, search)
  const eased = easeTangles(freed, obstacles, placesOf)
  return eased === freed ? freed : untangleInChains(candidates, eased, obstacles, search)
}
