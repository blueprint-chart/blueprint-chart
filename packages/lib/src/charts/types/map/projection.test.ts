import * as d3 from 'd3'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap, type Basemap, type ProjectionName, type RegionFeature } from './basemaps'
import type { MapView } from './config'
import { applyView, canDraw, createProjection, currentView, viewTarget } from './projection'

const DEFAULT_VIEW: MapView = { crop: 'basemap', tilt: 0 }
const SIZE: [number, number] = [600, 400]
const WIDE_PROJECTIONS: ProjectionName[] = ['equal-earth', 'natural-earth', 'mercator', 'orthographic']
const MOVABLE_PROJECTIONS: ProjectionName[] = [...WIDE_PROJECTIONS, 'conic-conformal', 'conic-equal-area']
const TOKYO: [number, number] = [139.7, 35.7]
const AUSTRALIA: [number, number] = [134, -25]
const MAX_REPLAY_SHIFT = 6
const D3_PROJECTIONS: [ProjectionName, () => d3.GeoProjection][] = [
  ['equal-earth', d3.geoEqualEarth],
  ['natural-earth', d3.geoNaturalEarth1],
  ['mercator', d3.geoMercator],
  ['albers-usa', d3.geoAlbersUsa],
  ['conic-conformal', d3.geoConicConformal],
  ['conic-equal-area', d3.geoConicEqualArea],
  ['orthographic', d3.geoOrthographic],
]
const STEPS_PER_SEGMENT = 60

function detailRing(ring: GeoJSON.Position[]): GeoJSON.Position[] {
  const segments = d3.pairs(ring) as [[number, number], [number, number]][]
  const detailed = segments.flatMap(([start, end]) => {
    const pointAt = d3.geoInterpolate(start, end)
    return d3.range(STEPS_PER_SEGMENT).map(step => pointAt(step / STEPS_PER_SEGMENT))
  })
  return [...detailed, detailed[0]]
}

/** With as many points as the outlines of a hosted country. */
function detailRegion(region: RegionFeature): RegionFeature {
  const { coordinates } = region.geometry as GeoJSON.MultiPolygon
  const detailed = coordinates.map(part => part.map(detailRing))
  return { ...region, geometry: { type: 'MultiPolygon', coordinates: detailed } }
}

