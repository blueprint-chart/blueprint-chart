import { beforeEach, describe, expect, it } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import type { ChartData, ChartOptions } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import type { MapContext } from './context'
import { setEmphasis } from './emphasis'
import { render } from './map'

const DATA: ChartData = {
  labels: ['FRA', 'DEU'],
  values: [10, 20],
  series: [{ name: 'Rate', values: [10, 20] }],
}
const REGIONS = { kind: 'regions', props: { value: 'Rate', steps: 'quantize', classes: 2 } }

describe('map emphasis', () => {
  let container: HTMLElement

  const regions = () => [...container.querySelectorAll<SVGPathElement>('path.bc-map__region')]
  const isDimmed = (element: Element) => element.classList.contains('bc-map--dimmed')
  const dimmed = () => regions().filter(isDimmed)
  const legendItem = (key: string) => container.querySelector(`.bc-map__legend__item[data-legend-key="${key}"]`)!
  const label = (id: string) => container.querySelector(`.bc-map__label[data-label-id="${id}"]`)!

  function shownIds(): string[] {
    const shown = regions().filter(region => !isDimmed(region))
    return shown.map(region => region.dataset.regionId!).sort()
  }

  function renderMap(options: ChartOptions = {}): void {
    render(container, DATA, { basemap: 'world-countries', layers: [REGIONS], ...options })
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  it('setEmphasis dims the marks left out, also without a stylesheet, and clears with an empty set', () => {
    renderMap()
    const ctx = { svg: container.querySelector('svg')! } as unknown as MapContext
    setEmphasis(ctx, new Set(['FRA']))
    expect(shownIds()).toEqual(['FRA'])
    expect(dimmed()[0].getAttribute('opacity')).toBe('0.25')
    setEmphasis(ctx, new Set())
    expect(dimmed()).toHaveLength(0)
    expect(container.querySelector('[data-emphasis-id][opacity]')).toBeNull()
  })

  it.each([
    ['hovering', 'mouseenter', 'mouseleave'],
    ['focusing', 'focus', 'blur'],
  ])('%s a legend item dims the regions of other bins and restores on leave', (_, enter, leave) => {
    renderMap()
    expect(legendItem('0').getAttribute('tabindex')).toBe('0')
    legendItem('0').dispatchEvent(new Event(enter))
    expect(shownIds()).toEqual(['FRA'])
    legendItem('0').dispatchEvent(new Event(leave))
    expect(dimmed()).toHaveLength(0)
  })

  it('highlight "FRA" dims every other region', () => {
    renderMap({ highlights: [{ target: 'FRA' }] })
    expect(shownIds()).toEqual(['FRA'])
  })

  it('outlines a highlighted region of the lightest class, and keeps the color of its data', () => {
    const region = (id: string) => container.querySelector(`[data-region-id="${id}"]`)!
    const outlineOf = (id: string) => [region(id).getAttribute('stroke'), region(id).getAttribute('stroke-width')]
    renderMap()
    const fill = region('FRA').getAttribute('fill')
    const border = outlineOf('FRA')
    renderMap({ highlights: [{ target: 'France' }] })
    expect(region('FRA').getAttribute('fill')).toBe(fill)
    expect(outlineOf('FRA')).toEqual(['var(--bc-text-color, #555)', '1.5'])
    expect(outlineOf('DEU')).toEqual(border)
    renderMap()
    expect(outlineOf('FRA')).toEqual(border)
  })

  it('outlines highlighted land, and never thinner than the borders', () => {
    const france = () => container.querySelector('[data-region-id="FRA"]')!
    renderMap({ layers: [], highlights: [{ target: 'FRA' }] })
    expect(france().getAttribute('stroke-width')).toBe('1.5')
    const bordered = { ...REGIONS, props: { ...REGIONS.props, strokeWidth: '3' } }
    renderMap({ layers: [bordered], highlights: [{ target: 'FRA' }] })
    expect(france().getAttribute('stroke-width')).toBe('3')
  })

  it('draws the outline of a highlighted region above the borders of its neighbors, from scene to scene', async () => {
    const scene = (highlights: ChartOptions['highlights'], transition: boolean) => {
      render(container, DATA, { basemap: 'world-countries', layers: [REGIONS], highlights }, transition)
    }
    const lastIds = (count: number) => regions().slice(-count).map(region => region.dataset.regionId).sort()
    const patterns = () => container.querySelector('.bc-map__patterns')!
    scene([{ target: 'NER' }, { target: 'France' }], false)
    expect(lastIds(2)).toEqual(['FRA', 'NER'])
    expect(patterns().previousElementSibling).toBe(regions().at(-1))
    scene([{ target: 'MLI' }], true)
    await new Promise(resolve => setTimeout(resolve, 800))
    expect(lastIds(1)).toEqual(['MLI'])
    expect(patterns().previousElementSibling).toBe(regions().at(-1))
  })

  it('keeps the outline of a region of a few pixels thin, so that its color stays visible', () => {
    const widthOf = (id: string) => {
      const region = container.querySelector(`[data-region-id="${id}"]`)!
      return Number(region.getAttribute('stroke-width'))
    }
    const highlights = [{ target: 'LUX' }, { target: 'RUS' }]
    renderMap({ highlights })
    expect(widthOf('LUX')).toBeLessThan(1)
    expect(widthOf('LUX')).toBeGreaterThanOrEqual(0.5)
    expect(widthOf('RUS')).toBe(1.5)
    renderMap({ highlights, center: '6.1,49.8', zoom: '7' })
    expect(widthOf('LUX')).toBe(1.5)
  })

  it.each(['regions', 'land'])('says that the color of a highlight is not drawn on %s', (kind) => {
    const layers = kind === 'regions' ? [REGIONS] : []
    const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
    renderMap({ layers, colorizes: [{ target: 'FRA', color: '#00aa00' }] })
    expect(notice()).toBe('1 color not drawn on maps: FRA')
    renderMap({ layers, highlights: [{ target: 'FRA' }] })
    expect(notice()).toBe('')
  })

  it('highlight accepts a name as well as a code, and several highlights add up', () => {
    renderMap({ highlights: [{ target: 'FRA' }, { target: 'Germany' }] })
    expect(shownIds()).toEqual(['DEU', 'FRA'])
  })

  it('ignores a highlight that names no region', () => {
    renderMap({ highlights: [{ target: 'Atlantis' }] })
    expect(dimmed()).toHaveLength(0)
  })

  it('leaving a legend item goes back to the highlights', () => {
    renderMap({ highlights: [{ target: 'FRA' }] })
    legendItem('1').dispatchEvent(new Event('mouseenter'))
    expect(shownIds()).toEqual(['DEU'])
    legendItem('1').dispatchEvent(new Event('mouseleave'))
    expect(shownIds()).toEqual(['FRA'])
  })

  it('highlights plain land, without a regions layer or a legend', () => {
    renderMap({ layers: [], legend: false, highlights: [{ target: 'FRA' }] })
    expect(shownIds()).toEqual(['FRA'])
  })

  it('dims the pattern and the label of a dimmed region with it', () => {
    const pattern = { kind: 'pattern', target: 'DEU', props: {} }
    const labelled = { ...REGIONS, props: { ...REGIONS.props, labels: 'name' } }
    renderMap({ layers: [labelled, pattern], center: '4,46', zoom: '5', legend: false, highlights: [{ target: 'FRA' }] })
    const hatch = container.querySelector('.bc-map__region-pattern')!
    expect(isDimmed(hatch)).toBe(true)
    expect(isDimmed(label('DEU'))).toBe(true)
    expect(isDimmed(label('FRA'))).toBe(false)
  })

  it('dims the code of a dimmed tile with it', async () => {
    await loadBasemap('us-states-hex')
    renderMap({ basemap: 'us-states-hex', layers: [], highlights: [{ target: 'California' }] })
    const codes = [...container.querySelectorAll('.bc-map__tile-label')]
    const shownCodes = codes.filter(code => !isDimmed(code))
    expect(shownCodes.map(code => code.textContent)).toEqual(['CA'])
  })

  it('follows the highlight of each scene', () => {
    const source = `chart map {
      regions { value = "Rate" }
      data {
        series = "Rate"
        "FRA" = 10
        "DEU" = 20
      }
      scene "one" { highlight "FRA" }
      scene "two" { title = "Everything" }
    }`
    const definition = astToDefinition(parse(source))
    renderChart(container, definition)
    expect(dimmed()).toHaveLength(0)
    renderChart(container, definition, { sceneIndex: 0, transition: true })
    expect(shownIds()).toEqual(['FRA'])
    renderChart(container, definition, { sceneIndex: 1, transition: true })
    expect(dimmed()).toHaveLength(0)
  })
})
