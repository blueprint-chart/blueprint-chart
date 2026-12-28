import * as d3 from 'd3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { render } from './map'
import { scaleBarSpec } from './scale-bar'
import { goOffline, settleMap, stubTileServer } from './test-helpers'
import { TILE_STYLES } from './tiles/tile-style'

const SIZE: [number, number] = [640, 400]
const NO_DATA: ChartData = { labels: [], values: [] }
const PARIS: ChartOptions = { basemap: 'none', scaleBar: true, center: '2.35,48.86', zoom: '14' }
const PARIS_ON_WORLD: ChartOptions = { ...PARIS, basemap: 'world-countries', projection: 'mercator' }
const NOTICE_LINE_PX = 15

function viewAt(center: [number, number], zoom: number): d3.GeoProjection {
  const scale = 256 * 2 ** zoom / (2 * Math.PI)
  return d3.geoMercator().scale(scale).center(center).translate([SIZE[0] / 2, SIZE[1] / 2])
}

describe('scaleBarSpec', () => {
  it('picks round distances', () => {
    const street = scaleBarSpec(viewAt([2.35, 48.86], 14), SIZE)
    expect(street.label).toBe('500 m')
    expect(street.meters).toBe(500)
    expect(street.px).toBeLessThanOrEqual(120)
    const country = scaleBarSpec(viewAt([2.35, 48.86], 5), SIZE)
    expect(country.label).toBe('200 km')
    expect(country.px).toBeLessThanOrEqual(120)
  })

  it('writes thousands of kilometers with a separator', () => {
    const { label } = scaleBarSpec(viewAt([0, 0], 4), SIZE)
    expect(label).toBe('1,000 km')
  })

  it('stays within the width asked for', () => {
    const { px, label } = scaleBarSpec(viewAt([2.35, 48.86], 14), SIZE, 40)
    expect(px).toBeLessThanOrEqual(40)
    expect(label).toBe('200 m')
  })

  it('uses the latitude of the map centre', () => {
    const equator = scaleBarSpec(viewAt([0, 0], 12), SIZE)
    const north = scaleBarSpec(viewAt([0, 60], 12), SIZE)
    const ratio = (equator.meters / equator.px) / (north.meters / north.px)
    expect(ratio).toBeCloseTo(2, 1)
  })
})

describe('scale bar', () => {
  let container: HTMLElement

  const bar = () => container.querySelector('.bc-map__overlay > g.bc-map__scale-bar')

  function origin(): [number, number] {
    const transform = bar()!.getAttribute('transform')!
    const [x, y] = transform.match(/-?[\d.]+/g)!.map(Number)
    return [x, y]
  }

  async function draw(options: ChartOptions, layers: LayerConfig[] = [], data = NO_DATA): Promise<void> {
    render(container, data, { ...options, layers })
    await settleMap(container)
  }

  beforeEach(() => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    container = document.createElement('div')
    container.dataset.bcContentWidth = '640'
    container.dataset.bcContentHeight = '400'
    document.body.replaceChildren(container)
  })

  it('draws a bar and a label, readable over any basemap', async () => {
    await draw(PARIS)
    const label = bar()!.querySelector('text')!
    expect(label.textContent).toBe('500 m')
    expect(label.getAttribute('stroke')).toContain('--bc-map-halo')
    expect(label.getAttribute('paint-order')).toBe('stroke')
    const [halo, line] = [...bar()!.querySelectorAll('path')]
    expect(halo.getAttribute('stroke')).toContain('--bc-map-halo')
    expect(line.getAttribute('stroke')).toContain('--bc-text-color')
    expect(line.getAttribute('d')).toBe(halo.getAttribute('d'))
    const [x, y] = origin()
    expect(x).toBeLessThan(20)
    expect(y).toBeGreaterThan(200)
  })

  it('takes the colors of the tiles it stands on', async () => {
    stubTileServer()
    await draw({ ...PARIS, tiles: 'dark' })
    vi.unstubAllGlobals()
    const label = bar()!.querySelector('text')!
    expect(label.getAttribute('stroke')).toBe(TILE_STYLES.dark.background)
    expect(label.getAttribute('fill')).toBe(TILE_STYLES.dark.labelColor)
  })

  it('takes the colors of the page when no tile is drawn', async () => {
    goOffline()
    await draw({ ...PARIS, tiles: 'dark' })
    vi.unstubAllGlobals()
    const label = bar()!.querySelector('text')!
    expect(label.getAttribute('stroke')).toContain('--bc-map-halo')
    expect(label.getAttribute('fill')).toContain('--bc-text-color')
  })

  it('is off by default', async () => {
    await draw({ ...PARIS, scaleBar: undefined })
    expect(container.querySelector('.bc-map__overlay')).not.toBeNull()
    expect(bar()).toBeNull()
  })

  it.each<[string, ChartOptions]>([
    ['a planar basemap', { basemap: 'us-states-hex' }],
    ['a world view', { basemap: 'world-countries' }],
    ['a zoom just below 4', { ...PARIS, zoom: '3.9' }],
    ['the composite US projection, which shrinks Alaska', { basemap: 'us-states', projection: 'albers-usa' }],
  ])('is hidden on %s, where a single scale would be wrong', async (_, options) => {
    await draw({ ...options, scaleBar: true })
    expect(container.querySelector('.bc-map__overlay')).not.toBeNull()
    expect(bar()).toBeNull()
  })

  it('is drawn at zoom 4 exactly', async () => {
    await draw({ ...PARIS, zoom: '4' })
    expect(bar()).not.toBeNull()
  })

  it('stands above the notice', async () => {
    await draw(PARIS_ON_WORLD)
    const [, bottom] = origin()
    await draw({ ...PARIS_ON_WORLD, fit: 'Nowhere' })
    expect(container.querySelectorAll('.bc-map__notice tspan')).toHaveLength(1)
    expect(origin()[1]).toBe(bottom - NOTICE_LINE_PX)
  })

  it('leaves its corner to an inset, or to a legend', async () => {
    await draw(PARIS, [{ kind: 'inset', props: { position: 'bottom-left' } }])
    expect(origin()[0]).toBeGreaterThan(320)
    expect(origin()[1]).toBeGreaterThan(200)
    const options: ChartOptions = { ...PARIS_ON_WORLD, legendPosition: 'bottom-left' as ChartOptions['legendPosition'] }
    const values = { labels: ['FRA', 'DEU'], values: [1, 2] }
    const layers = [{ kind: 'regions', props: {} }, { kind: 'inset', props: {} }]
    await draw(options, layers, values)
    expect(origin()[0]).toBeLessThan(20)
    expect(origin()[1]).toBeLessThan(200)
  })
})
