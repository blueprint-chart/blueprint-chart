import * as d3 from 'd3'
import { topology } from 'topojson-server'
import { describe, expect, it } from 'vitest'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import type { MapContext } from './context'
import { fillOverMap, groundInk, labelInk, mapInk } from './ink'
import { flatContext, regionOf, squareRing } from './test-helpers'

const PAGE_INK = { color: 'var(--bc-text-color, #555)', halo: 'var(--bc-map-halo, #fff)' }
const DARK_TILE_INK = { color: 'var(--bc-map-tiles-label, #c3c6cb)', halo: 'var(--bc-map-tiles-background, #1f2124)' }
const BLACK_INK = { color: '#fff', halo: '#000000' }

const LEFT = regionOf('LEFT', [squareRing(0, 0, 50)])
const RIGHT = regionOf('RIGHT', [squareRing(100, 0, 50)])
const FEATURES = [LEFT, RIGHT]
const IN_LEFT: [number, number] = [25, 25]
const IN_RIGHT: [number, number] = [125, 25]
const BETWEEN: [number, number] = [75, 25]
const DATA: ChartData = {
  labels: ['Elsewhere'],
  values: [1],
  series: [{ name: 'Rate', values: [1] }],
}

/** Neither region has data, so both take this color. */
function regionsLayer(noDataColor: string, value = 'Rate'): LayerConfig {
  return { kind: 'regions', props: { value, noDataColor } }
}

function mapOf(layer: LayerConfig, options: ChartOptions = {}, overrides: Partial<MapContext> = {}): MapContext {
  const { layers = [] } = options
  return flatContext(FEATURES, { ...options, layers: [layer, ...layers] }, { data: DATA, ...overrides })
}

function drawTiles({ plane }: MapContext): void {
  d3.select(plane).append('g').attr('class', 'bc-map__tiles')
}

describe('mapInk', () => {
  it('suits the tiles once they are drawn, and the page until then', () => {
    const ctx = flatContext([], { tiles: 'dark' })
    expect(mapInk(ctx)).toEqual(PAGE_INK)
    drawTiles(ctx)
    expect(mapInk(ctx)).toEqual(DARK_TILE_INK)
  })
})

describe('fillOverMap', () => {
  it('keeps the color that shows the most over the page', () => {
    const fillOf = fillOverMap(flatContext([]))
    expect(fillOf('rgba(255, 0, 0, 0.6)')).toBe('rgba(255, 0, 0, 0.6)')
    expect(fillOf('rgba(255, 0, 0, 0.5)')).toBe('var(--bc-map-halo, #fff)')
  })

  it('mixes the color with the ground of the tiles', () => {
    const ctx = flatContext([], { tiles: 'light' })
    drawTiles(ctx)
    const fillOf = fillOverMap(ctx)
    expect(fillOf('rgba(0, 0, 0, 0.5)')).toBe('#7b7b79')
  })
})

