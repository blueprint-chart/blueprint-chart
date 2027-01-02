import * as d3 from 'd3'
import { isAround, MAX_BLOCKERS } from './label-chains'
import { hasRoom, isClear, isInTheWay, isLineClear, isLineOver, withPlacements } from './label-clearance'
import { placementsOf, TIGHT_DISPLACEMENTS } from './label-positions'
import { findFartherPlacement, findPlacement, placesBeside, type PlacesOf } from './label-search'
import type { Bounds, LabelCandidate, Obstacles, Placement } from './label-types'

/** With more labels around it that cannot move, a label is in a crowd too tight for it to move either. */
const MAX_STUCK = 50

/** Moves a label whose line crosses a box to a clear place, and the one label in the way, if any, to another. A label of a higher priority stays. */
export function untangle(tangled: Placement, placements: Placement[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const others = placements.filter(placement => placement !== tangled)
  for (const moved of placementsOf(tangled.candidate, TIGHT_DISPLACEMENTS)) {
    if (!isClear(moved, bounds, obstacles)) {
      continue
    }
    const blockers = others.filter(other => isInTheWay(other, moved))
    const isOutranked = blockers.some(({ candidate }) => candidate.priority > tangled.candidate.priority)
    if (blockers.length > 1 || isOutranked) {
      continue
    }
    const [blocker] = blockers
    if (!blocker) {
      return placements.map(placement => placement === tangled ? moved : placement)
    }
    const settled = others.filter(other => other !== blocker)
    const taken = withPlacements(obstacles, [...settled, moved])
    const { clear: turned } = findPlacement(blocker.candidate, bounds, taken, TIGHT_DISPLACEMENTS)
    if (turned) {
      const replacements = new Map([[tangled, moved], [blocker, turned]])
      return placements.map(placement => replacements.get(placement) ?? placement)
    }
  }
  return placements
}

/** Writes a label beside its mark, and moves the one label in the way, if any. */
function bringBeside(placement: Placement, others: Placement[], bounds: Bounds, obstacles: Obstacles, placesOf: PlacesOf): Map<Placement, Placement> {
  const places = placesBeside(placement.candidate, bounds, obstacles)
  const crowded = places.map(beside => ({ beside, blockers: others.filter(other => isInTheWay(other, beside)) }))
  const free = crowded.find(({ blockers }) => blockers.length === 0)
  if (free) {
    return new Map([[placement, free.beside]])
  }
  const nearlyFree = crowded.filter(({ blockers }) => blockers.length === 1)
  for (const { beside, blockers: [blocker] } of nearlyFree.slice(0, MAX_BLOCKERS)) {
    const settled = others.filter(other => other !== blocker)
    const taken = withPlacements(obstacles, [...settled, beside])
    const farther = findFartherPlacement(placesOf(blocker.candidate), [...settled, beside])
    const turned = farther ?? placesBeside(blocker.candidate, bounds, taken).at(0)
    if (turned) {
      return new Map([[placement, beside], [blocker, turned]])
    }
  }
  return new Map()
}

/** Moves a label to a clear place, or else the one label its line runs over, or else writes it beside its mark. They stay where they are when there is no room. */
function settle(placement: Placement, others: Placement[], bounds: Bounds, obstacles: Obstacles, placesOf: PlacesOf): Map<Placement, Placement> {
  const places = placesOf(placement.candidate)
  const moved = findFartherPlacement(places, others)
  if (moved) {
    return new Map([[placement, moved]])
  }
  const crossed = others.filter(other => isLineOver(placement, other))
  for (const blocker of crossed.slice(0, MAX_BLOCKERS)) {
    const settled = others.filter(other => other !== blocker)
    const freed = findFartherPlacement(places, settled)
    const turned = freed && findFartherPlacement(placesOf(blocker.candidate), [...settled, freed])
    if (turned) {
      return new Map([[placement, freed], [blocker, turned]])
    }
  }
  const isTangled = !isLineClear(placement, withPlacements(obstacles, others))
  return isTangled ? bringBeside(placement, others, bounds, obstacles, placesOf) : new Map()
}

/** Brings the labels that lost the side their author chose back to it, right beside their mark, where it is free by now. */
export function restoreSides(placements: Placement[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  let restored = placements
  for (const placement of placements) {
    const { candidate, label } = placement
    const { required, positions = ['C'] } = candidate
    if (!required || positions.includes(label.position)) {
      continue
    }
    const others = restored.filter(other => other !== placement)
    const taken = withPlacements(obstacles, others)
    const { clear } = findPlacement(candidate, bounds, taken, [0])
    if (clear) {
      restored = restored.map(other => other === placement ? clear : other)
    }
  }
  return restored
}

export function isInCrowd({ anchor }: LabelCandidate, stuck: LabelCandidate[]): boolean {
  const around = stuck.filter(other => isAround(anchor, other))
  return around.length > MAX_STUCK
}

/** Gives another place to each label that covers something, or whose line does. Those in too tight a crowd stay where they are. */
export function settleLabels(placements: Placement[], bounds: Bounds, obstacles: Obstacles, placesOf: PlacesOf): { settled: Placement[], stuck: LabelCandidate[] } {
  let settled = placements
  const stuck: LabelCandidate[] = []
  // The last ones had the least room to choose from.
  for (const index of d3.range(placements.length).reverse()) {
    const placement = settled[index]
    const { candidate, label } = placement
    // An optional label without a line was only placed where it is clear.
    if (!candidate.required && !label.callout) {
      continue
    }
    if (isInCrowd(candidate, stuck)) {
      continue
    }
    const others = settled.filter(other => other !== placement)
    const taken = withPlacements(obstacles, others)
    if (!isLineClear(placement, taken) || !hasRoom(placement, bounds, taken)) {
      const replacements = settle(placement, others, bounds, obstacles, placesOf)
      settled = settled.map(other => replacements.get(other) ?? other)
      if (replacements.size === 0) {
        stuck.push(candidate)
      }
    }
  }
  return { settled, stuck }
}
