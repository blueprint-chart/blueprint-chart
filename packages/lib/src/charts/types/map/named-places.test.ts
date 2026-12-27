import { describe, expect, it } from 'vitest'
import { placeMatcher, type NamedPlace } from './named-places'

type Bounds = [west: number, south: number, east: number, north: number]

function region([west, south, east, north]: Bounds, properties: NamedPlace['properties']): NamedPlace {
  const ring = [[west, south], [west, north], [east, north], [east, south], [west, south]]
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties }
}

function place(coordinates: [number, number], properties: Record<string, string>): GeoJSON.Feature<GeoJSON.Point> {
  return { type: 'Feature', geometry: { type: 'Point', coordinates }, properties }
}

describe('placeMatcher', () => {
  it('does not take the postal code of a state for the code of a country', () => {
    const isCalifornia = placeMatcher(region([-124, 32, -114, 42], { name: 'California', iso2: 'CA' }))
    expect(isCalifornia(place([-107, 61], { class: 'country', iso_a2: 'CA', name: 'Canada' }))).toBe(false)
    expect(isCalifornia(place([-119, 37], { class: 'state', name: 'California' }))).toBe(true)
  })

  it('does not take a country for the state its name is written on', () => {
    const isKansas = placeMatcher(region([-102, 37, -94, 40], { name: 'Kansas', iso2: 'KS' }))
    expect(isKansas(place([-100, 39], { class: 'country', iso_a2: 'US', name: 'United States' }))).toBe(false)
  })

  it('tells a city from the region of the same name', () => {
    const isNewYork = placeMatcher(region([-79, 40, -72, 45], { name: 'New York', iso2: 'NY' }))
    expect(isNewYork(place([-74, 40.7], { class: 'city', name: 'New York' }))).toBe(false)
  })

  it('finds a country on both sides of the antimeridian', () => {
    const isFiji = placeMatcher(region([177, -19, -179, -16], { name: 'Fiji', iso2: 'FJ' }))
    const nameAt = (lon: number) => place([lon, -18], { 'class': 'country', 'name': 'Viti', 'name:en': 'Fiji' })
    expect(isFiji(nameAt(178))).toBe(true)
    expect(isFiji(nameAt(-179.5))).toBe(true)
    expect(isFiji(nameAt(170))).toBe(false)
  })
})