describe('groundInk', () => {
  it('suits the region under the point, and is undefined beside the regions', () => {
    const ctx = mapOf(regionsLayer('#000000'))
    const inkAt = groundInk(ctx)
    expect(inkAt(IN_LEFT)).toEqual(BLACK_INK)
    expect(inkAt(IN_RIGHT)).toEqual(BLACK_INK)
    expect(inkAt(BETWEEN)).toBeUndefined()
  })

  it('suits the color a region takes from its value', () => {
    const data: ChartData = { ...DATA, labels: ['LEFT'] }
    const layer: LayerConfig = { kind: 'regions', props: { value: 'Rate', scale: 'categorical', noDataColor: '#000000' } }
    const ctx = mapOf(layer, { colors: ['#ffff00'] }, { data })
    const inkAt = groundInk(ctx)
    expect(inkAt(IN_LEFT)).toEqual({ color: '#333', halo: '#ffff00' })
    expect(inkAt(IN_RIGHT)).toEqual(BLACK_INK)
  })

  it('tells the outline of a region from its bounds', () => {
    const triangle = regionOf('TRIANGLE', [[[0, 0], [50, 0], [0, 50], [0, 0]]])
    const ctx = mapOf(regionsLayer('#000000'), {}, { basemap: flatContext([triangle]).basemap })
    const inkAt = groundInk(ctx)
    expect(inkAt([10, 10])).toEqual(BLACK_INK)
    expect(inkAt([45, 45])).toBeUndefined()
  })

  it('suits the tiles beside the regions', () => {
    const ctx = mapOf(regionsLayer('#000000'), { tiles: 'dark' })
    drawTiles(ctx)
    const inkAt = groundInk(ctx)
    expect(inkAt(IN_LEFT)).toEqual(BLACK_INK)
    expect(inkAt(BETWEEN)).toEqual(DARK_TILE_INK)
  })

  it('suits the tiles seen through a region without a color', () => {
    const ctx = mapOf(regionsLayer('none'), { tiles: 'dark' })
    drawTiles(ctx)
    expect(groundInk(ctx)(IN_LEFT)).toEqual(DARK_TILE_INK)
  })

  it('is undefined over a region that lets the page through', () => {
    const ctx = mapOf(regionsLayer('rgba(0, 0, 0, 0.2)'))
    expect(groundInk(ctx)(IN_LEFT)).toBeUndefined()
  })

  it('is undefined when the column of the regions is missing', () => {
    const ctx = mapOf(regionsLayer('#000000', 'Missing'))
    expect(groundInk(ctx)(IN_LEFT)).toBeUndefined()
  })

  it('ignores the regions the map is not clipped to', () => {
    const ctx = mapOf(regionsLayer('#000000'), { clip: 'LEFT' })
    const inkAt = groundInk(ctx)
    expect(inkAt(IN_LEFT)).toEqual(BLACK_INK)
    expect(inkAt(IN_RIGHT)).toBeUndefined()
  })

  it('ignores the regions a highlight fades', () => {
    const ctx = mapOf(regionsLayer('#000000'), { highlights: [{ target: 'LEFT' }] })
    const inkAt = groundInk(ctx)
    expect(inkAt(IN_LEFT)).toEqual(BLACK_INK)
    expect(inkAt(IN_RIGHT)).toBeUndefined()
  })

  it('ignores every region when the highlight is on a marker', () => {
    const marker: LayerConfig = { kind: 'marker', target: 'Station', props: { at: '10,10' } }
    const ctx = mapOf(regionsLayer('#000000'), { layers: [marker], highlights: [{ target: 'Station' }] })
    expect(groundInk(ctx)(IN_LEFT)).toBeUndefined()
  })

  it('ignores every region when the highlight is on a symbol', () => {
    const series = [{ name: 'Rate', values: [1] }, { name: 'Lon', values: [10] }, { name: 'Lat', values: [10] }]
    const symbols: LayerConfig = { kind: 'symbols', props: { at: 'lonlat', lon: 'Lon', lat: 'Lat', size: 'Rate' } }
    const options = { layers: [symbols], highlights: [{ target: 'Elsewhere' }] }
    const ctx = mapOf(regionsLayer('#000000'), options, { data: { ...DATA, series } })
    expect(groundInk(ctx)(IN_LEFT)).toBeUndefined()
  })

  it('ignores every region when the highlight is on a shape', () => {
    const zone = topology({ zone: LEFT.geometry })
    const geometry: LayerConfig = { kind: 'geometry', target: 'zone', props: { topojson: JSON.stringify(zone) } }
    const area: LayerConfig = { kind: 'area', props: { geometry: 'zone' } }
    const ctx = mapOf(regionsLayer('#000000'), { layers: [geometry, area], highlights: [{ target: 'zone' }] })
    expect(groundInk(ctx)(IN_LEFT)).toBeUndefined()
  })

  it('suits every region when nothing on the map is highlighted', () => {
    const ctx = mapOf(regionsLayer('#000000'), { highlights: [{ target: 'Atlantis' }] })
    expect(groundInk(ctx)(IN_LEFT)).toEqual(BLACK_INK)
  })

  it('finds the regions where the tilt and the reader move them', () => {
    const readerTransform = d3.zoomIdentity.translate(50, 0)
    const ctx = mapOf(regionsLayer('#000000'), { tilt: '60' }, { readerTransform })
    const inkAt = groundInk(ctx)
    expect(inkAt([75, 45])).toEqual(BLACK_INK)
    expect(inkAt([75, 10])).toBeUndefined()
    expect(inkAt([25, 45])).toBeUndefined()
  })
})

describe('labelInk', () => {
  it('suits the region under the point, and the page beside the regions', () => {
    const ctx = mapOf(regionsLayer('#000000'))
    const inkAt = labelInk(ctx)
    expect(inkAt(IN_LEFT)).toEqual(BLACK_INK)
    expect(inkAt(BETWEEN)).toEqual(PAGE_INK)
  })
})
