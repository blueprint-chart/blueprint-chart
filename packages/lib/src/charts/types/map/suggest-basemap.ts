import { CORE_BASEMAPS, loadBasemap, type BasemapEntry } from './basemaps'
import { countExactMatches } from './match'

export interface BasemapSuggestion {
  entry: BasemapEntry
  /** How many labels name one of its regions, typos left out. */
  matched: number
}

const CANDIDATES = CORE_BASEMAPS.filter(({ planar }) => !planar)
/** Below this share, the labels are more likely something else than places, or places of no basemap. */
const MIN_SHARE = 0.5

async function countOn(entry: BasemapEntry, labels: string[]): Promise<number> {
  try {
    const { features } = await loadBasemap(entry.id)
    return countExactMatches(labels, features)
  }
  catch {
    return 0
  }
}

/**
 * The core basemap that matches the most labels, or the first of them when several do.
 * Undefined when none matches at least half of the labels.
 */
export async function suggestBasemap(labels: string[]): Promise<BasemapSuggestion | undefined> {
  let best: BasemapSuggestion | undefined
  for (const entry of CANDIDATES) {
    if (best?.matched === labels.length) {
      break
    }
    const matched = await countOn(entry, labels)
    if (matched > (best?.matched ?? 0)) {
      best = { entry, matched }
    }
  }
  const isLikely = best !== undefined && best.matched >= labels.length * MIN_SHARE
  return isLikely ? best : undefined
}
