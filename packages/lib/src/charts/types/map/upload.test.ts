import { geoArea, geoContains } from 'd3'
import { describe, expect, it } from 'vitest'
import { geometryFeatures, GeometryImportError, importGeometry } from './upload'

type Properties = Record<string, unknown>

const HEMISPHERE_AREA = 2 * Math.PI
const NOT_GEOMETRY = 'This file is not GeoJSON or TopoJSON.'
const POINT: GeoJSON.Point = { type: 'Point', coordinates: [2, 48] }
const LINE: GeoJSON.LineString = { type: 'LineString', coordinates: [[2, 48], [3, 49]] }

/** Counterclockwise, as RFC 7946 asks and d3 does not. */
function square(x: number, y: number, size = 1): GeoJSON.Position[] {
  return [[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]
}

function polygon(...rings: GeoJSON.Position[][]): GeoJSON.Polygon {
  return { type: 'Polygon', coordinates: rings }
}

function featureOf(geometry: GeoJSON.Geometry | null, properties: Properties | null = {}, id?: string | number) {
  return { type: 'Feature', id, properties, geometry }
}

function collectionOf(...features: unknown[]): string {
  return JSON.stringify({ type: 'FeatureCollection', features })
}

function propertiesOf(text: string, nameProperty?: string) {
  const { topojson } = importGeometry(text, { nameProperty })
  return geometryFeatures(topojson).map(feature => feature.properties)
}

function namesOf(text: string, nameProperty?: string): string[] {
  return propertiesOf(text, nameProperty).map(properties => properties.name)
}

function circle(centerX: number, centerY: number, radius: number, vertexCount: number): GeoJSON.Position[] {
  const ring = Array.from({ length: vertexCount }, (_, index) => {
    const angle = 2 * Math.PI * index / vertexCount
    const wobble = radius * (1 + 0.05 * Math.sin(angle * 40))
    return [centerX + wobble * Math.cos(angle), centerY + wobble * Math.sin(angle)]
  })
  return [...ring, ring[0]]
}

const DISTRICTS = collectionOf(
  featureOf(polygon(square(0, 0)), { CODE: 'n1', NAME: 'North' }),
  featureOf(polygon(square(1, 0)), { CODE: 's1', NAME: 'South' }),
  featureOf(polygon(square(2, 0)), { CODE: 'e1', NAME: 'East' }),
)

const TOPOLOGY = {
  type: 'Topology',
  transform: { scale: [0.5, 0.5], translate: [10, 20] },
  objects: {
    zones: {
      type: 'GeometryCollection',
      geometries: [
        { type: 'Polygon', id: 'w', arcs: [[0, 1]], properties: { label: 'West' } },
        { type: 'Polygon', id: 'e', arcs: [[2, -1]], properties: { label: 'East' } },
      ],
    },
  },
  arcs: [
    [[2, 0], [0, 2]],
    [[2, 2], [-2, 0], [0, -2], [2, 0]],
    [[2, 0], [2, 0], [0, 2], [-2, 0]],
  ],
}

describe('importGeometry', () => {
  it('imports a GeoJSON FeatureCollection and keeps names', () => {
    const imported = importGeometry(DISTRICTS)
    expect(imported).toMatchObject({ featureCount: 3, kind: 'polygons', nameProperty: 'NAME', warnings: [] })
    expect(imported.bytes).toBe(imported.topojson.length)
    expect(geometryFeatures(imported.topojson).map(f => f.properties.name)).toEqual(['North', 'South', 'East'])
  })

  it('imports TopoJSON', () => {
    const imported = importGeometry(JSON.stringify(TOPOLOGY))
    const features = geometryFeatures(imported.topojson)
    expect(imported).toMatchObject({ featureCount: 2, kind: 'polygons', nameProperty: 'label', warnings: [] })
    expect(features.map(f => f.properties)).toEqual([{ id: 'w', name: 'West' }, { id: 'e', name: 'East' }])
    expect(geoContains(features[0], [10.5, 20.5])).toBe(true)
    expect(geoContains(features[0], [11.5, 20.5])).toBe(false)
  })

  it('uses the first layer of a TopoJSON file with several, and says so', () => {
    const points = { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [0, 0] }] }
    const topology = { ...TOPOLOGY, objects: { ...TOPOLOGY.objects, cities: points } }
    const imported = importGeometry(JSON.stringify(topology))
    expect(imported).toMatchObject({ featureCount: 2, kind: 'polygons' })
    expect(imported.warnings).toEqual(['This file has several layers. Only "zones" was imported.'])
  })

  it('imports a bare geometry and a bare feature', () => {
    const bare = importGeometry(JSON.stringify(polygon(square(0, 0))))
    expect(bare).toMatchObject({ featureCount: 1, kind: 'polygons', nameProperty: undefined })
    expect(namesOf(JSON.stringify(featureOf(polygon(square(0, 0)), { name: 'Centre' })))).toEqual(['Centre'])
  })

  it('stores a shared border once, so neighbors stay joined', () => {
    const { topojson } = importGeometry(DISTRICTS)
    const { arcs } = JSON.parse(topojson)
    const [first, second] = geometryFeatures(topojson).map(f => (f.geometry as GeoJSON.Polygon).coordinates[0])
    const border = first.filter(([x]) => x === 1)
    // Two shared borders, the two far sides, and the top and bottom of the middle square.
    expect(arcs).toHaveLength(6)
    expect(new Set(border.map(String))).toEqual(new Set(['1,0', '1,1']))
    expect(second).toEqual(expect.arrayContaining(border))
  })

  it('leaves no gap along a simplified border', () => {
    const river = Array.from({ length: 1000 }, (_, i) => [5 + Math.sin(i / 20), i / 100])
    const west = [[0, 0], ...river, [0, 10], [0, 0]]
    const east = [[10, 0], [10, 10], ...[...river].reverse(), [10, 0]]
    const imported = importGeometry(collectionOf(featureOf(polygon(west)), featureOf(polygon(east))), { maxBytes: 2000 })
    const [westRiver, eastRiver] = geometryFeatures(imported.topojson).map((f) => {
      const [ring] = (f.geometry as GeoJSON.Polygon).coordinates
      const bank = ring.filter(([x]) => x > 1 && x < 9)
      return new Set(bank.map(String))
    })
    expect(imported.warnings).toContain('Geometry was simplified to fit 2 KB.')
    expect(westRiver.size).toBeGreaterThan(20)
    expect(eastRiver).toEqual(westRiver)
  })

  it('keeps an enclave joined to the hole around it', () => {
    const enclave = [...square(1, 1)].reverse()
    const hole = square(1, 1)
    const rotatedHole = [...hole.slice(2), ...hole.slice(1, 3)]
    const text = collectionOf(featureOf(polygon(square(0, 0, 3), rotatedHole)), featureOf(polygon(enclave)))
    const { arcs } = JSON.parse(importGeometry(text).topojson)
    expect(arcs).toHaveLength(2)
  })

  it('simplifies a large file under the byte budget', () => {
    const features = Array.from({ length: 200 }, (_, index) => {
      const center: [number, number] = [(index % 20) * 5 - 50, Math.floor(index / 20) * 5]
      return featureOf(polygon(circle(...center, 2, 2000)), { name: `Zone ${index}` })
    })
    const imported = importGeometry(collectionOf(...features), { maxBytes: 200_000 })
    const areas = geometryFeatures(imported.topojson).map(feature => geoArea(feature))
    expect(imported.bytes).toBeLessThanOrEqual(200_000)
    expect(imported.featureCount).toBe(200)
    expect(imported.warnings).toContain('Geometry was simplified to fit 200 KB.')
    expect(Math.min(...areas)).toBeGreaterThan(0)
    expect(Math.max(...areas)).toBeLessThan(HEMISPHERE_AREA)
  }, 60_000)

  it('keeps a tiny region visible next to a detailed one', () => {
    const large = featureOf(polygon(circle(0, 0, 20, 5000)), { name: 'Large' })
    const tiny = featureOf(polygon(circle(30, 0, 0.05, 50)), { name: 'Tiny' })
    const imported = importGeometry(collectionOf(large, tiny), { maxBytes: 2000 })
    const areas = geometryFeatures(imported.topojson).map(feature => geoArea(feature))
    expect(imported.bytes).toBeLessThanOrEqual(2000)
    expect(Math.min(...areas)).toBeGreaterThan(0)
  })

  it('refuses a file that cannot be simplified enough', () => {
    const points = Array.from({ length: 100 }, (_, index) => featureOf(POINT, { name: `Stop ${index}` }))
    const importPoints = () => importGeometry(collectionOf(...points), { maxBytes: 1000 })
    expect(importPoints).toThrow(GeometryImportError)
    expect(importPoints).toThrow('This file is too large to fit 1 KB, even simplified.')
  })

  it('counts bytes, not characters', () => {
    const { bytes, topojson } = importGeometry(collectionOf(featureOf(POINT, { name: 'Île' })))
    expect(bytes).toBe(topojson.length + 1)
  })

  it.each([
    ['invalid JSON', '{oops', 'This file is not valid JSON.'],
    ['another object', '{"a":1}', NOT_GEOMETRY],
    ['null', 'null', NOT_GEOMETRY],
    ['an array', '[]', NOT_GEOMETRY],
    ['a collection without features', '{"type":"FeatureCollection"}', NOT_GEOMETRY],
    ['a topology without objects', '{"type":"Topology","arcs":[]}', NOT_GEOMETRY],
    ['a missing arc', '{"type":"Topology","arcs":[],"objects":{"a":{"type":"LineString","arcs":[4]}}}', NOT_GEOMETRY],
    ['coordinates that are not numbers', '{"type":"Point","coordinates":["a","b"]}', NOT_GEOMETRY],
    ['missing coordinates', '{"type":"Polygon"}', NOT_GEOMETRY],
    ['coordinates that are too shallow', '{"type":"Polygon","coordinates":[[1,2],[3,4]]}', NOT_GEOMETRY],
    ['an unknown geometry type', '{"type":"Feature","geometry":{"type":"Blob","coordinates":[1,2]}}', NOT_GEOMETRY],
    ['an empty collection', '{"type":"FeatureCollection","features":[]}', 'This file has no features.'],
    ['a topology without layers', '{"type":"Topology","arcs":[],"objects":{}}', 'This file has no features.'],
    ['features without a shape', collectionOf(featureOf(null)), 'This file has no features.'],
    ['an empty shape', '{"type":"Polygon","coordinates":[]}', 'This file has no features.'],
  ])('throws a readable error on %s', (_, text, message) => {
    expect(() => importGeometry(text)).toThrow(GeometryImportError)
    expect(() => importGeometry(text)).toThrow(message)
  })

  it('leaves out features without a shape', () => {
    const imported = importGeometry(collectionOf(featureOf(null, { name: 'Ghost' }), featureOf(POINT, { name: 'A' })))
    expect(imported.featureCount).toBe(1)
    expect(imported.warnings).toEqual(['1 feature without a shape was left out.'])
  })

  it('reports projected coordinates instead of drawing nonsense', () => {
    const message = 'Coordinates are not longitude/latitude (WGS 84). Reproject the file first.'
    const projected = JSON.stringify(polygon(square(652000, 6860000, 1000)))
    expect(() => importGeometry(projected)).toThrow(GeometryImportError)
    expect(() => importGeometry(projected)).toThrow(message)
  })

  it.each([
    ['points', [POINT, POINT]],
    ['lines', [LINE, { type: 'MultiLineString', coordinates: [LINE.coordinates] }]],
    ['polygons', [polygon(square(0, 0)), { type: 'MultiPolygon', coordinates: [[square(3, 3)]] }]],
    ['mixed', [POINT, LINE]],
    ['mixed', [{ type: 'GeometryCollection', geometries: [POINT, LINE] }]],
  ])('reports the kind %s so the caller can refuse it as a basemap', (kind, geometries) => {
    const features = (geometries as GeoJSON.Geometry[]).map(geometry => featureOf(geometry))
    expect(importGeometry(collectionOf(...features)).kind).toBe(kind)
  })

  it('keeps the position of points and lines', () => {
    const { topojson } = importGeometry(collectionOf(featureOf(POINT), featureOf(LINE)))
    const [point, line] = geometryFeatures(topojson).map(feature => feature.geometry)
    expect(point).toEqual(POINT)
    expect(line).toEqual(LINE)
  })
})

