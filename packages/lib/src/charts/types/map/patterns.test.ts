import { beforeEach, describe, expect, it } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { render as renderPublic } from '../../../render/public-render'
import { renderChart } from '../../../render/render-chart'
import type { ChartData, LayerConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { render } from './map'

const DATA: ChartData = {
  labels: ['FRA', 'DEU', 'ESP', 'ITA'],
  values: [10, 20, 30, 40],
  series: [{ name: 'Rate', values: [10, 20, 30, 40] }, { name: 'Flag', values: [1, 0, NaN, 0] }],
  textColumns: [{ name: 'Estimated', values: ['yes', 'false', undefined, 'No'] }],
}

describe('pattern layer', () => {
  let container: HTMLElement

  const overlays = () => [...container.querySelectorAll('path.bc-map__region-pattern')]
  const overlayIds = () => overlays().map(path => path.getAttribute('data-region-id'))
  const patterns = () => {
    const fills = new Set(overlays().map(path => path.getAttribute('fill')))
    return [...container.querySelectorAll('defs pattern')].filter(({ id }) => fills.has(`url(#${id})`))
  }
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
  const outline = (id: string) => container.querySelector(`path.bc-map__region[data-region-id="${id}"]`)!.getAttribute('d')

  function renderLayers(...layers: LayerConfig[]): void {
    render(container, DATA, { basemap: 'world-countries', layers })
  }

  function regions(props: LayerConfig['props'] = {}): LayerConfig {
    return { kind: 'regions', props: { value: 'Rate', ...props } }
  }

  function pattern(target: string, props: LayerConfig['props'] = {}): LayerConfig {
    return { kind: 'pattern', target, props }
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  it.each(['Estimated', 'Flag'])('hatches the regions whose %s cell is truthy', (column) => {
    renderLayers(regions({ pattern: column }))
    expect(overlayIds()).toEqual(['FRA'])
    const [france] = overlays()
    expect(france.getAttribute('fill')).toBe(`url(#${patterns()[0].id})`)
    expect(france.getAttribute('d')).toBe(outline('FRA'))
    expect(france.closest('[pointer-events="none"]')).not.toBeNull()
  })

  it('pattern "FRA" { type = "dots" } hatches one region and reuses one <pattern> def', () => {
    const dots = { type: 'dots', color: '#333' }
    renderLayers(pattern('FRA', dots))
    expect(overlayIds()).toEqual(['FRA'])
    renderLayers(pattern('FRA', dots), pattern('Germany', dots))
    expect(overlayIds()).toEqual(['FRA', 'DEU'])
    expect(patterns()).toHaveLength(1)
    expect(patterns()[0].querySelector('circle')!.getAttribute('fill')).toBe('#333')
  })

  it('lets a pattern block replace the hatching from the column', () => {
    renderLayers(regions({ pattern: 'Estimated' }), pattern('FRA', { type: 'cross', color: '#f00' }))
    expect(overlayIds()).toEqual(['FRA'])
    expect(patterns()).toHaveLength(1)
    expect(patterns()[0].querySelectorAll('rect')).toHaveLength(2)
  })

  it('contrasts with the region fill when no color is given', () => {
    renderLayers(regions({ steps: 'quantize', classes: 2 }), pattern('FRA'), pattern('ITA'), pattern('BRA'))
    const colors = patterns().map(({ firstElementChild }) => firstElementChild!.getAttribute('fill'))
    expect(colors.sort()).toEqual(['#333', '#fff', 'var(--bc-map-tile-label, #333)'])
  })

  it('suggests the nearest pattern column', () => {
    renderLayers(regions({ pattern: 'Estimate' }))
    expect(notice()).toBe('Column "Estimate" not found. Did you mean "Estimated"?')
  })

  it('reports an unknown column or region', () => {
    renderLayers(regions({ pattern: 'Nope' }), pattern('Atlantis'))
    expect(notice()).toContain('Column "Nope" not found')
    expect(notice()).toContain('Region "Atlantis" not found')
    expect(overlays()).toHaveLength(0)
  })

  it('stays above regions that enter during a scene change', async () => {
    await loadBasemap('us-states')
    const source = `chart map {
      basemap = "us-states"
      data { FRA = 1 }
      scene "next" { basemap = "world-countries" pattern "FRA" { } }
    }`
    const definition = astToDefinition(parse(source))
    renderChart(container, definition)
    renderChart(container, definition, { sceneIndex: 0, transition: true })
    const plane = container.querySelector('.bc-map__plane')!
    expect(outline('FRA')).toBeTruthy()
    expect(overlayIds()).toEqual(['FRA'])
    expect(plane.lastElementChild!.contains(overlays()[0])).toBe(true)
  })

  it('patterns survive SVG export', async () => {
    const handle = await renderPublic('chart map { regions { } pattern "FRA" { type = "hatch" color = "#333" } data { FRA = 1 } }')
    const svg = await handle.toSvg()
    const id = svg.match(/<pattern[^>]* id="([^"]+)"/)?.[1] ?? 'missing'
    expect(svg).toContain('<pattern')
    expect(svg).toContain(`url(#${id})`)
  })
})