describe('map projections', () => {
  let basemap: Basemap
  let world: GeoJSON.FeatureCollection

  beforeAll(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    basemap = await loadBasemap('world-countries')
    world = { type: 'FeatureCollection', features: basemap.features }
  })

  describe('on a detailed outline', () => {
    let canada: RegionFeature

    beforeAll(() => {
      const region = basemap.features.find(({ properties }) => properties.id === 'CAN')!
      canada = detailRegion(region)
    })

    function countReadings(name: ProjectionName): number {
      let count = 0
      const watched: GeoJSON.Feature = {
        ...canada,
        get geometry() {
          count += 1
          return canada.geometry
        },
      }
      applyView(createProjection(name), DEFAULT_VIEW, SIZE, watched)
      return count
    }

    function edgesOf(projection: d3.GeoProjection): number[] {
      const path = d3.geoPath(projection.clipExtent(null))
      return path.bounds(canada).flat()
    }

    it.each(['conic-equal-area', 'conic-conformal'] as ProjectionName[])('reads the outline about as often as mercator (%s)', (name) => {
      const extraReadings = countReadings(name) - countReadings('mercator')
      expect(extraReadings).toBeLessThanOrEqual(1)
    })

    it.each(['conic-equal-area', 'orthographic'] as ProjectionName[])('fits the whole outline and replays its view (%s)', (name) => {
      const projection = createProjection(name)
      applyView(projection, DEFAULT_VIEW, SIZE, canada)
      const replay = currentView(projection, SIZE)
      const edges = edgesOf(projection)
      const [west, north, east, south] = edges
      expect(Math.min(west, north)).toBeGreaterThanOrEqual(-0.01)
      expect(east).toBeLessThanOrEqual(600.01)
      expect(south).toBeLessThanOrEqual(400.01)
      const replayed = createProjection(name)
      applyView(replayed, { ...DEFAULT_VIEW, ...replay }, SIZE, world)
      const replayedEdges = edgesOf(replayed)
      const shifts = edges.map((edge, side) => Math.abs(edge - replayedEdges[side]))
      expect(Math.max(...shifts)).toBeLessThan(MAX_REPLAY_SHIFT)
    })
  })

  it.each(WIDE_PROJECTIONS)('fits the basemap inside the size (%s)', (name) => {
    const projection = createProjection(name)
    applyView(projection, DEFAULT_VIEW, SIZE, world)
    const [[x0, y0], [x1, y1]] = d3.geoPath(projection).bounds(world)
    expect(x0).toBeGreaterThanOrEqual(-0.01)
    expect(y0).toBeGreaterThanOrEqual(-0.01)
    expect(x1).toBeLessThanOrEqual(600.01)
    expect(y1).toBeLessThanOrEqual(400.01)
  })

  describe('conic-conformal on the whole world', () => {
    function drawWorld(options: Partial<MapView>): d3.GeoProjection {
      const projection = createProjection('conic-conformal')
      applyView(projection, { ...DEFAULT_VIEW, ...options }, SIZE, world)
      return projection
    }

    it('fits every country but Antarctica inside the size', () => {
      const projection = drawWorld({})
      const features = basemap.features.filter(({ properties }) => properties.id !== 'ATA')
      const path = d3.geoPath(projection)
      const [[x0, y0], [x1, y1]] = path.bounds({ type: 'FeatureCollection', features })
      expect(x0).toBeGreaterThanOrEqual(-0.01)
      expect(y0).toBeGreaterThanOrEqual(-0.01)
      expect(x1).toBeLessThanOrEqual(600.01)
      expect(y1).toBeLessThanOrEqual(400.01)
      const ratio = Math.max((x1 - x0) / 600, (y1 - y0) / 400)
      expect(ratio).toBeGreaterThan(0.8)
      const { center } = currentView(projection, SIZE)
      expect(Math.abs(center[1])).toBeLessThan(45)
    })

    it('keeps a readable scale when only the center is set', () => {
      const projection = drawWorld({ center: [10, 50] })
      const [x, y] = projection([10, 50])!
      expect(x).toBeCloseTo(300)
      expect(y).toBeCloseTo(200)
      expect(projection.scale()).toBeGreaterThan(30)
    })

    it('zooms on the middle of the world, not on the pole', () => {
      const projection = drawWorld({ zoom: 3 })
      const [, latitude] = projection.invert!([300, 200])!
      expect(Math.abs(latitude)).toBeLessThan(45)
    })
  })

  it('center + zoom follow the web-map scale', () => {
    const projection = createProjection('mercator')
    applyView(projection, { ...DEFAULT_VIEW, center: [0, 0], zoom: 2 }, [512, 512], world)
    const [x, y] = projection([0, 0])!
    expect(x).toBeCloseTo(256)
    expect(y).toBeCloseTo(256)
    expect(projection.scale()).toBeCloseTo(256 * 4 / (2 * Math.PI))
  })

  it.each(MOVABLE_PROJECTIONS)('puts the center in the middle (%s)', (name) => {
    const projection = createProjection(name)
    applyView(projection, { ...DEFAULT_VIEW, center: TOKYO, zoom: 4 }, SIZE, world)
    const [x, y] = projection(TOKYO)!
    expect(x).toBeCloseTo(300)
    expect(y).toBeCloseTo(200)
  })

  it('keeps parallels horizontal when mercator is centered', () => {
    const projection = createProjection('mercator')
    applyView(projection, { ...DEFAULT_VIEW, center: TOKYO, zoom: 4 }, SIZE, world)
    const [, west] = projection([130, 50])!
    const [, east] = projection([150, 50])!
    expect(west).toBeCloseTo(east)
  })

  it.each([
    ['equal-earth', 0],
    ['natural-earth', 0],
    ['mercator', 0],
    ['conic-conformal', 0],
    ['conic-equal-area', 0],
    ['orthographic', -35.7],
  ] as [ProjectionName, number][])('only tilts the globe toward the center (%s)', (name, tilt) => {
    const projection = createProjection(name)
    applyView(projection, { ...DEFAULT_VIEW, center: TOKYO, zoom: 4 }, SIZE, world)
    expect(projection.rotate()[1]).toBeCloseTo(tilt)
  })

  it.each([90, -90])('stops at the edge of the world when mercator is centered on latitude %d', (latitude) => {
    const projection = createProjection('mercator')
    applyView(projection, { ...DEFAULT_VIEW, center: [0, latitude], zoom: 3 }, SIZE, world)
    const edge = Math.sign(latitude) * 85.0511287798
    const [, y] = projection([0, edge])!
    expect(y).toBeCloseTo(200)
    expect(d3.geoPath(projection)(world)).not.toBeNull()
  })

  it('zoom alone keeps the middle of the fitted view', () => {
    const fitted = createProjection('equal-earth')
    applyView(fitted, DEFAULT_VIEW, SIZE, world)
    const middle = fitted.invert!([300, 200])!
    const zoomed = createProjection('equal-earth')
    applyView(zoomed, { ...DEFAULT_VIEW, zoom: 3 }, SIZE, world)
    const [x, y] = zoomed(middle)!
    expect(x).toBeCloseTo(300)
    expect(y).toBeCloseTo(200)
  })

  it('albers-usa returns null outside the US without NaN', () => {
    expect(createProjection('albers-usa')([2.35, 48.85])).toBeNull()
  })

  it.each(['us-states', 'us-counties'])('albers-usa draws every region of %s', async (id) => {
    const usBasemap = await loadBasemap(id)
    const projection = createProjection('albers-usa')
    const missing = usBasemap.features.filter(region => !canDraw(projection, usBasemap, region))
    expect(missing.map(({ properties }) => properties.name)).toEqual([])
  })

  it.each([
    ['albers-usa', false],
    ['mercator', true],
  ] as [ProjectionName, boolean][])('ignores center and zoom where they are meaningless (%s, planar %s)', (name, planar) => {
    const ring = [[-100, 35], [-100, 40], [-95, 40], [-95, 35], [-100, 35]]
    const square: GeoJSON.Polygon = { type: 'Polygon', coordinates: [ring] }
    const fitted = createProjection(name, planar)
    applyView(fitted, DEFAULT_VIEW, SIZE, square)
    const moved = createProjection(name, planar)
    applyView(moved, { ...DEFAULT_VIEW, center: [10, 10], zoom: 8 }, SIZE, square)
    expect(moved.scale()).toBe(fitted.scale())
    expect(moved.translate()).toEqual(fitted.translate())
  })

  it.each(D3_PROJECTIONS)('%s maps to its d3 projection', (name, create) => {
    const expected = create().scale(200).translate([300, 200])
    const actual = createProjection(name).scale(200).translate([300, 200])
    expect(actual([10, 20])).toEqual(expected([10, 20]))
    expect(actual([-100, 40])).toEqual(expected([-100, 40]))
  })

  describe('framing', () => {
    function frame(name: ProjectionName, options: Partial<MapView>, points: [number, number][] = []) {
      const view = { ...DEFAULT_VIEW, ...options }
      const target = viewTarget(basemap, view, [], points)
      const projection = createProjection(name)
      applyView(projection, view, SIZE, target)
      const bounds = d3.geoPath(projection).bounds(target as d3.GeoGeometryObjects)
      return { projection, bounds }
    }

    function framedIds(options: Partial<MapView>, matched: string[] = []): string[] {
      const view = { ...DEFAULT_VIEW, ...options }
      const { features } = viewTarget(basemap, view, matched, []) as GeoJSON.FeatureCollection
      const ids = features.map(({ properties }) => properties!.id)
      return ids.sort()
    }

    it('takes the fit region, then the data, then the clip region, then the basemap', () => {
      const matched = ['FRA', 'DEU']
      expect(framedIds({ fit: 'Japan', crop: 'data', clip: 'BRA' }, matched)).toEqual(['JPN'])
      expect(framedIds({ crop: 'data', clip: 'BRA' }, matched)).toEqual(['DEU', 'FRA'])
      expect(framedIds({ fit: 'Atlantis', crop: 'data', clip: 'BRA' })).toEqual(['BRA'])
      expect(framedIds({}, matched)).toHaveLength(basemap.features.length)
    })

    it.each([
      ['one point', [TOKYO]],
      ['two identical points', [TOKYO, TOKYO]],
      ['two cities', [TOKYO, [135.5, 34.7]]],
    ] as [string, [number, number][]][])('frames the data points (%s)', (_, points) => {
      const { projection } = frame('mercator', { crop: 'data' }, points)
      for (const point of points) {
        const [x, y] = projection(point)!
        expect(x).toBeGreaterThanOrEqual(30)
        expect(x).toBeLessThanOrEqual(570)
        expect(y).toBeGreaterThanOrEqual(20)
        expect(y).toBeLessThanOrEqual(380)
      }
    })

    it.each(MOVABLE_PROJECTIONS)('fills the plot with a region across the antimeridian (%s)', (name) => {
      const { bounds: [[x0, y0], [x1, y1]] } = frame(name, { fit: 'FJI' })
      const ratio = Math.max((x1 - x0) / 600, (y1 - y0) / 400)
      expect(ratio).toBeCloseTo(1, 3)
    })

    describe.each(['fit', 'clip'])('%s', (key) => {
      it.each(MOVABLE_PROJECTIONS)('fills the plot with mainland France and Corsica (%s)', (name) => {
        const { projection } = frame(name, { [key]: 'FRA' })
        const dunkirk = projection([2.38, 51.03])!
        const brest = projection([-4.49, 48.39])!
        const strasbourg = projection([7.75, 48.58])!
        const bonifacio = projection([9.16, 41.39])!
        for (const [x, y] of [dunkirk, brest, strasbourg, bonifacio]) {
          expect(x).toBeGreaterThanOrEqual(0)
          expect(x).toBeLessThanOrEqual(600)
          expect(y).toBeGreaterThanOrEqual(0)
          expect(y).toBeLessThanOrEqual(400)
        }
        expect(bonifacio[1] - dunkirk[1]).toBeGreaterThan(400 * 0.9)
      })

      it.each(['IDN', 'JPN', 'NZL', 'FJI', 'RUS', 'USA', 'NOR', 'MYS'])('keeps the whole of %s', (id) => {
        const region = basemap.features.find(({ properties }) => properties.id === id)
        const { features } = viewTarget(basemap, { ...DEFAULT_VIEW, [key]: id }, [], [])
        expect(features).toEqual([region])
      })
    })

    describe('data', () => {
      const view: MapView = { ...DEFAULT_VIEW, crop: 'data', clip: 'FRA' }
      const CAYENNE: [number, number] = [-52.33, 4.92]

      function heightOfFrance(target: GeoJSON.FeatureCollection): number {
        const projection = createProjection('mercator')
        applyView(projection, view, SIZE, target)
        const dunkirk = projection([2.38, 51.03])!
        const bonifacio = projection([9.16, 41.39])!
        return bonifacio[1] - dunkirk[1]
      }

      it('fills the plot with a country without its distant parts', () => {
        const target = viewTarget(basemap, view, ['FRA'], [])
        expect(heightOfFrance(target)).toBeGreaterThan(400 * 0.8)
        expect(d3.geoContains(target, CAYENNE)).toBe(false)
      })

      it('keeps a distant part with its own row in the frame', () => {
        const france = basemap.features.find(({ properties }) => properties.id === 'FRA')!
        const { coordinates: parts } = france.geometry as GeoJSON.MultiPolygon
        const coordinates = parts.find(part => d3.geoContains({ type: 'Polygon', coordinates: part }, CAYENNE))!
        const guiana: RegionFeature = {
          type: 'Feature',
          properties: { id: 'GUF', name: 'French Guiana' },
          geometry: { type: 'Polygon', coordinates },
        }
        const split: Basemap = { ...basemap, features: [france, guiana] }
        const target = viewTarget(split, view, ['FRA', 'GUF'], [])
        expect(heightOfFrance(target)).toBeLessThan(400 * 0.5)
        expect(d3.geoContains(target, CAYENNE)).toBe(true)
      })
    })

    it.each(['JPN', 'NZL', 'ATA', 'BRA'])('turns the globe toward %s', (fit) => {
      const { projection } = frame('orthographic', { fit })
      const middle = projection.invert!([300, 200])!
      const [lambda, phi] = projection.rotate()
      expect(d3.geoDistance(middle, [-lambda, -phi])).toBeLessThan(0.3)
    })

    it('keeps the scale of the framed region when only the center moves', () => {
      const framed = frame('orthographic', { fit: 'BRA' }).projection
      const moved = frame('orthographic', { fit: 'BRA', center: TOKYO }).projection
      expect(moved.scale()).toBeCloseTo(framed.scale())
      const [x, y] = moved(TOKYO)!
      expect(x).toBeCloseTo(300)
      expect(y).toBeCloseTo(200)
    })

    it('conic-conformal picks parallels from the framed extent', () => {
      const parallelsOf = (fit?: string) => {
        const { projection } = frame('conic-conformal', { fit })
        return (projection as d3.GeoConicProjection).parallels()
      }
      const [south, north] = parallelsOf('DEU')
      expect(south).toBeGreaterThan(47)
      expect(north).toBeLessThan(55)
      expect(south).toBeLessThan(north)
      const australian = parallelsOf('AUS')
      expect(Math.max(...australian)).toBeLessThan(0)
    })

    it.each([
      ['center + zoom', { center: AUSTRALIA, zoom: 3 }],
      ['center + zoom on the whole world', { center: AUSTRALIA, zoom: 0 }],
      ['center alone', { center: AUSTRALIA }],
      ['fit + center + zoom', { fit: 'DEU', center: AUSTRALIA, zoom: 3 }],
    ] as [string, Partial<MapView>][])('conic-conformal picks parallels around the center (%s)', (_, view) => {
      const { projection } = frame('conic-conformal', view)
      const [south, north] = (projection as d3.GeoConicProjection).parallels()
      expect(south).toBeLessThan(-25)
      expect(north).toBeGreaterThan(-25)
      expect(north).toBeLessThan(10)
    })

    it('conic-conformal keeps an even scale across a view set by center + zoom', () => {
      const { projection } = frame('conic-conformal', { center: AUSTRALIA, zoom: 3 })
      const scales = [-12, -25, -38].map((lat) => {
        const [, north] = projection([134, lat + 0.5])!
        const [, south] = projection([134, lat - 0.5])!
        return south - north
      })
      const stretch = Math.max(...scales) / Math.min(...scales)
      expect(stretch).toBeLessThan(1.05)
    })
  })

  describe('currentView', () => {
    it.each(MOVABLE_PROJECTIONS)('round-trips center + zoom (%s)', (name) => {
      const projection = createProjection(name)
      applyView(projection, { ...DEFAULT_VIEW, center: TOKYO, zoom: 4.5 }, SIZE, world)
      const { center, zoom } = currentView(projection, SIZE)
      expect(center[0]).toBeCloseTo(139.7)
      expect(center[1]).toBeCloseTo(35.7)
      expect(zoom).toBeCloseTo(4.5)
    })

    it.each([
      ['conic-conformal', 'AUS'],
      ['conic-conformal', 'DEU'],
      ['conic-conformal', 'BRA'],
      ['conic-conformal', 'CAN'],
      ['conic-conformal', 'RUS'],
      ['conic-equal-area', 'AUS'],
      ['conic-equal-area', 'BRA'],
      ['conic-equal-area', 'CAN'],
      ['conic-equal-area', 'RUS'],
      ['orthographic', 'RUS'],
      ['orthographic', 'ATA'],
      ['orthographic', 'CAN'],
      ['orthographic', 'AUS'],
      ['orthographic', 'FJI'],
    ] as [ProjectionName, string][])('replays a view defined by fit (%s, %s)', (name, fit) => {
      const view: MapView = { ...DEFAULT_VIEW, fit }
      const target = viewTarget(basemap, view, [], [])
      const drawView = (options: MapView, fitTo: GeoJSON.GeoJsonObject) => {
        const projection = createProjection(name)
        applyView(projection, options, SIZE, fitTo)
        const replay = currentView(projection, SIZE)
        const path = d3.geoPath(projection.clipExtent(null))
        const edges = path.bounds(target as d3.GeoGeometryObjects).flat()
        return { replay, edges }
      }
      const framed = drawView(view, target)
      const replayed = drawView({ ...DEFAULT_VIEW, ...framed.replay }, world)
      const shifts = framed.edges.map((edge, side) => Math.abs(edge - replayed.edges[side]))
      expect(Math.max(...shifts)).toBeLessThan(MAX_REPLAY_SHIFT)
    })

    it.each([
      ['mercator', [240, 160]],
      ['mercator', [160, 120]],
      ['equal-earth', [160, 120]],
    ] as [ProjectionName, [number, number]][])('keeps the zoom in the accepted range on a small plot (%s, %o)', (name, size) => {
      const projection = createProjection(name)
      applyView(projection, DEFAULT_VIEW, size, world)
      expect(currentView(projection, size).zoom).toBe(0)
    })

    it('stays finite where the middle of the plot shows nothing', () => {
      const composite = createProjection('albers-usa').translate([-5000, -5000])
      const { center, zoom } = currentView(composite, SIZE)
      expect([...center, zoom].every(Number.isFinite)).toBe(true)
    })
  })

  it('fits a planar basemap inside the size without flipping it', async () => {
    const { features } = await loadBasemap('us-states-hex')
    const tiles: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features }
    const projection = createProjection('mercator', true)
    applyView(projection, DEFAULT_VIEW, SIZE, tiles)
    const path = d3.geoPath(projection)
    const [[x0, y0], [x1, y1]] = path.bounds(tiles)
    expect(x0).toBeGreaterThanOrEqual(-0.01)
    expect(y0).toBeGreaterThanOrEqual(-0.01)
    expect(x1).toBeLessThanOrEqual(600.01)
    expect(y1).toBeLessThanOrEqual(400.01)
    const centerOf = (code: string) => {
      const state = features.find(f => f.properties.iso2 === code)!
      return path.centroid(state)
    }
    expect(centerOf('ME')[1]).toBeLessThan(centerOf('FL')[1])
    expect(centerOf('CA')[0]).toBeLessThan(centerOf('NY')[0])
  })
})
