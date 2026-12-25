import { describe, expect, it } from 'vitest'
import { coveringTiles, tileBounds, tileZoom, type LonLatBounds, type TileId } from './tile-math'

const WORLD: LonLatBounds = [[-180, -85], [180, 85]]

function scaleOf(webZoom: number): number {
  return 256 * 2 ** webZoom / (2 * Math.PI)
}

function columnsOf(tiles: TileId[]): number[] {
  const columns = new Set(tiles.map(({ x }) => x))
  return [...columns]
}

describe('tileZoom', () => {
  it('zoom follows the projection scale', () => {
    // 512 px tiles: z = web zoom - 1
    expect(tileZoom(scaleOf(12))).toBe(11)
  })

  it('stays within the zooms the tiles exist for', () => {
    expect(tileZoom(scaleOf(0))).toBe(0)
    expect(tileZoom(scaleOf(20))).toBe(14)
    expect(tileZoom(scaleOf(20), 10)).toBe(10)
  })
})

describe('coveringTiles', () => {
  it('covers the bounds and caps the tile count', () => {
    const paris: LonLatBounds = [[2.2, 48.8], [2.5, 48.9]]
    expect(coveringTiles(paris, 14).length).toBeLessThanOrEqual(24)
    expect(coveringTiles(WORLD, 14).length).toBeLessThanOrEqual(24)
    expect(coveringTiles(paris, 14, 1)).toHaveLength(1)
  })

  it('keeps the zoom asked for when the tiles fit', () => {
    expect(coveringTiles([[2.33, 48.865], [2.34, 48.87]], 14)).toEqual([{ z: 14, x: 8298, y: 5635 }])
  })

  it('lists each tile of the world once', () => {
    const tiles = coveringTiles(WORLD, 1)
    expect(tiles).toHaveLength(4)
    expect(new Set(tiles.map(tile => JSON.stringify(tile))).size).toBe(4)
  })

  it('handles bounds across the antimeridian', () => {
    const tiles = coveringTiles([[170, -20], [-170, -10]], 5)
    expect(columnsOf(tiles)).toEqual([31, 0])
  })

  it('stops at the antimeridian and at the last row', () => {
    const tiles = coveringTiles([[170, -90], [180, -80]], 4)
    expect(tiles).toEqual([{ z: 4, x: 15, y: 14 }, { z: 4, x: 15, y: 15 }])
  })
})

describe('tileBounds', () => {
  it('returns the corners of a tile', () => {
    const [[west, south], [east, north]] = tileBounds({ z: 1, x: 1, y: 0 })
    expect(west).toBe(0)
    expect(south).toBeCloseTo(0)
    expect(east).toBe(180)
    expect(north).toBeCloseTo(85.0511, 4)
  })
})
