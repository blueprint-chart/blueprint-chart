import { CORE_BASEMAPS, loadBasemap, type BasemapEntry } from './basemaps'
import { exactMatches } from './match'

export interface BasemapSuggestion {
  entry: BasemapEntry
  /** How many labels name one of its regions, typos left out. */
  matched: number
}

const CANDIDATES = CORE_BASEMAPS.filter(({ planar }) => !planar)
/** Up to this share, the labels are more likely something else than places, or places of no basemap. */
const MIN_SHARE = 0.5
/** "No", "In" and "Car" also name countries, and 2016 a county: such labels need more than chance. */
const AMBIGUOUS_LABEL = /^(.{1,3}|\d{4})$/u
const MIN_AMBIGUOUS_SHARE = 0.9
const MIN_AMBIGUOUS_COUNT = 3
/** Ranks and ages, most of which are also codes of US states. Those have a leading zero below 10. */
const SMALL_NUMBER = /^[1-9]?\d$/

function isAmbiguous(label: string): boolean {
  return AMBIGUOUS_LABEL.test(label.trim())
}

function isSmallNumber(label: string): boolean {
  return SMALL_NUMBER.test(label.trim())
}

/** A label that comes back on many rows says no more than once. */
function arePlaces(labels: string[], matches: string[]): boolean {
  const total = new Set(labels).size
  const distinctMatches = [...new Set(matches)]
  const clearMatches = distinctMatches.filter(label => !isAmbiguous(label))
  const hasClearMajority = clearMatches.length > total * MIN_SHARE
  const hasManyMatches = distinctMatches.length >= MIN_AMBIGUOUS_COUNT
  const hasHighShare = distinctMatches.length >= total * MIN_AMBIGUOUS_SHARE
  return hasClearMajority || (hasManyMatches && hasHighShare)
}

async function matchesOn(entry: BasemapEntry, labels: string[]): Promise<string[]> {
  try {
    const { features } = await loadBasemap(entry.id)
    return exactMatches(labels, features)
  }
  catch {
    return []
  }
}

/**
 * The core basemap that matches the most labels, or the first of them when several do.
 * Undefined when the labels are unlikely to be places: no more than half of them match,
 * or they are short enough to match by chance.
 */
export async function suggestBasemap(labels: string[]): Promise<BasemapSuggestion | undefined> {
  if (labels.every(isSmallNumber)) {
    return undefined
  }
  let best: { entry: BasemapEntry, matches: string[] } | undefined
  for (const entry of CANDIDATES) {
    if (best?.matches.length === labels.length) {
      break
    }
    const matches = await matchesOn(entry, labels)
    if (matches.length > (best?.matches.length ?? 0)) {
      best = { entry, matches }
    }
  }
  if (!best || !arePlaces(labels, best.matches)) {
    return undefined
  }
  return { entry: best.entry, matched: best.matches.length }
}
