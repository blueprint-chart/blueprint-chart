import * as d3 from 'd3'
import { describe, expect, it, vi } from 'vitest'
import type { RegionFeature } from './basemaps'
import { withoutDistantParts } from './distant-parts'

/** A spy would run out of memory, as it keeps the arguments of every call. */
const measured = vi.hoisted(() => ({ count: 0 }))

vi.mock('d3', async (importOriginal) => {
  const original = await importOriginal<typeof d3>()
  const geoDistance: typeof d3.geoDistance = (from, to) => {
    measured.count += 1
    return original.geoDistance(from, to)
  }
  return { ...original, geoDistance }
})

/** A square around a place, in degrees. */
function square(lon: number, lat: number, size: number): GeoJSON.Position[][] {
  const [west, east] = [lon - size / 2, lon + size / 2]
  const [south, north] = [lat - size / 2, lat + size / 2]
  return [[[west, south], [west, north], [east, north], [east, south], [west, south]]]
}

function region(coordinates: GeoJSON.Position[][][]): RegionFeature {
  return { type: 'Feature', properties: { id: 'A', name: 'A' }, geometry: { type: 'MultiPolygon', coordinates } }
}

describe('withoutDistantParts', () => {
  const mainland = square(0, 0, 4)

  it('leaves out the small parts far from the others', () => {
    const island = square(4, 0, 1)
    const overseas = square(60, 0, 1)
    const { geometry, properties } = withoutDistantParts(region([overseas, mainland, island]))
    expect(geometry).toEqual({ type: 'MultiPolygon', coordinates: [mainland, island] })
    expect(properties.id).toBe('A')
  })

  it('keeps a chain of islands, each close to the one before', () => {
    const chain = [8, 15, 22, 29].map(lon => square(lon, 0, 1))
    const feature = region([mainland, ...chain])
    expect(withoutDistantParts(feature)).toBe(feature)
  })

  it('keeps a country made of islands far from one another', () => {
    const feature = region([0, 15, 30, 45].map(lon => square(lon, 0, 0.2)))
    expect(withoutDistantParts(feature)).toBe(feature)
  })

  it('keeps what is close across the antimeridian', () => {
    const feature = region([square(177, 0, 4), square(-178, 0, 1)])
    expect(withoutDistantParts(feature)).toBe(feature)
  })

  it('measures few distances in a detailed archipelago', () => {
    const islands = d3.range(100).map((index) => {
      const circle = d3.geoCircle().center([index, 0]).radius(0.1).precision(8)
      return circle().coordinates
    })
    const feature = region(islands)
    measured.count = 0
    expect(withoutDistantParts(feature)).toBe(feature)
    expect(measured.count).toBeLessThan(20_000)
  })

  it('keeps a region without any shape', () => {
    const feature = region([])
    expect(withoutDistantParts(feature)).toBe(feature)
  })
})
