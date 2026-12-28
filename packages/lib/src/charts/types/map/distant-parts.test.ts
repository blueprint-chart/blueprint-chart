import { describe, expect, it } from 'vitest'
import type { RegionFeature } from './basemaps'
import { withoutDistantParts } from './distant-parts'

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

  it('keeps a region without any shape', () => {
    const feature = region([])
    expect(withoutDistantParts(feature)).toBe(feature)
  })
})
