import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { settleAssets } from '../../../render/assets'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { loadGazetteer } from './gazetteer'
import { render } from './map'

type Props = LayerConfig['props']

const COUNTRIES: ChartData = {
  labels: ['DEU', 'FRA', 'ESP'],
  values: [25, 100, 50],
  series: [
    { name: 'Population', values: [25, 100, 50] },
    { name: 'Growth', values: [1, 2, 3] },
  ],
}
const CITIES: ChartData = {
  labels: ['Paris', 'Tokyo'],
  values: [2.35, 139.7],
  series: [
    { name: 'Lon', values: [2.35, 139.7] },
    { name: 'Lat', values: [48.85, 35.7] },
    { name: 'Magnitude', values: [4, 1] },
  ],
}
const QUAKES: ChartData = {
  labels: ['Quake', 'Quake', 'Other'],
  values: [2.35, 139.7, 13.4],
  series: [
    { name: 'Lon', values: [2.35, 139.7, 13.4] },
    { name: 'Lat', values: [48.85, 35.7, 52.5] },
    { name: 'Magnitude', values: [4, 2, 1] },
  ],
}
const BY_POPULATION: Props = { size: 'Population' }
const BY_LONLAT: Props = { at: 'lonlat', lon: 'Lon', lat: 'Lat', size: 'Magnitude' }

let lastContext: MapContext

