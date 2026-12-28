import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { vi } from 'vitest'
import { settleAssets } from '../../../render/assets'

export const MAP_SAMPLE_IDS = [
  'world-life-expectancy',
  'us-county-unemployment',
  'earthquakes-symbols',
  'paris-locator',
  'europe-combined',
  'sahel-story',
]

const TILE_JSON = '{"tiles":["https://tiles.test/{z}/{x}/{y}.pbf"]}'
const TILE_PATH = join(import.meta.dirname, 'tiles/__fixtures__/14-8299-5634.pbf')

/** Answers every tile with the same one. */
export function stubTileServer(): void {
  const tile = readFileSync(TILE_PATH)
  vi.stubGlobal('fetch', async (url: string) => new Response(url.endsWith('.pbf') ? tile : TILE_JSON))
}

export function goOffline(): void {
  vi.stubGlobal('fetch', async () => {
    throw new Error('offline')
  })
}

/** Waits for the map to be drawn with everything it asked for. */
export async function settleMap(container: HTMLElement): Promise<void> {
  let wasPending = true
  while (wasPending) {
    wasPending = await settleAssets(container)
    await Promise.resolve()
  }
}

/**
 * Drives the d3 transitions by hand: d3 reads the time of each frame from `performance`.
 * Starts on a whole millisecond, since sums of fractions can stop just short of the end.
 */
export function controlClock(): (ms: number) => Promise<void> {
  let time = Math.ceil(performance.now())
  vi.spyOn(performance, 'now').mockImplementation(() => time)
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
  return async (ms) => {
    await nextFrame()
    time += ms
    await nextFrame()
    await nextFrame()
  }
}
