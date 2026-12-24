import { beforeEach, describe, expect, it } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import type { ChartData, ChartOptions } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { render } from './map'

const DATA: ChartData = {
  labels: ['FRA', 'DEU', 'Atlantis'],
  values: [10, 20, 5],
  series: [{ name: 'Rate', values: [10, 20, 5] }],
}
const TWO_BINS = { value: 'Rate', steps: 'quantize', classes: 2 }

describe('regions layer', () => {
  let container: HTMLElement

  const q = (selector: string) => container.querySelector(selector)!
  const region = (id: string) => q(`path.bc-map__region[data-region-id="${id}"]`)
  const fill = (id: string) => region(id).getAttribute('fill')
  const notice = () => q('.bc-map__notice').textContent
  const legendItems = () => [...container.querySelectorAll('g.bc-map__legend__item')]
  const plotTransform = () => q('svg.bc-map > g').getAttribute('transform')!
  const planeClip = () => q('.bc-map__plane').getAttribute('clip-path')!

  function renderMap(props: Record<string, string | number>, options: ChartOptions = {}, data = DATA, transition = false): void {
    const layers = [{ kind: 'regions', props }]
    render(container, data, { basemap: 'world-countries', layers, ...options }, transition)
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  it('fills matched regions from the scale and marks the rest as no data', () => {
    renderMap(TWO_BINS)
    expect(fill('FRA')).not.toBe(fill('DEU'))
    expect(region('FRA').getAttribute('data-legend-key')).toBe('0')
    expect(region('DEU').getAttribute('data-legend-key')).toBe('1')
    expect(region('BRA').classList.contains('bc-map__region--no-data')).toBe(true)
    expect(region('BRA').getAttribute('data-legend-key')).toBe('no-data')
    expect(fill('BRA')).not.toBe(fill('FRA'))
  })

  it('leaves unmatched rows out of the scale', () => {
    renderMap(TWO_BINS)
    expect(legendItems()[0].textContent).toBe('10 – 15')
  })

  it('reports unmatched rows in the notice and still renders', () => {
    renderMap(TWO_BINS)
    expect(notice()).toBe('1 row not matched: Atlantis')
    expect(fill('FRA')).toMatch(/^#/)
  })

  it('keeps the notice inside the plot that the legend leaves', () => {
    renderMap(TWO_BINS)
    const plotHeight = Number(q('clipPath rect').getAttribute('height'))
    expect(plotHeight).toBeLessThan(400)
    expect(Number(q('.bc-map__notice').getAttribute('y'))).toBeLessThan(plotHeight)
  })

  it('shortens a long list of unmatched rows', () => {
    renderMap({}, {}, { labels: ['FRA', 'Aa', 'Bb', 'Cc', 'Dd', 'Ee'], values: [1, 2, 3, 4, 5, 6] })
    expect(notice()).toBe('5 rows not matched: Aa, Bb, Cc and 2 more')
  })

  it('shows a notice when the value column does not exist', () => {
    renderMap({ value: 'Nope' })
    expect(notice()).toBe('Column "Nope" not found')
    expect(fill('FRA')).toContain('--bc-map-land')
    expect(legendItems()).toHaveLength(0)
  })

  it('draws a legend with one item per bin plus No data', () => {
    renderMap(TWO_BINS)
    const keys = legendItems().map(item => item.getAttribute('data-legend-key'))
    expect(keys).toEqual(['0', '1', 'no-data'])
    expect(q('.bc-map__legend__item rect').getAttribute('fill')).toBe(fill('FRA'))
  })

  it('draws a gradient legend for continuous steps', () => {
    renderMap({ value: 'Rate', steps: 'continuous', legendTitle: 'Cases' })
    const gradient = q('.bc-map__legend linearGradient')
    expect(q('.bc-map__legend rect').getAttribute('fill')).toBe(`url(#${gradient.id})`)
    const texts = [...container.querySelectorAll('.bc-map__legend text')].map(text => text.textContent)
    expect(texts).toEqual(['Cases', '10', '20', 'No data'])
  })

  it('hides the legend when legend = false', () => {
    renderMap(TWO_BINS, { legend: false })
    expect(q('.bc-map__legend').childElementCount).toBe(0)
    expect(plotTransform()).toBe('translate(0,0)')
  })

  it('makes room for the legend and keeps a zoomed map out of it', () => {
    renderMap(TWO_BINS, { zoom: '4' })
    expect(plotTransform()).toMatch(/^translate\(0,[2-9]\d/)
    expect(planeClip()).toMatch(/^url/)
  })

  it('keeps the legend room clear when the map is also clipped to a region', () => {
    renderMap(TWO_BINS, { clip: 'FRA' })
    const id = planeClip().slice('url(#'.length, -1)
    expect(q(`clipPath[id="${id}"]`).getAttribute('clip-path')).toMatch(/^url/)
  })

  it('uses noDataColor, stroke and strokeWidth props', () => {
    renderMap({ ...TWO_BINS, noDataColor: '#abcdef', stroke: '#123456', strokeWidth: 2 })
    expect(fill('BRA')).toBe('#abcdef')
    expect(region('FRA').getAttribute('stroke')).toBe('#123456')
    expect(region('FRA').getAttribute('stroke-width')).toBe('2')
    expect(legendItems()[2].querySelector('rect')!.getAttribute('fill')).toBe('#abcdef')
  })

  it('colors categories from a text column', () => {
    const textColumns = [{ name: 'Party', values: ['Red', 'Blue', undefined] }]
    renderMap({ value: 'Party' }, {}, { ...DATA, textColumns })
    expect(region('FRA').getAttribute('data-legend-key')).toBe('Red')
    expect(legendItems().map(item => item.textContent)).toEqual(['Red', 'Blue', 'No data'])
  })

  it('shows the region name and the formatted value in one tooltip, also after a transition', () => {
    const props = { ...TWO_BINS, numberFormat: '|.1f|%' }
    renderMap(props, { tooltips: true })
    renderMap(props, { tooltips: true }, DATA, true)
    const tooltips = document.querySelectorAll('.bc-tooltip')
    expect(tooltips).toHaveLength(1)
    region('FRA').dispatchEvent(new MouseEvent('mouseenter'))
    expect(tooltips[0].textContent).toBe('France: 10.0%')
    region('BRA').dispatchEvent(new MouseEvent('mouseenter'))
    expect(tooltips[0].textContent).toBe('Brazil: No data')
  })

  it('has tooltips unless the chart turns them off', () => {
    const source = (options: string) => `chart map { ${options} regions { } data { FRA = 1 DEU = 2 } }`
    renderChart(container, astToDefinition(parse(source('tooltips = false'))))
    expect(document.querySelectorAll('.bc-tooltip')).toHaveLength(0)
    renderChart(container, astToDefinition(parse(source(''))))
    expect(document.querySelectorAll('.bc-tooltip')).toHaveLength(1)
  })

  describe('between scenes', () => {
    const settleTween = () => new Promise(resolve => setTimeout(resolve, 800))

    function renderScenes(scene: string): () => void {
      const source = `chart map {
        regions { value = "A" steps = "continuous" }
        data {
          series = "A","B","Party"
          "FRA" = 10,30,"Red"
          "DEU" = 20,10,"Blue"
          "ESP" = 30,"","Red"
        }
        scene "next" { ${scene} }
      }`
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      return () => renderChart(container, definition, { sceneIndex: 0, transition: true })
    }

    it('tweens fill and outline together on the same element', async () => {
      const goToScene = renderScenes('zoom = 3 regions { value = "B" }')
      const france = region('FRA')
      const fillBefore = fill('FRA')
      const outlineBefore = france.getAttribute('d')
      goToScene()
      expect(region('FRA')).toBe(france)
      expect(fill('FRA')).toBe(fillBefore)
      await settleTween()
      expect(region('FRA')).toBe(france)
      expect(fill('FRA')).not.toBe(fillBefore)
      expect(france.getAttribute('d')).not.toBe(outlineBefore)
    })

    it('never passes through a broken color on the way to no data', () => {
      const goToScene = renderScenes('regions { value = "B" }')
      goToScene()
      expect(fill('ESP')).toBe('var(--bc-map-no-data, #d9d9d6)')
    })

    it('keeps a category named like a color as the legend key', async () => {
      const goToScene = renderScenes('regions { value = "Party" }')
      goToScene()
      await settleTween()
      expect(region('FRA').getAttribute('data-legend-key')).toBe('Red')
    })

    it('goes back to plain land when a scene hides the layer', async () => {
      const goToScene = renderScenes('regions { visible = false }')
      goToScene()
      await settleTween()
      expect(fill('FRA')).toContain('--bc-map-land')
      expect(region('FRA').hasAttribute('data-legend-key')).toBe(false)
      expect(region('BRA').classList.contains('bc-map__region--no-data')).toBe(false)
    })
  })
})
