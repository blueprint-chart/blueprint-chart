import * as d3 from 'd3'
import { feature } from 'topojson-client'
import { describe, expect, it } from 'vitest'
import { byteSize, encodeWithin } from './simplify'

type Point = [number, number]
type Topology = Parameters<typeof feature>[0]

const POINT_COUNT = 400
const DISC_RADIUS = 40

function circle([x, y]: Point, radius: number, pointCount = POINT_COUNT): Point[] {
  const angles = d3.range(pointCount).map(index => -2 * Math.PI * index / pointCount)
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

/** From the centre of a disc to its edge. */
function wavyLine(angle: number): Point[] {
  return d3.range(201).map((index): Point => {
    const distance = index / 5
    const turned = angle + Math.sin(distance) / 50
    return [distance * Math.cos(turned), distance * Math.sin(turned)]
  })
}

/** Between two cuts of a disc, given as shares of a turn. It shares a wavy border with each of its neighbours. */
function slice(from: number, to: number): GeoJSON.Feature {
  const angleOf = (turn: number) => -2 * Math.PI * turn
  const inwards = wavyLine(angleOf(to % 1)).reverse()
  const outwards = wavyLine(angleOf(from)).slice(1)
  const edge = d3.range(1, 100).map((part): Point => {
    const angle = angleOf(from + (to - from) * part / 100)
    return [DISC_RADIUS * Math.cos(angle), DISC_RADIUS * Math.sin(angle)]
  })
  const ring = [...inwards, ...outwards, ...edge, inwards[0]]
  return regionOf(`Slice from ${from}`, { type: 'Polygon', coordinates: [ring] })
}

/** The corners of the two quarters meet in the middle of the long border of the half. */
const SLICES = [slice(0, 0.25), slice(0.25, 0.5), slice(0.5, 1)]

function outerRing({ geometry }: GeoJSON.Feature): Point[] {
  const { coordinates: [ring] } = geometry as GeoJSON.Polygon
  return ring as Point[]
}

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

  it('keeps an area to the part of a small region with the most points', () => {
    const parts = regionOf('Parts', {
      type: 'MultiPolygon',
      coordinates: [[circle([70, 0], 0.01, 8)], [circle([80, 0], 0.5)]],
    })
    const { topojson } = encodeWithin([LARGE, parts], 1000)!
    const [, region] = decode(topojson)
    expect(d3.geoPath().area(region)).toBeGreaterThan(0.2)
  })

  it('leaves no gap where the corners of two regions meet on the border of a third', () => {
    const { topojson } = encodeWithin(SLICES, 700)!
    const rings = decode(topojson).map(outerRing)
    const gaps = rings.map(ring => d3.min(ring, ([x, y]) => Math.hypot(x, y))!)
    expect(Math.max(...gaps)).toBeLessThan(0.01)
  })

  it('lets a region between several others get as rough as the size asks for', () => {
    const { topojson } = encodeWithin(SLICES, 700)!
    const pointCounts = decode(topojson).map(region => outerRing(region).length)
    expect(Math.max(...pointCounts)).toBeLessThan(10)
  })

  it('is undefined when even the roughest shapes do not fit', () => {
    expect(encodeWithin([LARGE], 50)).toBeUndefined()
  })
})
