import { beforeEach, describe, expect, it } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { render as renderSource } from '../../../render/public-render'
import type { ChartData, FrameOptions } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { mapAttribution, withAttribution } from './attribution'
import { loadBasemap } from './basemaps'
import { readMapConfig } from './config'
import { render } from './map'

const NO_DATA: ChartData = { labels: [], values: [] }

function renderedSource(basemap: string, frame?: FrameOptions | null): string | null | undefined {
  const container = document.createElement('div')
  render(container, NO_DATA, { basemap, frame })
  return container.querySelector('.bc-frame-source')?.textContent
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
    expect(renderedSource('world-countries', { source: 'WHO' })).toBe('Source: WHO · Map: Natural Earth')
    expect(renderedSource('gb:FRA-ADM1')).toBe('Source: Map: geoBoundaries')
  })

  it('keeps a frameless map frameless', () => {
    expect(renderedSource('world-countries', null)).toBeUndefined()
  })

  it('credits the basemap in an SVG export', async () => {
    const handle = await renderSource('chart map { source = "WHO" marker "A" { at = "0,0" } }')
    expect(await handle.toSvg()).toContain('Source: WHO · Map: Natural Earth')
  })

  it('leaves the source of other charts alone in an SVG export', async () => {
    const handle = await renderSource('chart bar-vertical { source = "WHO" data { "a" = 1 } }')
    const svg = await handle.toSvg()
    expect(svg).toContain('Source: WHO')
    expect(svg).not.toContain('Map:')
  })
})
