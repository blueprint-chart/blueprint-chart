import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as d3 from 'd3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAssets, configureMapSources, mapSources, setAssetLoader } from '../asset-store'
import { tileBounds, type TileId } from './tile-math'
import { decodeTile, loadTileSource, tileUrl } from './tile-source'

type Position = [number, number]

const TILE: TileId = { z: 14, x: 8299, y: 5634 }
const FIXTURE_PATH = join(import.meta.dirname, '__fixtures__/14-8299-5634.pbf')
const fixture = new Uint8Array(readFileSync(FIXTURE_PATH)).buffer
/** Everything but lone points runs a little past the tile, so that neighbours join. */
const BUFFER = 128 / 4096
/** Degrees of latitude are not quite even over a tile. */
const TOLERANCE = 1e-3

function positionsOf(feature: GeoJSON.Feature): Position[] {
  const positions: Position[] = []
  const ignore = () => {}
  d3.geoStream(feature, {
    point: (lon, lat) => positions.push([lon, lat]),
    lineStart: ignore,
    lineEnd: ignore,
    polygonStart: ignore,
    polygonEnd: ignore,
  })
  return positions
}

function isWithinTile(feature: GeoJSON.Feature): boolean {
  const [[west, south], [east, north]] = tileBounds(TILE)
  const margin = feature.geometry.type === 'Point' ? 0 : BUFFER + TOLERANCE
  const marginX = (east - west) * margin
  const marginY = (north - south) * margin
  return positionsOf(feature).every(([lon, lat]) => {
    const isAcross = lon >= west - marginX && lon <= east + marginX
    const isDown = lat >= south - marginY && lat <= north + marginY
    return isAcross && isDown
  })
}

describe('decodeTile', () => {
  it('decodes the fixture into lon/lat features by layer', () => {
    const features = decodeTile(fixture, TILE)
    expect(Object.keys(features)).toEqual(expect.arrayContaining(['water', 'transportation', 'building']))
    for (const [layer, list] of Object.entries(features)) {
      const strays = list.filter(feature => !isWithinTile(feature))
      expect(strays, layer).toHaveLength(0)
    }
  })

  it('winds the polygons so that none covers the rest of the world', () => {
    const features = Object.values(decodeTile(fixture, TILE)).flat()
    const polygons = features.filter(({ geometry }) => geometry.type.endsWith('Polygon'))
    const areas = polygons.map(polygon => d3.geoArea(polygon))
    expect(polygons.length).toBeGreaterThan(100)
    expect(Math.max(...areas)).toBeLessThan(1e-3)
  })

  it('cuts long edges, which would otherwise bend away from the edges of a wide tile', () => {
    const { water } = decodeTile(fixture, { z: 2, x: 2, y: 1 })
    const rings = water.flatMap(({ geometry }) => geometry.type === 'Polygon' ? geometry.coordinates : [])
    const steps = rings.flatMap(ring => d3.pairs(ring).map(([[a], [b]]) => Math.abs(b - a)))
    expect(steps.length).toBeGreaterThan(0)
    expect(Math.max(...steps)).toBeLessThanOrEqual(1 + TOLERANCE)
  })

  it('reads an empty tile', () => {
    expect(decodeTile(new ArrayBuffer(0), TILE)).toEqual({})
  })

  it.each([0.1, 0.35, 0.5, 0.77, 0.999])('a buffer truncated at %s throws a readable error, not a RangeError deep in the decoder', (ratio) => {
    const length = Math.floor(fixture.byteLength * ratio)
    const truncated = fixture.slice(0, length)
    expect(() => decodeTile(truncated, TILE)).toThrow('Could not read tile 14/8299/5634')
  })
})

describe('tile source', () => {
  const defaults = mapSources()

  beforeEach(() => {
    clearAssets()
  })

  afterEach(() => {
    setAssetLoader(null)
    configureMapSources(defaults)
  })

  it('reads the URL of a tile from the TileJSON', async () => {
    const loader = vi.fn(async () => ({ tiles: ['https://x/{z}/{x}/{y}.pbf'] }))
    setAssetLoader(loader)
    expect(tileUrl(TILE)).toBeUndefined()
    await loadTileSource()
    expect(loader).toHaveBeenCalledWith('https://tiles.openfreemap.org/planet')
    expect(tileUrl(TILE)).toBe('https://x/14/8299/5634.pbf')
  })

  it('follows the configured server', async () => {
    const loader = vi.fn(async () => ({ tiles: ['https://y/{z}/{x}/{y}'] }))
    setAssetLoader(loader)
    configureMapSources({ tileJsonUrl: 'https://y/tiles.json' })
    await loadTileSource()
    expect(loader).toHaveBeenCalledWith('https://y/tiles.json')
    expect(tileUrl(TILE)).toBe('https://y/14/8299/5634')
  })

  it.each([null, {}, { tiles: [] }, { tiles: [3] }])('has no tile URL when the TileJSON is %j', async (tileJson) => {
    setAssetLoader(async () => tileJson)
    await loadTileSource()
    expect(tileUrl(TILE)).toBeUndefined()
  })
})