describe('symbols layer', () => {
  let container: HTMLElement

  const q = (selector: string) => container.querySelector(selector)!
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const symbols = () => all('g.bc-map__symbols > g.bc-map__symbol')
  const symbol = (id: string) => q(`g.bc-map__symbol[data-emphasis-id="${id}"]`)
  const circle = (id: string) => symbol(id).querySelector('circle')!
  const radius = (id: string) => Number(circle(id).getAttribute('r'))
  const ids = () => symbols().map(element => element.getAttribute('data-emphasis-id'))
  const notice = () => q('.bc-map__notice').textContent
  const isDimmed = (element: Element) => element.classList.contains('bc-map--dimmed')
  const legendItem = (label: string) => all('.bc-map__legend__item').find(item => item.textContent === label)!

  function positionOf(element: Element): [number, number] {
    const [x, y] = element.getAttribute('transform')!.match(/-?[\d.]+/g)!
    return [Number(x), Number(y)]
  }

  function bboxOf(regionId: string) {
    const outline = q(`path.bc-map__region[data-region-id="${regionId}"]`).getAttribute('d')!
    const points = outline.match(/-?[\d.]+,-?[\d.]+/g)!.map(point => point.split(',').map(Number))
    const xs = points.map(([x]) => x)
    const ys = points.map(([, y]) => y)
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
  }

  function renderLayers(layers: LayerConfig[], data: ChartData, options: ChartOptions = {}): void {
    render(container, data, { basemap: 'world-countries', layers, ...options })
  }

  function renderSymbols(props: Props, data = COUNTRIES, options: ChartOptions = {}): void {
    renderLayers([{ kind: 'symbols', props }], data, options)
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    registerMapLayer('test-context', (ctx) => {
      lastContext = ctx
    }, 90, true)
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  describe('placement', () => {
    it('places symbols at region centres by default', () => {
      renderSymbols(BY_POPULATION, COUNTRIES, { center: '5,48', zoom: '4' })
      const [x, y] = positionOf(symbol('FRA'))
      const { left, right, top, bottom } = bboxOf('FRA')
      expect(x).toBeGreaterThan(left)
      expect(x).toBeLessThan(right)
      expect(y).toBeGreaterThan(top)
      expect(y).toBeLessThan(bottom)
      const [lon, lat] = lastContext.projection.invert!([x, y])!
      expect(lon).toBeCloseTo(2.5, 0)
      expect(Math.abs(lat - 46.5)).toBeLessThan(1)
    })

    it('places symbols from lon/lat columns', () => {
      renderSymbols(BY_LONLAT, CITIES)
      const [x, y] = lastContext.projection([2.35, 48.85])!
      expect(positionOf(symbol('Paris'))[0]).toBeCloseTo(x, 3)
      expect(positionOf(symbol('Paris'))[1]).toBeCloseTo(y, 3)
    })

    it('places symbols on the tiles of a planar basemap', async () => {
      await loadBasemap('us-states-hex')
      renderSymbols({}, { labels: ['California', 'Texas'], values: [10, 20] }, { basemap: 'us-states-hex' })
      expect(symbols()).toHaveLength(2)
      expect(notice()).toBe('')
    })

    it('skips rows with bad or out-of-projection coordinates and says so', () => {
      const source = `chart map {
        projection = "albers-usa"
        symbols { at = "lonlat" lon = "Lon" lat = "Lat" size = "Size" }
        data {
          series = "Lon","Lat","Size"
          "Denver" = -105,39.7,5
          "Typo" = -100,"abc",5
          "Far" = 200,40,5
          "Paris" = 2.35,48.85,5
        }
      }`
      renderChart(container, astToDefinition(parse(source)))
      expect(ids()).toEqual(['Denver'])
      expect(notice()).toContain('3 rows could not be placed')
      expect(container.innerHTML).not.toContain('NaN')
    })

    it('says nothing about symbols a zoomed view or a globe leaves out of sight', () => {
      renderSymbols(BY_LONLAT, CITIES, { center: '2,48', zoom: '6' })
      expect(ids()).toEqual(['Paris'])
      expect(notice()).toBe('')
      renderSymbols(BY_LONLAT, CITIES, { projection: 'orthographic', center: '2,48' })
      expect(notice()).toBe('')
    })

    it('skips unmatched regions with the same notice as the regions layer', () => {
      const data = { labels: ['FRA', 'Atlantis'], values: [1, 2] }
      const layers = [{ kind: 'regions', props: {} }, { kind: 'symbols', props: {} }]
      renderLayers(layers, data)
      expect(ids()).toEqual(['FRA'])
      expect(notice()).toBe('1 row not matched: Atlantis')
      renderSymbols({}, data)
      expect(notice()).toBe('1 row not matched: Atlantis')
    })

    it.each<[string, Props]>([
      ['Column "Nope" not found', { size: 'Nope' }],
      ['Column "Nope" not found', { ...BY_LONLAT, lat: 'Nope' }],
      ['Symbols need a lon column', { at: 'lonlat', lat: 'Lat', size: 'Magnitude' }],
      ['Symbols need a size column', { at: 'lonlat', lon: 'Lon', lat: 'Lat' }],
    ])('says "%s" for %o', (message, props) => {
      renderSymbols(props, CITIES)
      expect(notice()).toBe(message)
      expect(symbols()).toHaveLength(0)
    })

    it('leaves out the regions a clipped map hides', () => {
      renderSymbols(BY_POPULATION, COUNTRIES, { clip: 'FRA' })
      expect(ids()).toEqual(['FRA'])
    })

    it('keeps the symbols placed by coordinates outside the region a map is clipped to', () => {
      renderSymbols(BY_LONLAT, CITIES, { clip: 'FRA', center: '80,40', zoom: '1' })
      expect(ids()).toEqual(['Paris', 'Tokyo'])
      expect(notice()).toBe('')
    })

    it('draws every row placed by coordinates when some share a label', () => {
      renderSymbols(BY_LONLAT, QUAKES)
      expect(ids()).toEqual(['Quake', 'Quake', 'Other'])
      expect(symbols().map(element => element.querySelectorAll('circle').length)).toEqual([1, 1, 1])
      expect(all('g.bc-map__symbols > circle')).toHaveLength(0)
      const [paris, tokyo] = symbols()
      expect(positionOf(paris)).not.toEqual(positionOf(tokyo))
    })

    it('crop = data frames the symbols placed by coordinates', () => {
      const capitals: ChartData = {
        labels: ['Paris', 'Berlin'],
        values: [2.35, 13.4],
        series: [{ name: 'Lon', values: [2.35, 13.4] }, { name: 'Lat', values: [48.85, 52.5] }, { name: 'Magnitude', values: [1, 1] }],
      }
      renderSymbols(BY_LONLAT, capitals, { crop: 'data' })
      const [paris] = positionOf(symbol('Paris'))
      const [berlin] = positionOf(symbol('Berlin'))
      expect(berlin - paris).toBeGreaterThan(lastContext.width / 3)
    })
  })

  describe('placement by name', () => {
    const VISITORS: ChartData = {
      labels: ['Louvre', 'Skytree', 'Lost'],
      values: [30, 10, 5],
      series: [{ name: 'Visitors', values: [30, 10, 5] }],
      textColumns: [{ name: 'City', values: ['Paris', 'Tokyo', 'Xyzzyville'] }],
    }
    const BY_PLACE: Props = { at: 'place', place: 'City', size: 'Visitors' }
    const PLACES: ChartData = { labels: ['Paris', 'Berlin'], values: [10, 5] }

    function expectAt(id: string, lonLat: [number, number]): void {
      const [x, y] = positionOf(symbol(id))
      const [expectedX, expectedY] = lastContext.projection(lonLat)!
      expect(Math.abs(x - expectedX)).toBeLessThan(2)
      expect(Math.abs(y - expectedY)).toBeLessThan(2)
    }

    it('places symbols by place name after the gazetteer loads', async () => {
      renderSymbols(BY_PLACE, VISITORS)
      expect(notice()).toBe('Loading places…')
      expect(symbols()).toHaveLength(0)
      expect(await settleAssets(container)).toBe(true)
      renderSymbols(BY_PLACE, VISITORS)
      expect(ids()).toEqual(['Louvre', 'Skytree'])
      expectAt('Louvre', [2.35, 48.85])
      expect(all('.bc-map__legend__size circle')).not.toHaveLength(0)
      expect(await settleAssets(container)).toBe(false)
    })

    it('draws the map again by itself once the gazetteer has loaded', async () => {
      renderSymbols(BY_PLACE, VISITORS)
      await vi.waitFor(() => expect(symbols()).toHaveLength(2))
    })

    it('lists unresolved places in the notice', async () => {
      await loadGazetteer()
      renderSymbols(BY_PLACE, VISITORS)
      expect(notice()).toBe('1 place not found: Xyzzyville')
    })

    it('reads the row label without a place column, also when rows share one', async () => {
      await loadGazetteer()
      const source = `chart map {
        symbols { at = "place" }
        data { "Paris" = 10 "Paris" = 5 "Paris, US" = 3 }
      }`
      renderChart(container, astToDefinition(parse(source)))
      expect(ids()).toEqual(['Paris', 'Paris (2)', 'Paris, US'])
      expect(positionOf(symbol('Paris (2)'))).toEqual(positionOf(symbol('Paris')))
      expect(positionOf(symbol('Paris, US'))).not.toEqual(positionOf(symbol('Paris')))
      expect(notice()).toBe('')
    })

    it('says when the place column does not exist', () => {
      renderSymbols({ ...BY_PLACE, place: 'Nope' }, VISITORS)
      expect(notice()).toBe('Column "Nope" not found')
    })

    it('crop = data frames the places', async () => {
      await loadGazetteer()
      renderSymbols({ at: 'place' }, PLACES, { crop: 'data' })
      const [paris] = positionOf(symbol('Paris'))
      const [berlin] = positionOf(symbol('Berlin'))
      expect(berlin - paris).toBeGreaterThan(lastContext.width / 3)
    })

    it('a failed gazetteer load leaves the rest of the map intact', async () => {
      setAssetLoader(() => Promise.reject(new Error('404')))
      const regions = { kind: 'regions', props: {} }
      renderLayers([regions, { kind: 'symbols', props: { at: 'place' } }], COUNTRIES)
      await vi.waitFor(() => expect(notice()).toBe('Could not load gazetteer.json: 404'))
      expect(q('path.bc-map__region[data-region-id="FRA"]').getAttribute('fill')).toMatch(/^#/)
      expect(symbols()).toHaveLength(0)
      expect(await settleAssets(container)).toBe(false)
    })

    it('never calls fetch for anything but gazetteer.json', async () => {
      const gazetteer = await loadGeoAsset('gazetteer.json')
      const fetchStub = vi.fn(async (_url: string) => new Response(JSON.stringify(gazetteer)))
      vi.stubGlobal('fetch', fetchStub)
      setAssetLoader(null)
      renderSymbols(BY_PLACE, VISITORS)
      await vi.waitFor(() => expect(symbols()).toHaveLength(2))
      vi.unstubAllGlobals()
      const urls = fetchStub.mock.calls.map(([url]) => url)
      expect(urls).toEqual([expect.stringMatching(/\/geo\/gazetteer\.json$/)])
    })
  })

  describe('style', () => {
    it('sizes circles by area, with the largest at maxSize', () => {
      renderSymbols({ ...BY_POPULATION, maxSize: 20 })
      expect(radius('FRA')).toBe(20)
      expect(radius('DEU')).toBe(10)
      renderSymbols(BY_POPULATION)
      expect(radius('FRA')).toBe(30)
    })

    it('draws larger symbols first so small ones stay visible and hoverable', () => {
      renderSymbols(BY_POPULATION)
      expect(ids()).toEqual(['FRA', 'ESP', 'DEU'])
    })

    it('draws no symbol for a zero, negative or missing size', () => {
      const data = { labels: ['FRA', 'DEU', 'ESP', 'ITA'], values: [5, 0, -2, undefined] as number[] }
      renderSymbols({}, data)
      expect(ids()).toEqual(['FRA'])
    })

    it('uses the first chart color, and the opacity of the layer', () => {
      renderSymbols(BY_POPULATION, COUNTRIES, { colors: ['#123456', '#abcdef'] })
      expect(circle('FRA').getAttribute('fill')).toBe('#123456')
      expect(circle('FRA').getAttribute('fill-opacity')).toBe('0.75')
      expect(circle('FRA').getAttribute('stroke-width')).toBe('1')
      renderSymbols({ ...BY_POPULATION, opacity: 0.4 })
      expect(circle('FRA').getAttribute('fill-opacity')).toBe('0.4')
    })

    it('colors by a second column and adds a color legend next to the size legend', () => {
      renderSymbols({ ...BY_POPULATION, color: 'Growth', steps: 'quantize', classes: 2 })
      expect(circle('DEU').getAttribute('fill')).not.toBe(circle('ESP').getAttribute('fill'))
      expect(all('.bc-map__legend__block')).toHaveLength(2)
      expect(all('.bc-map__legend__size circle')).toHaveLength(3)
      expect(all('.bc-map__legend__item').map(item => item.textContent)).toEqual(['1 – 2', '2 – 3'])
      const titles = all('.bc-map__legend__title').map(title => title.textContent)
      expect(titles).toEqual(['Population', 'Growth'])
    })

    it('keeps a single color when the color column does not exist', () => {
      renderSymbols({ ...BY_POPULATION, color: 'Nope' })
      expect(notice()).toBe('Column "Nope" not found')
      expect(symbols()).toHaveLength(3)
      expect(all('.bc-map__legend__item')).toHaveLength(0)
    })
  })

  describe('size legend', () => {
    const legendCircles = () => all('.bc-map__legend__size circle')
    const legendTexts = () => all('.bc-map__legend__size text').map(text => text.textContent)

    it('draws nested circles with formatted values; sizeLegend = false hides it', () => {
      renderSymbols({ ...BY_POPULATION, numberFormat: '|.0f| M' })
      expect(legendTexts()).toEqual(['100 M', '50 M', '10 M'])
      const radii = legendCircles().map(element => Number(element.getAttribute('r')))
      expect(radii[0]).toBe(radius('FRA'))
      expect(radii[1]).toBeCloseTo(radius('ESP'))
      const bottoms = legendCircles().map((element, index) => Number(element.getAttribute('cy')) + radii[index])
      expect(bottoms[1]).toBeCloseTo(bottoms[0])
      expect(bottoms[2]).toBeCloseTo(bottoms[0])
      renderSymbols({ ...BY_POPULATION, sizeLegend: 'false' })
      expect(q('.bc-map__legend').childElementCount).toBe(0)
    })

    it('shows the values and the title asked for', () => {
      renderSymbols({ ...BY_POPULATION, sizeLegendValues: '20,80', legendTitle: 'People' })
      expect(legendTexts()).toEqual(['80', '20'])
      expect(q('.bc-map__legend__title').textContent).toBe('People')
    })

    it.each<[string, Props, number[]]>([
      ['no row has a size', { sizeLegendValues: '10,50' }, [0, -2]],
      ['maxSize is 0', { maxSize: 0 }, [5, 10]],
    ])('is not drawn when %s', (_, props, values) => {
      renderSymbols(props, { labels: ['FRA', 'DEU'], values })
      expect(symbols()).toHaveLength(0)
      expect(q('.bc-map__legend').childElementCount).toBe(0)
    })

    it('leaves a layer the basemap cannot place out of the legend', async () => {
      await loadBasemap('us-states-hex')
      renderSymbols(BY_LONLAT, CITIES, { basemap: 'us-states-hex' })
      expect(notice()).toBe('Symbols placed by coordinates need a geographic basemap')
      expect(q('.bc-map__legend').childElementCount).toBe(0)
    })
  })

  describe('with other layers', () => {
    const REGIONS: LayerConfig = { kind: 'regions', props: { value: 'Growth', steps: 'quantize', classes: 2, labels: 'name' } }

    it('symbols and regions layers render together, symbols on top', () => {
      renderLayers([{ kind: 'symbols', props: BY_POPULATION }, REGIONS], COUNTRIES)
      expect(q('path.bc-map__region[data-region-id="FRA"]').getAttribute('fill')).toMatch(/^#/)
      expect(symbols()).toHaveLength(3)
      expect(q('.bc-map__overlay').lastElementChild).toBe(q('g.bc-map__symbols'))
      const follows = q('.bc-map__plane').compareDocumentPosition(q('g.bc-map__symbols'))
      expect(follows & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('draws one group per layer', () => {
      renderLayers([{ kind: 'symbols', props: BY_POPULATION }, { kind: 'symbols', props: { size: 'Growth' } }], COUNTRIES)
      expect(all('g.bc-map__symbols')).toHaveLength(2)
      expect(symbols()).toHaveLength(6)
    })

    it('symbols respond to highlight and to color-legend hover', () => {
      const props = { ...BY_POPULATION, color: 'Growth', steps: 'quantize', classes: 2 }
      renderSymbols(props, COUNTRIES, { highlights: [{ target: 'France' }] })
      expect(symbols().filter(element => !isDimmed(element))).toEqual([symbol('FRA')])
      legendItem('1 – 2').dispatchEvent(new Event('mouseenter'))
      expect(symbols().filter(element => !isDimmed(element))).toEqual([symbol('DEU')])
      legendItem('1 – 2').dispatchEvent(new Event('mouseleave'))
      expect(isDimmed(symbol('DEU'))).toBe(true)
    })

    it('highlights a symbol placed by coordinates by its name, also when a region has the same', () => {
      const data = { ...CITIES, labels: ['Paris', 'Japan'] }
      renderSymbols(BY_LONLAT, data, { highlights: [{ target: 'Japan' }] })
      expect(isDimmed(symbol('Japan'))).toBe(false)
      expect(isDimmed(symbol('Paris'))).toBe(true)
    })

    it('hovering the legend of the symbols leaves the bins of the regions alone', () => {
      const regions = { ...REGIONS, props: { ...REGIONS.props, value: 'Population' } }
      const colored = { ...BY_POPULATION, color: 'Growth', steps: 'quantize', classes: 2 }
      renderLayers([regions, { kind: 'symbols', props: colored }], COUNTRIES)
      legendItem('1 – 2').dispatchEvent(new Event('mouseenter'))
      expect(isDimmed(symbol('DEU'))).toBe(false)
      expect(isDimmed(symbol('ESP'))).toBe(true)
      expect(isDimmed(q('path.bc-map__region[data-region-id="ESP"]'))).toBe(true)
    })

    it('shows the name, the size and the color value in the tooltip', () => {
      renderSymbols({ ...BY_POPULATION, color: 'Growth', numberFormat: '|.0f| M' }, COUNTRIES, { tooltips: true })
      symbol('FRA').dispatchEvent(new MouseEvent('mouseenter'))
      const shown = [...document.querySelectorAll<HTMLElement>('.bc-tooltip')].filter(({ style }) => style.display === 'block')
      expect(shown.map(tooltip => tooltip.textContent)).toEqual(['France\nPopulation: 100 M\nGrowth: 2'])
      renderSymbols(BY_POPULATION)
      expect(document.querySelectorAll('.bc-tooltip')).toHaveLength(0)
    })
  })

  describe('between scenes', () => {
    const settleTween = () => new Promise(resolve => setTimeout(resolve, 800))

    function renderScenes(scene: string): () => void {
      const source = `chart map {
        symbols { size = "A" sizeLegend = false }
        data {
          series = "A","B"
          "FRA" = 100,25
          "DEU" = 50,100
          "ESP" = 25,""
          "ITA" = "",50
        }
        scene "next" { ${scene} }
      }`
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      return () => renderChart(container, definition, { sceneIndex: 0, transition: true })
    }

    it('tweens radius between scenes on the same element', async () => {
      const goToScene = renderScenes('symbols { size = "B" }')
      const france = symbol('FRA')
      const franceCircle = circle('FRA')
      goToScene()
      expect(symbol('FRA')).toBe(france)
      expect(circle('FRA')).toBe(franceCircle)
      expect(radius('FRA')).toBe(30)
      expect(radius('ITA')).toBe(0)
      await settleTween()
      expect(circle('FRA')).toBe(franceCircle)
      expect(radius('FRA')).toBe(15)
      expect(radius('ITA')).toBeCloseTo(30 * Math.SQRT1_2)
      expect(symbol('ESP')).toBeNull()
    })

    it('keeps the largest symbols at the back after a scene change', async () => {
      const goToScene = renderScenes('symbols { size = "B" }')
      expect(ids()).toEqual(['FRA', 'DEU', 'ESP'])
      goToScene()
      await settleTween()
      expect(ids()).toEqual(['DEU', 'ITA', 'FRA'])
    })

    it('removes the symbols and their tooltips when a scene hides the layer', async () => {
      const goToScene = renderScenes('symbols { visible = false }')
      const tooltipCount = document.querySelectorAll('.bc-tooltip').length
      goToScene()
      await settleTween()
      expect(symbols()).toHaveLength(0)
      expect(document.querySelectorAll('.bc-tooltip').length).toBe(tooltipCount - 1)
    })
  })
})
