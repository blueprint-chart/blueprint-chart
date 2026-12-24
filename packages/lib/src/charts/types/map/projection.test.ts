import { geoPath } from 'd3'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap, type ProjectionName } from './basemaps'
import type { MapView } from './config'
import { applyView, createProjection } from './projection'

const DEFAULT_VIEW: MapView = { crop: 'basemap', tilt: 0 }
const SIZE: [number, number] = [600, 400]
const WIDE_PROJECTIONS: ProjectionName[] = ['equal-earth', 'natural-earth', 'mercator', 'orthographic']
const MOVABLE_PROJECTIONS: ProjectionName[] = [...WIDE_PROJECTIONS, 'conic-conformal']
const TOKYO: [number, number] = [139.7, 35.7]

describe('map projections', () => {
  let world: GeoJSON.FeatureCollection

  beforeAll(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    const basemap = await loadBasemap('world-countries')
    world = { type: 'FeatureCollection', features: basemap.features }
  })

  it.each(WIDE_PROJECTIONS)('fits the basemap inside the size (%s)', (name) => {
    const projection = createProjection(name)
    applyView(projection, DEFAULT_VIEW, SIZE, world)
    const [[x0, y0], [x1, y1]] = geoPath(projection).bounds(world)
    expect(x0).toBeGreaterThanOrEqual(-0.01)
    expect(y0).toBeGreaterThanOrEqual(-0.01)
    expect(x1).toBeLessThanOrEqual(600.01)
    expect(y1).toBeLessThanOrEqual(400.01)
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
    expect(geoPath(projection)(world)).not.toBeNull()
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

  it('fits a planar basemap inside the size without flipping it', async () => {
    const { features } = await loadBasemap('us-states-hex')
    const tiles: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features }
    const projection = createProjection('mercator', true)
    applyView(projection, DEFAULT_VIEW, SIZE, tiles)
    const path = geoPath(projection)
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