describe('names and ids', () => {
  it('gives ids to features without one', () => {
    expect(propertiesOf(collectionOf(featureOf(POINT), featureOf(POINT)))).toEqual([
      { id: 'region-1', name: 'region-1' },
      { id: 'region-2', name: 'region-2' },
    ])
  })

  it('de-duplicates names and ids', () => {
    const text = collectionOf(featureOf(POINT, { name: 'A' }, 7), featureOf(POINT, { name: 'A' }, 7))
    expect(propertiesOf(text)).toEqual([{ id: '7', name: 'A' }, { id: '7 (2)', name: 'A (2)' }])
  })

  it('uses the requested name property', () => {
    const text = collectionOf(featureOf(POINT, { name: 'A', code: 75 }))
    expect(namesOf(text, 'code')).toEqual(['75'])
    expect(namesOf(text, 'nope')).toEqual(['A'])
  })

  it('falls back to the first text property', () => {
    const text = collectionOf(featureOf(POINT, { population: 12, quartier: 'Belleville' }))
    expect(importGeometry(text).nameProperty).toBe('quartier')
    expect(namesOf(text)).toEqual(['Belleville'])
  })
})

describe('geometryFeatures', () => {
  it('winds rings so that no region covers the globe, holes included', () => {
    const { topojson } = importGeometry(JSON.stringify(polygon(square(0, 0, 3), square(1, 1))))
    const [feature] = geometryFeatures(topojson)
    expect(geoArea(feature)).toBeLessThan(HEMISPHERE_AREA)
    expect(geoContains(feature, [0.5, 0.5])).toBe(true)
    expect(geoContains(feature, [1.5, 1.5])).toBe(false)
  })

  it('returns the same features for the same text', () => {
    const { topojson } = importGeometry(DISTRICTS)
    expect(geometryFeatures(topojson)).toBe(geometryFeatures(topojson))
  })

  it.each(['', '{oops', '{"a":1}', 'null', DISTRICTS])('throws on %s', (text) => {
    expect(() => geometryFeatures(text)).toThrow(GeometryImportError)
  })
})
