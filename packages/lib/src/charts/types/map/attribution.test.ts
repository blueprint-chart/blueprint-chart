import { beforeEach, describe, expect, it } from 'vitest'
import { settleAssets } from '../../../render/assets'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { render as renderSource } from '../../../render/public-render'
import type { ChartData, ChartOptions, FrameOptions, LayerConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { mapAttribution, withAttribution } from './attribution'
import { inlineBasemap, loadBasemap } from './basemaps'
import { readMapConfig } from './config'
import { render } from './map'

const NO_DATA: ChartData = { labels: [], values: [] }
const TILES_CREDIT = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap'

function renderedSourceLine(basemap: string, frame?: FrameOptions | null): Element | null {
  const container = document.createElement('div')
  render(container, NO_DATA, { basemap, frame })
  return container.querySelector('.bc-frame-source')
}

function renderedSource(basemap: string, frame?: FrameOptions | null): string | null | undefined {
  return renderedSourceLine(basemap, frame)?.textContent
}

describe('map attribution', () => {
  beforeEach(() => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
  })

  it('credits each source once', () => {
    expect(withAttribution('Eurostat', ['Natural Earth'])).toBe('Eurostat · Map: Natural Earth')
    expect(withAttribution(undefined, ['geoBoundaries', 'geoBoundaries'])).toBe('Map: geoBoundaries')
  })

  it('leaves the source alone without a credit', () => {
    expect(withAttribution('Eurostat', [])).toBe('Eurostat')
    expect(withAttribution(undefined, [])).toBe('')
  })

  it('credits the basemap, loaded or not', async () => {
    const config = readMapConfig({ basemap: 'world-countries' })
    const basemap = await loadBasemap('world-countries')
    expect(mapAttribution(config, basemap)).toEqual(['Natural Earth'])
    expect(mapAttribution(config, undefined)).toEqual(['Natural Earth'])
  })

  it('credits nothing for an unknown basemap', () => {
    const config = readMapConfig({ basemap: 'nope' })
    expect(mapAttribution(config, undefined)).toEqual([])
  })

  it('the rendered source line includes the basemap credit from the first render', () => {
    expect(renderedSource('world-countries', { source: 'WHO' })).toBe('Source: WHO\u00A0· Map: Natural Earth')
  })

  it('credits nothing for a geometry uploaded with the chart', () => {
    const topojson = '{"type":"Topology","arcs":[],"objects":{"a":{"type":"Point","coordinates":[2,48]}}}'
    const layers = [{ kind: 'geometry', target: 'stops', props: { topojson } }]
    const config = readMapConfig({ basemap: 'geometry:stops', layers })
    const basemap = inlineBasemap(config, 'stops')
    expect(mapAttribution(config, basemap)).toEqual([])
  })

  it('credits a hosted geography, without a source prefix when there is no source', () => {
    setAssetLoader(() => new Promise(() => {}))
    expect(renderedSource('gb:FRA-ADM1')).toBe('Map: geoBoundaries')
  })

  it('links the source, not the map credit', () => {
    const line = renderedSourceLine('world-countries', { source: 'WHO', sourceUrl: 'https://who.int' })
    const link = line?.querySelector('a')
    expect(link?.textContent).toBe('WHO')
    expect(line?.textContent).toBe('Source: WHO\u00A0· Map: Natural Earth')
  })

  it('does not link the map credit to a source URL left without a source', () => {
    const line = renderedSourceLine('world-countries', { sourceUrl: 'https://who.int' })
    expect(line?.querySelector('a')).toBeNull()
    expect(line?.textContent).toBe('Map: Natural Earth')
  })

  it('keeps a frameless map frameless', () => {
    expect(renderedSource('world-countries', null)).toBeUndefined()
  })

  it('credits the basemap in an SVG export', async () => {
    const handle = await renderSource('chart map { source = "WHO" marker "A" { at = "0,0" } }')
    expect(await handle.toSvg()).toContain('Source: WHO · Map: Natural Earth')
  })

  it.each([
    ['a layer uses places', 'world-countries', { at: 'place' }, ['Natural Earth', 'GeoNames']],
    ['symbols are on regions', 'world-countries', {}, ['Natural Earth']],
    ['symbols are placed by coordinates', 'world-countries', { at: 'lonlat' }, ['Natural Earth']],
    ['the layer is hidden', 'world-countries', { at: 'place', visible: 'false' }, ['Natural Earth']],
    ['a tile map leaves the places out', 'us-states-hex', { at: 'place' }, ['Blueprint Chart']],
  ])('credits GeoNames only for places: %s', (_, basemap, props, credits) => {
    const config = readMapConfig({ basemap, layers: [{ kind: 'symbols', props }] })
    expect(mapAttribution(config, undefined)).toEqual(credits)
  })

  it.each([
    ['over a basemap', 'world-countries', 'light', ['Natural Earth', TILES_CREDIT]],
    ['alone', 'none', 'dark', [TILES_CREDIT]],
    ['turned off', 'none', 'none', []],
    ['left out of a planar basemap', 'us-states-hex', 'light', ['Blueprint Chart']],
  ])('credits the background tiles: %s', (_, basemap, tiles, credits) => {
    const config = readMapConfig({ basemap, tiles })
    expect(mapAttribution(config, undefined)).toEqual(credits)
  })

  it.each([
    ['by default', 'nuts-2', {}, ['© EuroGeographics', 'Natural Earth']],
    ['from the catalog', 'world-countries', { basemap: 'gb:FRA-ADM1' }, ['Natural Earth', 'geoBoundaries']],
    ['uploaded', 'world-countries', { basemap: 'geometry:zone' }, ['Natural Earth']],
    ['hidden', 'nuts-2', { visible: 'false' }, ['© EuroGeographics']],
    ['made of tiles, which is not drawn', 'nuts-2', { basemap: 'us-states-hex' }, ['© EuroGeographics']],
    ['on a tile map, which is not drawn', 'us-states-hex', {}, ['Blueprint Chart']],
  ])('credits the basemap of an inset: %s', (_, basemap, props, credits) => {
    const config = readMapConfig({ basemap, layers: [{ kind: 'inset', props }] })
    expect(mapAttribution(config, undefined)).toEqual(credits)
  })

  it('waits for the places and credits GeoNames in an SVG export', async () => {
    const handle = await renderSource('chart map { symbols { at = "place" } data { "Paris" = 1 } }')
    const svg = await handle.toSvg()
    expect(svg).toContain('Map: Natural Earth, GeoNames')
    expect(svg).toContain('data-emphasis-id="Paris"')
    expect(svg).not.toContain('Loading places')
  })

  it('has no source prefix in an SVG export without a source', async () => {
    const handle = await renderSource('chart map { marker "A" { at = "0,0" } }')
    const svg = await handle.toSvg()
    expect(svg).toContain('Map: Natural Earth')
    expect(svg).not.toContain('Source:')
  })

  it('leaves the source of other charts alone in an SVG export', async () => {
    const handle = await renderSource('chart bar-vertical { source = "WHO" data { "a" = 1 } }')
    const svg = await handle.toSvg()
    expect(svg).toContain('Source: WHO')
    expect(svg).not.toContain('Map:')
  })

  describe('once the map is drawn', () => {
    const WORLD_FILE = 'world-countries.json'
    const CHOROPLETH: ChartData = { labels: ['FRA'], values: [1] }
    const RELIEF: ChartOptions = { relief: true, projection: 'mercator', center: '10,46', zoom: '5' }
    let container: HTMLElement

    const source = () => container.querySelector('.bc-frame-source')?.textContent
    const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
    const inset = (basemap: string): LayerConfig => ({ kind: 'inset', props: { basemap } })

    async function draw(options: ChartOptions, data = NO_DATA): Promise<void> {
      render(container, data, options)
      let wasPending = true
      while (wasPending) {
        wasPending = await settleAssets(container)
        await Promise.resolve()
      }
    }

    beforeEach(() => {
      setAssetLoader(file => file === WORLD_FILE ? loadGeoAsset(file) : Promise.reject(new Error('404')))
      container = document.createElement('div')
      container.dataset.bcContentWidth = '640'
      container.dataset.bcContentHeight = '400'
      document.body.replaceChildren(container)
    })

    it.each([
      ['nope', 'Map: Natural Earth'],
      ['gb:ZZZ-ADM1', 'Map: Natural Earth, geoBoundaries'],
      ['us-states', 'Map: Natural Earth, US Census Bureau'],
    ])('credits nothing for an inset that is not drawn: %s', async (basemap, pendingCredit) => {
      const drawn = draw({ layers: [inset(basemap)], frame: { source: 'WHO' } })
      expect(source()).toBe(`Source: WHO\u00A0· ${pendingCredit}`)
      await drawn
      expect(container.querySelector('.bc-map__inset')).toBeNull()
      expect(source()).toBe('Source: WHO\u00A0· Map: Natural Earth')
    })

    it('leaves the credit of a missing inset out of an SVG export', async () => {
      const handle = await renderSource('chart map { inset { basemap = "gb:ZZZ-ADM1" } }')
      const svg = await handle.toSvg()
      expect(svg).toContain('Map: Natural Earth')
      expect(svg).not.toContain('geoBoundaries')
    })

    it.each([['set', '2'], ['of the whole world', undefined]])('credits no terrain below the zoom relief needs: %s', async (_, zoom) => {
      await draw({ ...RELIEF, zoom })
      expect(notice()).toBe('Relief needs a zoom of 3 or more')
      expect(source()).toBe('Map: Natural Earth')
    })

    it('keeps the source line in place when its credit stays the same', async () => {
      const link = () => container.querySelector('.bc-frame-source a')
      const drawn = draw({ frame: { source: 'WHO', sourceUrl: 'https://who.int' } })
      const pendingLink = link()
      expect(pendingLink).not.toBeNull()
      await drawn
      expect(container.querySelector('.bc-map__region')).not.toBeNull()
      expect(link()).toBe(pendingLink)
    })

    it('leaves no source line when nothing is left to credit', async () => {
      await draw({ ...RELIEF, basemap: 'none', zoom: '2' })
      expect(source()).toBeUndefined()
    })

    it('says that colored regions hide the relief, and credits no terrain', async () => {
      await draw({ ...RELIEF, center: '10,49', zoom: '7', layers: [{ kind: 'regions', props: {} }] }, CHOROPLETH)
      expect(notice()).toBe('Colored regions hide the relief')
      expect(source()).toBe('Map: Natural Earth')
    })
  })
})
