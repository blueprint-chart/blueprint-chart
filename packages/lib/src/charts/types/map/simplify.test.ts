import * as d3 from 'd3'
import { feature } from 'topojson-client'
import { describe, expect, it } from 'vitest'
import { byteSize, encodeWithin } from './simplify'

type Point = [number, number]
type Topology = Parameters<typeof feature>[0]

const POINT_COUNT = 400

function circle([x, y]: Point, radius: number): Point[] {
  const angles = d3.range(POINT_COUNT).map(index => -2 * Math.PI * index / POINT_COUNT)
  const ring = angles.map((angle): Point => [x + radius * Math.cos(angle), y + radius * Math.sin(angle)])
  return [...ring, ring[0]]
}

function regionOf(name: string, geometry: GeoJSON.Geometry): GeoJSON.Feature {
  return { type: 'Feature', properties: { name }, geometry }
}

function decode(topojson: string): GeoJSON.Feature[] {
  const topology: Topology = JSON.parse(topojson)
  const collection = feature(topology, 'regions') as unknown as GeoJSON.FeatureCollection
  return collection.features
}

const LARGE = regionOf('Large', { type: 'Polygon', coordinates: [circle([0, 0], 40)] })
const SMALL = regionOf('Small', { type: 'Polygon', coordinates: [circle([60, 0], 0.5)] })
const SMALL_ISLANDS = regionOf('Small islands', {
  type: 'MultiPolygon',
  coordinates: [[circle([70, 0], 0.5)], [circle([80, 0], 0.1)]],
})

describe('byteSize', () => {
  it('counts the bytes of a text rather than its characters', () => {
    expect(byteSize('abc')).toBe(3)
    expect(byteSize('é€')).toBe(5)
  })
})

describe('encodeWithin', () => {
  it('keeps every point of shapes that fit', () => {
    const { topojson, simplified } = encodeWithin([LARGE], 1e6)!
    const [region] = decode(topojson)
    const { coordinates: [ring] } = region.geometry as GeoJSON.Polygon
    expect(simplified).toBe(false)
    expect(region.properties).toEqual({ name: 'Large' })
    expect(ring).toHaveLength(POINT_COUNT + 1)
  })

  it('drops points until the shapes fit', () => {
    const { topojson, simplified } = encodeWithin([LARGE], 1000)!
    const [region] = decode(topojson)
    expect(simplified).toBe(true)
    expect(byteSize(topojson)).toBeLessThanOrEqual(1000)
    expect(d3.geoPath().area(region)).toBeGreaterThan(4500)
  })

  it('keeps an area to the small regions beside a large one', () => {
    const { topojson } = encodeWithin([LARGE, SMALL, SMALL_ISLANDS], 1000)!
    const areas = decode(topojson).map(region => d3.geoPath().area(region))
    expect(areas).toHaveLength(3)
    expect(Math.min(...areas)).toBeGreaterThan(0.2)
  })

  it('is undefined when even the roughest shapes do not fit', () => {
    expect(encodeWithin([LARGE], 50)).toBeUndefined()
  })
})
