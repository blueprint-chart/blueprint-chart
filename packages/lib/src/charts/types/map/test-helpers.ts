import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as d3 from 'd3'
import { vi } from 'vitest'
import { settleAssets } from '../../../render/assets'
import { getSceneTransition } from '../../../transitions'
import type { ChartOptions } from '../../types'
import type { RegionFeature } from './basemaps'
import { readMapConfig } from './config'
import type { MapContext } from './context'

type Point = [number, number]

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
export const TILE_FIXTURE = new Uint8Array(readFileSync(TILE_PATH))

const tileBuffers = new Map<string, ArrayBuffer>()
/** Never goes back: a transition left unfinished by one test would hold up those of the next. */
let clockTime = 0

/** The map decodes each buffer once: with one for each URL, the tests of a file share the decoded tiles. */
export function answerTileFixture(url: string): Response {
  const buffer = tileBuffers.get(url) ?? TILE_FIXTURE.slice().buffer
  tileBuffers.set(url, buffer)
  return { ok: true, arrayBuffer: async () => buffer } as Response
}

/** Answers every tile with the same one. */
export function stubTileServer(): void {
  vi.stubGlobal('fetch', async (url: string) => {
    return url.endsWith('.pbf') ? answerTileFixture(url) : new Response(TILE_JSON)
  })
}

export function goOffline(): void {
  vi.stubGlobal('fetch', async () => {
    throw new Error('offline')
  })
}

/** Clockwise from its top left corner. */
export function squareRing(x: number, y: number, size: number): Point[] {
  const right = x + size
  const bottom = y + size
  return [[x, y], [right, y], [right, bottom], [x, bottom], [x, y]]
}

/** The other way around: d3 only takes a hole out of an area when its ring turns against the outer one. */
export function holeRing(x: number, y: number, size: number): Point[] {
  return squareRing(x, y, size).reverse()
}

/** With one polygon for each list of rings. */
export function regionOf(id: string, ...polygons: Point[][][]): RegionFeature {
  const [coordinates] = polygons
  const isSingle = polygons.length === 1
  const geometry: GeoJSON.Geometry = isSingle ? { type: 'Polygon', coordinates } : { type: 'MultiPolygon', coordinates: polygons }
  return { type: 'Feature', properties: { id, name: id }, geometry }
}

/** A map whose regions are drawn at their own coordinates, in pixels, so that a test knows where everything goes. */
export function flatContext(features: RegionFeature[], options: ChartOptions = {}, overrides: Partial<MapContext> = {}): MapContext {
  const svg = d3.create<SVGSVGElement>('svg:svg')
  const appendGroup = () => svg.append('g').node()!
  const projection = d3.geoIdentity()
  const context = {
    svg: svg.node()!,
    plane: appendGroup(),
    overlay: appendGroup(),
    legend: appendGroup(),
    width: 200,
    height: 100,
    noticeHeight: 0,
    projection,
    path: d3.geoPath(projection),
    project: (point: Point) => point,
    readerTransform: d3.zoomIdentity,
    basemap: { entry: {}, features },
    data: { labels: [], values: [] },
    config: readMapConfig(options),
    options,
    ...overrides,
  }
  return context as unknown as MapContext
}

/** Waits for the map to be drawn with everything it asked for. */
export async function settleMap(container: HTMLElement): Promise<void> {
  let wasPending = true
  while (wasPending) {
    wasPending = await settleAssets(container)
    await Promise.resolve()
  }
}

/** How long the scene change under way lasts. Zero without one. */
export function sceneChangeMs(container: HTMLElement): number {
  const { activeTransition } = getSceneTransition(container)
  return activeTransition?.duration() ?? 0
}

/**
 * Drives the d3 transitions by hand: d3 reads the time of each frame from `performance`.
 * Starts on a whole millisecond, since sums of fractions can stop just short of the end.
 */
export function controlClock(): (ms: number) => Promise<void> {
  const now = Math.ceil(performance.now())
  clockTime = Math.max(now, clockTime)
  vi.spyOn(performance, 'now').mockImplementation(() => clockTime)
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
  return async (ms) => {
    await nextFrame()
    clockTime += ms
    await nextFrame()
    await nextFrame()
  }
}
