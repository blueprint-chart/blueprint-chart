import * as d3 from 'd3'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { settleAssets } from '../../../render/assets'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { CHART_CSS } from '../../../runtime/chart-css'
import { contrastTextColor, wcagContrastRatio } from '../../contrast'
import { measureTextWidth } from '../../text-measure'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { loadGazetteer } from './gazetteer'
import { LABEL_FONT_PX, MAP_BACKGROUND, TEXT_FILL } from './labels'
import { render } from './map'
import { symbolExtent, symbolPath } from './symbol-shapes'
import type { SymbolDatum } from './symbols'
import { controlClock, settleMap, stubTileServer } from './test-helpers'
import { TILE_STYLES } from './tiles/tile-style'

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
  const shape = (id: string) => symbol(id).querySelector('path.bc-map__symbol__shape')!
  const outline = (id: string) => shape(id).getAttribute('d')!
  const radius = (id: string) => circleRadius(shape(id))
  const ids = () => symbols().map(element => element.getAttribute('data-emphasis-id'))
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
  const colorsOf = (label: Element) => ['fill', 'stroke'].map(attribute => label.getAttribute(attribute)!)
  const isDimmed = (element: Element) => element.classList.contains('bc-map--dimmed')
  const legendItem = (label: string) => all('.bc-map__legend__item').find(item => item.textContent === label)!

  function startOf(path: Element): [number, number] {
    const [x, y] = path.getAttribute('d')!.match(/-?[\d.]+/g)!
    return [Number(x), Number(y)]
  }

  /** A circle is drawn from its rightmost point. */
  function circleRadius(path: Element): number {
    const [x] = startOf(path)
    return x
  }

  function positionOf(element: Element): [number, number] {
    const [x, y] = element.getAttribute('transform')!.match(/-?[\d.]+/g)!
    return [Number(x), Number(y)]
  }

  function numberOf(element: Element, name: string): number {
    return Number(element.getAttribute(name))
  }

  function boxOf(label: Element) {
    const width = measureTextWidth(label.textContent!, LABEL_FONT_PX)
    const shares: Record<string, number> = { start: 0, middle: 0.5, end: 1 }
    const share = shares[label.getAttribute('text-anchor')!]
    const left = numberOf(label, 'x') - width * share
    const top = numberOf(label, 'y') - LABEL_FONT_PX / 2
    return { left, top, right: left + width, bottom: top + LABEL_FONT_PX }
  }

  /** Points along the drawn border of a symbol made of straight lines. */
  function borderPoints(element: Element): [number, number][] {
    const [x, y] = positionOf(element)
    const path = element.querySelector('path')!.getAttribute('d')!
    const corners = path.match(/-?[\d.]+,-?[\d.]+/g)!.map(pair => pair.split(',').map(Number))
    const edges = d3.pairs([...corners, corners[0]])
    const shares = d3.range(0, 1, 0.01)
    return edges.flatMap(([[x1, y1], [x2, y2]]) => {
      return shares.map((share): [number, number] => [x + x1 + (x2 - x1) * share, y + y1 + (y2 - y1) * share])
    })
  }

  /** Room between a label and a symbol as it is drawn. Zero when they overlap. */
  function gapBetween(label: Element, element: Element): number {
    const { left, top, right, bottom } = boxOf(label)
    const distanceTo = ([x, y]: [number, number]) => {
      const across = Math.max(left - x, 0, x - right)
      const down = Math.max(top - y, 0, y - bottom)
      return Math.hypot(across, down)
    }
    const { shape: name, r } = d3.select<Element, SymbolDatum>(element).datum()
    if (name === 'circle') {
      const centre = positionOf(element)
      return Math.max(distanceTo(centre) - r, 0)
    }
    const distances = borderPoints(element).map(distanceTo)
    return Math.min(...distances)
  }

  function ownSymbol(label: Element): Element {
    const id = label.getAttribute('data-label-id')!
    return symbol(id)
  }

  function expectNearestToOwn(labels: Element[]): void {
    expect(labels.length).toBeGreaterThan(0)
    for (const label of labels) {
      const own = ownSymbol(label)
      const ownGap = gapBetween(label, own)
      const others = symbols().filter(element => element !== own)
      const otherGaps = others.map(element => gapBetween(label, element))
      expect(ownGap, `${label.textContent} to its own symbol`).toBeGreaterThan(0)
      expect(Math.min(...otherGaps), `${label.textContent} to another symbol`).toBeGreaterThan(ownGap)
    }
  }

  function bboxOf(regionId: string) {
    const border = q(`path.bc-map__region[data-region-id="${regionId}"]`).getAttribute('d')!
    const points = border.match(/-?[\d.]+,-?[\d.]+/g)!.map(point => point.split(',').map(Number))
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
      ['Column "Magnitud" not found. Did you mean "Magnitude"?', { ...BY_LONLAT, size: 'Magnitud' }],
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
      expect(symbols().map(element => element.querySelectorAll('path').length)).toEqual([1, 1, 1])
      expect(all('g.bc-map__symbols > path')).toHaveLength(0)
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
      expect(all('.bc-map__legend__size path')).not.toHaveLength(0)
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
      await vi.waitFor(() => expect(notice()).toBe('Could not load gazetteer.json'))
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
      expect(shape('FRA').getAttribute('fill')).toBe('#123456')
      expect(shape('FRA').getAttribute('fill-opacity')).toBe('0.75')
      expect(shape('FRA').getAttribute('stroke-width')).toBe('1')
      renderSymbols({ ...BY_POPULATION, opacity: 0.4 })
      expect(shape('FRA').getAttribute('fill-opacity')).toBe('0.4')
    })

    it('colors by a second column and adds a color legend next to the size legend', () => {
      renderSymbols({ ...BY_POPULATION, color: 'Growth', steps: 'quantize', classes: 2 })
      expect(shape('DEU').getAttribute('fill')).not.toBe(shape('ESP').getAttribute('fill'))
      expect(all('.bc-map__legend__block')).toHaveLength(2)
      expect(all('.bc-map__legend__size path')).toHaveLength(3)
      expect(all('.bc-map__legend__item').map(item => item.textContent)).toEqual(['1 – 2', '2 – 3'])
      const titles = all('.bc-map__legend__title').map(title => title.textContent)
      expect(titles).toEqual(['Population', 'Growth'])
    })

    it('keeps a single color when the color column holds numbers it cannot read', () => {
      const textColumns = [{ name: 'Growth', values: ['1,2', '$3', '4'] }]
      renderSymbols({ ...BY_POPULATION, color: 'Growth' }, { ...COUNTRIES, textColumns })
      expect(notice()).toBe('Column "Growth" has no numbers')
      expect(symbols()).toHaveLength(3)
      expect(all('.bc-map__legend__item')).toHaveLength(0)
    })

    it.each(['#C94044', 'red', 'rgb(201, 64, 68)'])('explains that color is a column when it is given %s', (color) => {
      renderSymbols({ ...BY_POPULATION, color })
      const lines = all('.bc-map__notice tspan').map(line => line.textContent)
      expect(lines.join(' ')).toBe(`"${color}" is a color, but the color of symbols is a column. To set the color, use colors on the chart`)
      expect(symbols()).toHaveLength(3)
    })

    it('colors by a column that has the name of a color', () => {
      const series = [...COUNTRIES.series!, { name: 'Red', values: [1, 2, 3] }]
      renderSymbols({ ...BY_POPULATION, color: 'Red' }, { ...COUNTRIES, series })
      expect(notice()).toBe('')
    })

    it('keeps a single color when the color column does not exist', () => {
      renderSymbols({ ...BY_POPULATION, color: 'Nope' })
      expect(notice()).toBe('Column "Nope" not found')
      expect(symbols()).toHaveLength(3)
      expect(all('.bc-map__legend__item')).toHaveLength(0)
    })
  })

  describe('shape', () => {
    function renderDrifts(): void {
      const source = `chart map {
        symbols { at = "lonlat" lon = "Lon" lat = "Lat" size = "Speed" shape = "arrow" angle = "Swing" }
        data {
          series = "Lon","Lat","Speed","Swing"
          "East" = 10,40,5,90
          "Typo" = -100,40,5,"abc"
        }
      }`
      renderChart(container, astToDefinition(parse(source)))
    }

    it('draws the layer shape and reads the angle column for arrows', () => {
      renderSymbols({ ...BY_POPULATION, shape: 'square' })
      expect(outline('FRA')).toBe(symbolPath('square', 30))
      renderDrifts()
      expect(outline('East')).toBe(symbolPath('arrow', 30, 90))
    })

    it('a non-numeric angle draws the arrow upright', () => {
      renderDrifts()
      expect(outline('Typo')).toBe(symbolPath('arrow', 30))
    })

    it('draws circles for an unknown shape', () => {
      renderSymbols({ ...BY_POPULATION, shape: 'blob' })
      expect(outline('FRA')).toBe(symbolPath('circle', 30))
    })

    it('spikes are sorted north to south so nearer spikes overlap farther ones', () => {
      const [lon, lat] = CITIES.series!
      const data = { ...CITIES, series: [lon, lat, { name: 'Magnitude', values: [1, 4] }] }
      renderSymbols(BY_LONLAT, data)
      expect(ids()).toEqual(['Tokyo', 'Paris'])
      renderSymbols({ ...BY_LONLAT, shape: 'spike' }, data)
      expect(ids()).toEqual(['Paris', 'Tokyo'])
    })

    it('says when the angle column does not exist', () => {
      renderSymbols({ ...BY_POPULATION, shape: 'arrow', angle: 'Nope' })
      expect(notice()).toBe('Column "Nope" not found')
      expect(symbols()).toHaveLength(3)
    })
  })

  describe('room for spikes', () => {
    const VOTES: ChartData = {
      labels: ['Washington', 'Colorado', 'New York', 'Texas', 'California'],
      values: [3.9, 3.2, 8.2, 11.3, 15.8],
    }
    const US_STATES: ChartOptions = { basemap: 'us-states' }
    const SPIKES: Props = { shape: 'spike' }

    function highestTip(): number {
      const tips = symbols().map((element) => {
        const [, y] = positionOf(element)
        const tip = element.querySelector('path')!.getAttribute('d')!.match(/-?[\d.]+/g)![3]
        return y + Number(tip)
      })
      return Math.min(...tips)
    }

    function scaleOf(props: Props, data: ChartData, options: ChartOptions): number {
      renderSymbols(props, data, options)
      return lastContext.projection.scale()
    }

    beforeEach(() => loadBasemap('us-states'))

    it.each(['true', 'false'])('keeps every spike of a fitted map inside the plot (sizeLegend = %s)', (sizeLegend) => {
      renderSymbols({ ...SPIKES, sizeLegend }, VOTES, US_STATES)
      expect(symbols()).toHaveLength(5)
      expect(highestTip()).toBeGreaterThanOrEqual(0)
    })

    it.each(['equal-earth', 'mercator', 'conic-conformal', 'orthographic'])('also with the %s projection', (projection) => {
      const capitals: ChartData = {
        labels: ['Oslo', 'Rome'],
        values: [10.7, 12.5],
        series: [{ name: 'Lon', values: [10.7, 12.5] }, { name: 'Lat', values: [59.9, 41.9] }, { name: 'Magnitude', values: [4, 1] }],
      }
      renderSymbols({ ...BY_LONLAT, ...SPIKES }, capitals, { projection, crop: 'data' })
      expect(symbols()).toHaveLength(2)
      expect(highestTip()).toBeGreaterThanOrEqual(0)
    })

    it.each(d3.range(5, 45, 5))('also when shrinking the map merges more of them (cluster = %d)', (cluster) => {
      const random = d3.randomLcg(0.42)
      const sites = d3.range(80)
      const column = (name: string, min: number, max: number) => ({ name, values: sites.map(() => min + random() * (max - min)) })
      const data: ChartData = {
        labels: sites.map(index => `Site ${index}`),
        values: sites,
        series: [column('Lon', -5, 25), column('Lat', 38, 60), column('Magnitude', 1, 10)],
      }
      renderSymbols({ ...BY_LONLAT, ...SPIKES, cluster }, data, { crop: 'data' })
      expect(symbols().length).toBeLessThan(80)
      expect(highestTip()).toBeGreaterThanOrEqual(0)
    })

    it('leaves a map whose spikes already fit alone', () => {
      const props: Props = { sizeLegend: 'false', maxSize: 2 }
      expect(scaleOf({ ...props, shape: 'spike' }, VOTES, US_STATES)).toBe(scaleOf(props, VOTES, US_STATES))
    })

    it.each<ChartOptions>([{ zoom: '4' }, { center: '10,60' }])('leaves the view the author set alone (%o)', (view) => {
      const props: Props = { sizeLegend: 'false' }
      const nordics = { labels: ['NOR', 'SWE'], values: [100, 60] }
      expect(scaleOf({ ...props, shape: 'spike' }, nordics, view)).toBe(scaleOf(props, nordics, view))
    })
  })

  describe('room for whole symbols', () => {
    const CAPITALS: ChartData = {
      labels: ['Paris', 'Vienna', 'Oslo', 'Rome', 'Munich'],
      values: [8, 4, 5, 6, 3],
      series: [
        { name: 'Lon', values: [2.35, 16.37, 10.7, 12.5, 11.58] },
        { name: 'Lat', values: [48.85, 48.21, 59.9, 41.9, 48.14] },
        { name: 'Magnitude', values: [8, 4, 5, 6, 3] },
      ],
    }
    const ON_DATA: ChartOptions = { crop: 'data' }
    const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'spike', 'arrow']
    const AMERICAS: ChartData = { labels: ['CAN', 'ARG'], values: [90, 80] }

    function viewOf(props: Props, data: ChartData, options: ChartOptions) {
      renderSymbols(props, data, options)
      const { projection } = lastContext
      return { scale: projection.scale(), translate: projection.translate() }
    }

    function expectWholeSymbols(count: number): void {
      const { width, height } = lastContext
      const elements = symbols() as SVGGElement[]
      const drawn = d3.selectAll<SVGGElement, SymbolDatum>(elements).data()
      expect(drawn).toHaveLength(count)
      for (const { x, y, r, shape: name, angle } of drawn) {
        const { top, bottom, halfWidth } = symbolExtent(name, r, angle)
        expect(x - halfWidth).toBeGreaterThanOrEqual(0)
        expect(x + halfWidth).toBeLessThanOrEqual(width)
        expect(y - top).toBeGreaterThanOrEqual(0)
        expect(y + bottom).toBeLessThanOrEqual(height)
      }
    }

    it.each(SHAPES)('crop = data keeps the outermost symbols inside the plot (%s)', (name) => {
      renderSymbols({ ...BY_LONLAT, shape: name }, CAPITALS, ON_DATA)
      expectWholeSymbols(5)
    })

    it('crop = data keeps the outermost places inside the plot', async () => {
      await loadGazetteer()
      renderSymbols({ at: 'place', size: 'Magnitude' }, CAPITALS, ON_DATA)
      expectWholeSymbols(5)
    })

    it.each(['mercator', 'conic-conformal', 'orthographic'])('also with the %s projection', (projection) => {
      renderSymbols(BY_LONLAT, CAPITALS, { ...ON_DATA, projection })
      expectWholeSymbols(5)
    })

    it('also on a tilted map', () => {
      renderSymbols(BY_LONLAT, CAPITALS, { ...ON_DATA, tilt: '45' })
      expect(lastContext.config.view.tilt).toBe(45)
      expectWholeSymbols(5)
    })

    it('also when some of them are merged', () => {
      renderSymbols({ ...BY_LONLAT, cluster: 60 }, CAPITALS, ON_DATA)
      const { length } = symbols()
      expect(length).toBeLessThan(5)
      expectWholeSymbols(length)
    })

    it('also when the map shrinks enough to show a neighbour', () => {
      const cities: ChartData = {
        labels: ['Paris', 'Brest', 'Nice', 'Lille', 'Antwerp'],
        values: [8, 5, 5, 5, 8],
        series: [
          { name: 'Lon', values: [2.35, -4.49, 7.26, 3.06, 4.4] },
          { name: 'Lat', values: [48.85, 48.39, 43.7, 50.63, 51.22] },
          { name: 'Magnitude', values: [8, 5, 5, 5, 8] },
        ],
      }
      renderSymbols(BY_LONLAT, cities, { fit: 'France' })
      expectWholeSymbols(5)
    })

    it.each(['circle', 'arrow'])('keeps a %s of the largest size whole near the top of an automatic view', (name) => {
      renderSymbols({ shape: name, maxSize: 100 }, AMERICAS)
      expectWholeSymbols(2)
    })

    it.each(SHAPES)('leaves a map where no %s is cut alone', (name) => {
      const props: Props = { sizeLegend: 'false', shape: name }
      const small = viewOf({ ...props, maxSize: 1 }, COUNTRIES, {})
      expect(viewOf({ ...props, maxSize: 8 }, COUNTRIES, {})).toEqual(small)
    })

    it.each<ChartOptions>([{ zoom: '4' }, { center: '10,60' }])('leaves the view the author set alone (%o)', (view) => {
      const props: Props = { sizeLegend: 'false' }
      const nordics = { labels: ['NOR', 'SWE'], values: [100, 60] }
      const small = viewOf({ ...props, maxSize: 1 }, nordics, view)
      expect(viewOf({ ...props, maxSize: 100 }, nordics, view)).toEqual(small)
    })
  })

  describe('oversized symbols', () => {
    it.each(['circle', 'diamond', 'spike', 'arrow'])('leave the legends and most of the map in sight (%s)', (shapeName) => {
      const symbolsLayer: LayerConfig = { kind: 'symbols', props: { ...BY_POPULATION, maxSize: 100, shape: shapeName } }
      const regionsLayer: LayerConfig = { kind: 'regions', props: { value: 'Growth', legendTitle: 'Growth' } }
      renderLayers([regionsLayer, symbolsLayer], COUNTRIES)
      const [, plotTop] = positionOf(q('.bc-map__plane').parentElement!)
      const legendTops = all('.bc-map__legend__block').map(block => positionOf(block)[1] + plotTop)
      expect(legendTops).toHaveLength(2)
      expect(Math.min(...legendTops)).toBeGreaterThanOrEqual(0)
      expect(lastContext.height).toBeGreaterThan(190)
      expect(q('.bc-map__legend__size path').getAttribute('d')).toBe(outline('FRA'))
    })
  })

  describe('labels', () => {
    const COUNT = 14
    const indexes = d3.range(COUNT)
    /** All at the same place, the last one being the largest. */
    const CROWD: ChartData = {
      labels: indexes.map(index => `Place ${index}`),
      values: indexes,
      series: [
        { name: 'Lon', values: indexes.map(() => 10) },
        { name: 'Lat', values: indexes.map(() => 20) },
        { name: 'Magnitude', values: indexes.map(index => index + 1) },
      ],
    }
    /** Side by side, the last one being the largest. */
    const ROW: ChartData = {
      ...CROWD,
      series: [{ name: 'Lon', values: indexes.map(index => index * 8) }, ...CROWD.series!.slice(1)],
    }
    const LABELLED: Props = { ...BY_LONLAT, maxSize: 6, labels: 'name' }
    const labels = () => all('.bc-map__symbol-labels text.bc-map__label')
    const callouts = () => all('.bc-map__symbol-labels line.bc-map__callout')

    function isApart(first: Element, second: Element): boolean {
      const [a, b] = [boxOf(first), boxOf(second)]
      return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top
    }

    it('labels = "name" places non-overlapping labels beside symbols, biggest symbols first', () => {
      renderSymbols(LABELLED, ROW)
      const placed = labels()
      const [first] = placed
      const [x, y] = positionOf(symbol('Place 13'))
      expect(first.textContent).toBe('Place 13')
      expect(numberOf(first, 'x')).toBeCloseTo(x + 6 + 3)
      expect(numberOf(first, 'y')).toBeCloseTo(y)
      expect(placed.length).toBeGreaterThan(1)
      const collisions = d3.cross(placed, placed).filter(([a, b]) => a !== b && !isApart(a, b))
      expect(collisions).toEqual([])
    })

    it('leaves out the labels without room beside their symbol', () => {
      renderSymbols(LABELLED, CROWD)
      expect(labels().length).toBeLessThan(COUNT)
      expect(callouts()).toHaveLength(0)
    })

    it('callouts = true links a displaced label to its symbol with a line', () => {
      renderSymbols(LABELLED, CROWD)
      const besideCount = labels().length
      renderSymbols({ ...LABELLED, callouts: 'true' }, CROWD)
      expect(labels().length).toBeGreaterThan(besideCount)
      const [callout] = callouts()
      const [x, y] = positionOf(symbol(callout.getAttribute('data-label-id')!))
      expect(numberOf(callout, 'x1')).toBeCloseTo(x)
      expect(numberOf(callout, 'y1')).toBeCloseTo(y)
    })

    it('puts the label right beside a thin spike', () => {
      renderSymbols({ ...LABELLED, maxSize: 20, shape: 'spike' }, ROW)
      const [first] = labels()
      const [x] = positionOf(symbol(first.textContent!))
      expect(numberOf(first, 'x')).toBeCloseTo(x + 3.5 + 3)
    })

    it('does not label a symbol centred outside the map', () => {
      const props: Props = { ...LABELLED, callouts: 'true', sizeLegend: 'false' }
      const zoomed: ChartOptions = { center: '10,20', zoom: '4' }
      renderSymbols(props, CITIES, zoomed)
      const { projection, width, height } = lastContext
      const [lon, lat] = projection.invert!([width / 2, height + 5])!
      const data: ChartData = {
        labels: ['Below'],
        values: [lon],
        series: [{ name: 'Lon', values: [lon] }, { name: 'Lat', values: [lat] }, { name: 'Magnitude', values: [1] }],
      }
      renderSymbols(props, data, zoomed)
      expect(ids()).toEqual(['Below'])
      expect(positionOf(symbol('Below'))[1]).toBeCloseTo(height + 5)
      expect(labels()).toHaveLength(0)
    })

    it('draws no label unless asked to', () => {
      renderSymbols({ ...BY_LONLAT, callouts: 'true' }, CROWD)
      expect(all('.bc-map__symbol-labels')).toHaveLength(0)
    })

    it('keeps the label of an arrow off its tip', () => {
      const data = { ...CITIES, series: [...CITIES.series!, { name: 'Swing', values: [90, 90] }] }
      renderSymbols({ ...BY_LONLAT, labels: 'name', shape: 'arrow', angle: 'Swing' }, data)
      const [x] = positionOf(symbol('Paris'))
      const [tip] = startOf(shape('Paris'))
      expect(numberOf(labels()[0], 'x')).toBeGreaterThan(x + tip)
    })

    it('keeps the name of a city off the circle of its neighbour', async () => {
      await loadGazetteer()
      const data: ChartData = {
        labels: ['Kinshasa', 'Lagos', 'Cairo', 'Nairobi', 'Bamako', 'Dakar'],
        values: [16000000, 15388000, 9606916, 4397073, 4227569, 2646503],
      }
      const view: ChartOptions = { center: '15,12', zoom: '2.1', legendPosition: 'left' }
      renderSymbols({ at: 'place', maxSize: 20, labels: 'name' }, data, view)
      const names = labels().map(label => label.textContent!)
      expect(d3.sort(names)).toEqual(d3.sort(data.labels))
      expectNearestToOwn(labels())
    })

    it.each([0, 45, 90, 150, 270])('puts the label of an arrow turned by %d° beside its outline', (angle) => {
      const data = { ...CITIES, series: [...CITIES.series!, { name: 'Swing', values: [angle, angle] }] }
      renderSymbols({ ...BY_LONLAT, labels: 'name', shape: 'arrow', angle: 'Swing' }, data)
      expect(labels()).toHaveLength(2)
      for (const label of labels()) {
        const gap = gapBetween(label, ownSymbol(label))
        expect(gap).toBeGreaterThan(0)
        expect(gap).toBeLessThan(6)
      }
    })

    it('links a name to its arrow when it had to move away from it', () => {
      const indexes = d3.range(12)
      const lons = indexes.map(index => index % 4 * 6)
      const lats = indexes.map(index => 40 + Math.floor(index / 4) * 5)
      const data: ChartData = {
        labels: indexes.map(index => `Place ${index}`),
        values: lons,
        series: [
          { name: 'Lon', values: lons },
          { name: 'Lat', values: lats },
          { name: 'Magnitude', values: indexes.map(index => index + 1) },
          { name: 'Swing', values: indexes.map(index => index * 40) },
        ],
      }
      const props = { ...BY_LONLAT, labels: 'name', shape: 'arrow', angle: 'Swing', callouts: 'true' }
      renderSymbols(props, data, { center: '9,45', zoom: '3' })
      const linked = callouts().map(line => line.getAttribute('data-label-id'))
      const beside = labels().filter(label => !linked.includes(label.getAttribute('data-label-id')))
      expect(linked.length).toBeGreaterThan(0)
      expectNearestToOwn(beside)
      for (const label of labels()) {
        const gaps = symbols().map(element => gapBetween(label, element))
        expect(Math.min(...gaps)).toBeGreaterThan(0)
      }
    })

    async function renderVotes(width: number): Promise<void> {
      await loadBasemap('us-states')
      const plot = { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 440, width, height: 440, toJSON: () => ({}) }
      const boundingRect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(plot)
      const votes: [string, number, number][] = [
        ['California', 10, 20], ['Texas', 9, -30], ['Florida', 7, -60], ['New York', 6, 0], ['Pennsylvania', 5, 90],
        ['Illinois', 5, 90], ['Ohio', 5, -90], ['Georgia', 4, 10], ['Michigan', 4, -10], ['Washington', 3, 120],
        ['Colorado', 2, 180], ['Maine', 1, 45], ['Vermont', 1, -90],
      ]
      const data: ChartData = {
        labels: votes.map(([name]) => name),
        values: votes.map(([, count]) => count),
        series: [
          { name: 'Votes', values: votes.map(([, count]) => count) },
          { name: 'Swing', values: votes.map(([, , swing]) => swing) },
        ],
      }
      const props = { size: 'Votes', shape: 'arrow', angle: 'Swing', labels: 'name', callouts: 'true' }
      renderSymbols(props, data, { basemap: 'us-states' })
      boundingRect.mockRestore()
    }

    type Point = [number, number]

    /** The names and the arrows each line runs over, those already around its start aside. */
    function crossings(): string[] {
      const arrows = symbols().map((element) => {
        const [x, y] = positionOf(element)
        const corners = element.querySelector('path')!.getAttribute('d')!.match(/-?[\d.]+,-?[\d.]+/g)!
        const polygon = corners.map((pair): Point => {
          const [dx, dy] = pair.split(',').map(Number)
          return [x + dx, y + dy]
        })
        return { id: element.getAttribute('data-emphasis-id'), covers: (point: Point) => d3.polygonContains(polygon, point) }
      })
      const names = labels().map((label) => {
        const { left, right, top, bottom } = boxOf(label)
        const covers = ([x, y]: Point) => x > left && x < right && y > top && y < bottom
        return { id: label.textContent, covers }
      })
      return callouts().flatMap((line) => {
        const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(name => numberOf(line, name))
        const points = d3.range(0, 1.001, 0.01).map((share): Point => [x1 + (x2 - x1) * share, y1 + (y2 - y1) * share])
        const others = [...arrows, ...names].filter(({ covers }) => !covers(points[0]))
        const crossed = others.filter(({ covers }) => points.some(covers))
        return crossed.map(({ id }) => `${line.getAttribute('data-label-id')} crosses ${id}`)
      })
    }

    it.each([367, 375, 420, 560])('keeps the lines of large arrows off the other names and arrows (%i px)', async (width) => {
      await renderVotes(width)
      expect(labels().length).toBeGreaterThanOrEqual(12)
      expect(crossings()).toEqual([])
    })

    it('keeps the lines of large arrows off the other names on a narrower map (343 px)', async () => {
      await renderVotes(343)
      const names = labels().map(label => label.textContent!)
      const crossedNames = crossings().filter(crossing => names.some(name => crossing.endsWith(name)))
      expect(names.length).toBeGreaterThanOrEqual(12)
      expect(crossedNames).toEqual([])
    })

    it('tells the large arrows of a narrow map apart', async () => {
      await renderVotes(310)
      expect(lastContext.width).toBeLessThan(320)
      const linked = callouts().map(line => line.getAttribute('data-label-id'))
      const beside = labels().filter(label => !linked.includes(label.getAttribute('data-label-id')))
      expectNearestToOwn(beside)
      for (const label of labels()) {
        const gaps = symbols().map(element => gapBetween(label, element))
        expect(Math.min(...gaps), label.textContent!).toBeGreaterThan(0)
      }
    })

    it.each([340, 380, 424, 460])('never leaves a name without a line between two arrows (%d px wide)', async (width) => {
      await loadBasemap('us-states')
      const plot = { x: 0, y: 0, top: 0, left: 0, right: width, bottom: 440, width, height: 440, toJSON: () => ({}) }
      const boundingRect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(plot)
      const names = [
        'California', 'Texas', 'Florida', 'Washington', 'Colorado', 'New York', 'Pennsylvania',
        'Illinois', 'Ohio', 'Georgia', 'Michigan', 'Vermont', 'Maine',
      ]
      const votes = [20, 18, 16, 8, 6, 14, 12, 11, 11, 10, 10, 2, 3]
      const data: ChartData = { labels: names, values: votes, series: [{ name: 'Votes', values: votes }] }
      const props = { size: 'Votes', shape: 'arrow', labels: 'name', callouts: 'true' }
      renderSymbols(props, data, { basemap: 'us-states' })
      boundingRect.mockRestore()
      const linked = callouts().map(line => line.getAttribute('data-label-id'))
      const beside = labels().filter(label => !linked.includes(label.getAttribute('data-label-id')))
      expect(beside.length).toBeGreaterThan(0)
      for (const label of beside) {
        const own = ownSymbol(label)
        const others = symbols().filter(element => element !== own)
        const otherGaps = others.map(element => gapBetween(label, element))
        const margin = Math.min(...otherGaps) - gapBetween(label, own)
        expect(margin, label.textContent!).toBeGreaterThan(1.5)
      }
    })

    it('leaves the room of a symbol without a size to the names of its neighbours', () => {
      const [lon, lat] = CITIES.series!
      const besideParis: ChartData = {
        labels: ['Paris', 'Nowhere'],
        values: [1, 0],
        series: [{ ...lon, values: [2.35, 14] }, { ...lat, values: [48.85, 48.85] }, { name: 'Magnitude', values: [4, 0] }],
      }
      renderSymbols(LABELLED, besideParis)
      const [x] = positionOf(symbol('Paris'))
      expect(ids()).toEqual(['Paris'])
      expect(numberOf(labels()[0], 'x')).toBeCloseTo(x + 6 + 3)
    })

    /** The value of a color variable in a light chart is its fallback. */
    function themedColor(color: string, theme: 'light' | 'dark'): string {
      const [, name, fallback] = color.match(/^var\((--[\w-]+), (.+)\)$/)!
      const darkValues = [...CHART_CSS.matchAll(new RegExp(`${name}:\\s*(#1c1c1c|#111111|#fff|rgba\\(255, ?255, ?255[^)]*\\))`, 'g'))]
      return theme === 'light' ? fallback : darkValues[0][1]
    }

    it.each(['light', 'dark'] as const)('outlines the names and the counts beside a symbol, to read over any region in %s mode', (theme) => {
      const regions = { kind: 'regions', props: { value: 'Growth' } }
      const names = { kind: 'symbols', props: { ...BY_POPULATION, labels: 'name' } }
      const spikes = { kind: 'symbols', props: { ...BY_POPULATION, shape: 'spike', cluster: 500 } }
      renderLayers([regions, names, spikes], COUNTRIES, { center: '5,48', zoom: '4' })
      const written = [...labels(), ...all('.bc-map__cluster-labels text')]
      expect(written.length).toBeGreaterThan(2)
      const regionFills = COUNTRIES.labels.map(id => q(`path.bc-map__region[data-region-id="${id}"]`).getAttribute('fill')!)
      for (const label of written) {
        expect(label.getAttribute('paint-order')).toBe('stroke')
        const [fill, stroke] = colorsOf(label)
        if (regionFills.includes(stroke)) {
          expect(fill).toBe(contrastTextColor(stroke))
          continue
        }
        const text = themedColor(fill, theme)
        const halo = themedColor(stroke, theme)
        expect(wcagContrastRatio(text, halo)).toBeGreaterThanOrEqual(4.5)
      }
    })

    describe('over tiles', () => {
      const SAHEL_VIEW: ChartOptions = { center: '9,14', zoom: '4' }
      const SAHEL: ChartData = {
        labels: ['NER', 'TCD'],
        values: [1, 9],
        series: [{ name: 'Share', values: [1, 9] }, { name: 'Size', values: [1, 1] }],
      }
      const REGIONS: LayerConfig = { kind: 'regions', props: { value: 'Share' } }
      const TOWNS: ChartData = {
        labels: ['Zinder', 'Magaria', 'Moussoro'],
        values: [9, 9.1, 17],
        series: [
          { name: 'Lon', values: [9, 9.1, 17] },
          { name: 'Lat', values: [16, 16, 15] },
          { name: 'Magnitude', values: [2, 1, 2] },
        ],
      }
      const named = (props: Props): LayerConfig => ({ kind: 'symbols', props: { labels: 'name', maxSize: 5, ...props } })
      const labelOf = (id: string) => q(`.bc-map__symbol-labels text[data-label-id="${id}"]`)

      beforeEach(() => {
        stubTileServer()
        onTestFinished(() => {
          vi.unstubAllGlobals()
        })
      })

      it.each(['light', 'dark'] as const)('writes names in the ink of the region under them over %s tiles', async (tiles) => {
        renderLayers([REGIONS, named({ size: 'Size' })], SAHEL, { ...SAHEL_VIEW, tiles })
        await settleMap(container)
        for (const id of SAHEL.labels) {
          const fill = q(`path.bc-map__region[data-region-id="${id}"]`).getAttribute('fill')!
          expect(colorsOf(labelOf(id))).toEqual([contrastTextColor(fill), fill])
        }
      })

      it.each(['light', 'dark'] as const)('writes names and counts in the colors of the %s tiles', async (tiles) => {
        const spikes = named({ ...BY_LONLAT, shape: 'spike', cluster: 10 })
        renderLayers([spikes], TOWNS, { ...SAHEL_VIEW, tiles })
        await settleMap(container)
        const { labelColor, background } = TILE_STYLES[tiles]
        expect(colorsOf(labelOf('Moussoro'))).toEqual([labelColor, background])
        expect(colorsOf(q('.bc-map__cluster-labels text'))).toEqual([labelColor, background])
      })

      it('takes the colors of the tiles over a region faded by the highlight of a symbol', async () => {
        const marker = { kind: 'marker', target: 'A', props: { at: '17,12' } }
        const data = { ...TOWNS, labels: ['TCD', 'Magaria', 'Moussoro'] }
        const regions = { kind: 'regions', props: {} }
        renderLayers([regions, named(BY_LONLAT), marker], data, { ...SAHEL_VIEW, tiles: 'dark', highlights: [{ target: 'Magaria' }] })
        await settleMap(container)
        const { labelColor, background } = TILE_STYLES.dark
        expect(colorsOf(q('.bc-map__marker-label text'))).toEqual([labelColor, background])
      })
    })

    it('dims the label with its symbol', () => {
      renderSymbols({ ...BY_LONLAT, labels: 'name' }, CITIES, { highlights: [{ target: 'Paris' }] })
      const shown = labels().filter(label => !isDimmed(label))
      expect(labels()).toHaveLength(2)
      expect(shown.map(label => label.textContent)).toEqual(['Paris'])
    })
  })

  describe('clusters', () => {
    type Place = [label: string, lon: number, lat: number, size: number]

    const CLUSTERED: Props = { ...BY_LONLAT, cluster: 20 }
    const FAR: ChartOptions = { center: '2.5,48.8', zoom: '3' }
    const NEAR: ChartOptions = { center: '2.5,48.8', zoom: '8' }
    const SUBURBS: Place[] = [['Paris', 2.35, 48.85, 60], ['Meaux', 2.9, 48.95, 30], ['Melun', 2.65, 48.55, 10]]
    const TOWNS = dataOf([...SUBURBS, ['Madrid', -3.7, 40.4, 25]])
    const DOZEN = dataOf(d3.range(12).map((index): Place => [`Town ${index}`, 2.35, 48.85, index + 1]))

    const counts = () => all('.bc-map__cluster-labels text.bc-map__label')
    const countTexts = () => counts().map(label => label.textContent)

    function dataOf(places: Place[]): ChartData {
      return {
        labels: places.map(([label]) => label),
        values: places.map(([, lon]) => lon),
        series: [
          { name: 'Lon', values: places.map(([, lon]) => lon) },
          { name: 'Lat', values: places.map(([, , lat]) => lat) },
          { name: 'Magnitude', values: places.map(([, , , size]) => size) },
        ],
      }
    }

    function tooltipOf(id: string): string | null | undefined {
      symbol(id).dispatchEvent(new MouseEvent('mouseenter'))
      const tooltips = [...document.querySelectorAll<HTMLElement>('.bc-tooltip')]
      const shown = tooltips.find(({ style }) => style.display === 'block')
      symbol(id).dispatchEvent(new MouseEvent('mouseleave'))
      return shown?.textContent
    }

    it('cluster = 20 draws fewer symbols, sized by the summed value', () => {
      renderSymbols(BY_LONLAT, TOWNS, FAR)
      expect(ids()).toEqual(['Paris', 'Meaux', 'Madrid', 'Melun'])
      renderSymbols(CLUSTERED, TOWNS, FAR)
      expect(ids()).toEqual(['Paris', 'Madrid'])
      expect(radius('Paris')).toBe(30)
      expect(radius('Madrid')).toBeCloseTo(15)
    })

    it.each(['0', '-20', 'near'])('cluster = %s leaves every symbol as it is', (cluster) => {
      renderSymbols(BY_LONLAT, TOWNS, FAR)
      const plain = q('g.bc-map__symbols').innerHTML
      renderSymbols({ ...BY_LONLAT, cluster }, TOWNS, FAR)
      expect(q('g.bc-map__symbols').innerHTML).toBe(plain)
      expect(counts()).toHaveLength(0)
    })

    it('zooming in splits a cluster', () => {
      renderSymbols(CLUSTERED, dataOf(SUBURBS), FAR)
      expect(symbols()).toHaveLength(1)
      renderSymbols(CLUSTERED, dataOf(SUBURBS), NEAR)
      expect(symbols()).toHaveLength(3)
      expect(counts()).toHaveLength(0)
    })

    it('leaves the rows without a size out of the clusters', () => {
      const data = dataOf([['Paris', 2.35, 48.85, 60], ['Meaux', 2.9, 48.95, -50], ['Melun', 2.65, 48.55, 0], ['Madrid', -3.7, 40.4, 15]])
      renderSymbols(CLUSTERED, data, FAR)
      expect(radius('Madrid')).toBeCloseTo(15)
      expect(counts()).toHaveLength(0)
    })

    it('merges rows that share a label', () => {
      const data = dataOf([['Quake', 2.35, 48.85, 4], ['Quake', 2.36, 48.85, 2], ['Quake', 30, 48.85, 1]])
      renderSymbols(CLUSTERED, data, FAR)
      expect(ids()).toEqual(['Quake', 'Quake'])
      expect(countTexts()).toEqual(['2'])
    })

    it('has the color of its largest member', () => {
      const props = { ...CLUSTERED, color: 'Lon' }
      renderSymbols({ ...props, cluster: 0 }, TOWNS, FAR)
      const fill = shape('Paris').getAttribute('fill')
      expect(shape('Meaux').getAttribute('fill')).not.toBe(fill)
      renderSymbols(props, TOWNS, FAR)
      expect(shape('Paris').getAttribute('fill')).toBe(fill)
    })

    it('a cluster tooltip lists its size and its top 5 members', () => {
      renderSymbols(CLUSTERED, DOZEN, { ...FAR, tooltips: true })
      const lines = tooltipOf('Town 11')?.split('\n')
      expect(lines).toEqual(['12 places', 'Town 11', 'Town 10', 'Town 9', 'Town 8', 'Town 7', 'Magnitude: 78'])
    })

    it('names the regions of a cluster, and keeps the tooltip of a symbol on its own', () => {
      const data = { labels: ['BEL', 'NLD', 'ESP'], values: [3, 2, 1] }
      renderSymbols({ cluster: 40 }, data, { ...FAR, tooltips: true })
      expect(tooltipOf('BEL')).toBe('2 places\nBelgium\nNetherlands\nTotal: 5')
      expect(tooltipOf('ESP')).toBe('Spain: 1')
    })

    it('a cluster shows its member count as a label when it has 2 or more members', () => {
      renderSymbols(CLUSTERED, TOWNS, FAR)
      expect(countTexts()).toEqual(['3'])
      const [label] = counts()
      const [x, y] = positionOf(symbol('Paris'))
      expect(label.getAttribute('data-emphasis-id')).toBe('Paris')
      expect(Number(label.getAttribute('x'))).toBeCloseTo(x)
      expect(Number(label.getAttribute('y'))).toBeCloseTo(y)
    })

    it('outlines each count with the color of its own cluster, also when two share a label', () => {
      const data = dataOf([['Quake', 2.35, 48.85, 4], ['Quake', 2.36, 48.85, 2], ['Quake', 30, 48.85, 5], ['Quake', 30.1, 48.85, 1]])
      renderSymbols({ ...CLUSTERED, color: 'Lon' }, data, FAR)
      const halos = counts().map(label => label.getAttribute('stroke'))
      const fills = symbols().map(element => element.querySelector('path')!.getAttribute('fill'))
      expect(new Set(fills).size).toBe(2)
      expect(d3.sort(halos)).toEqual(d3.sort(fills))
    })

    it('writes a count that has to leave its circle in the colors of a label outside', () => {
      const props: Props = { ...CLUSTERED, sizeLegend: 'false' }
      renderSymbols(props, TOWNS, FAR)
      const { projection, width, height } = lastContext
      const [lon, lat] = projection.invert!([width / 2, height - 3])!
      renderSymbols(props, dataOf([['South', lon, lat, 60], ['Next', lon, lat, 30]]), FAR)
      const [count] = counts()
      const outsideGap = gapBetween(count, symbol('South'))
      expect(count.textContent).toBe('2')
      expect(outsideGap).toBeGreaterThan(0)
      expect(count.getAttribute('fill')).toBe(TEXT_FILL)
      expect(count.getAttribute('stroke')).toBe(MAP_BACKGROUND)
    })

    it('writes the count of a cluster instead of the name of its largest member', () => {
      renderSymbols({ ...CLUSTERED, labels: 'name' }, TOWNS, FAR)
      const names = all('.bc-map__symbol-labels text').map(label => label.textContent)
      expect(names).toEqual(['Madrid'])
      expect(countTexts()).toEqual(['3'])
    })

    it.each<[string, Props]>([
      ['a small circle', { maxSize: 4 }],
      ['a spike', { shape: 'spike' }],
    ])('writes the count beside %s', (_, props) => {
      renderSymbols({ ...CLUSTERED, ...props }, TOWNS, FAR)
      const [x] = positionOf(symbol('Paris'))
      expect(countTexts()).toEqual(['3'])
      expect(Number(counts()[0].getAttribute('x'))).toBeGreaterThan(x + 3)
    })

    it.each(['arrow', 'spike'])('writes the count of each %s beside it, clear of the others', (name) => {
      const others: Place[] = [
        ['Versailles', 2.13, 48.8, 22], ['Reims', 4.03, 49.26, 18], ['Rouen', 1.1, 49.44, 14], ['Orleans', 1.9, 47.9, 12],
        ['Lille', 3.06, 50.63, 25], ['Brussels', 4.35, 50.85, 40], ['Antwerp', 4.4, 51.22, 20], ['Amsterdam', 4.9, 52.37, 35],
        ['Rotterdam', 4.48, 51.92, 24], ['Cologne', 6.96, 50.94, 27], ['London', -0.12, 51.5, 80], ['Madrid', -3.7, 40.4, 45],
        ['Rome', 12.5, 41.9, 38], ['Milan', 9.19, 45.46, 28], ['Turin', 7.69, 45.07, 15], ['Berlin', 13.4, 52.52, 42],
      ]
      const data = dataOf([...SUBURBS, ...others])
      renderSymbols({ ...CLUSTERED, shape: name }, data, { center: '5,48', zoom: '3' })
      expectNearestToOwn(counts())
      for (const count of counts()) {
        const ownGap = gapBetween(count, ownSymbol(count))
        expect(ownGap).toBeLessThan(5)
      }
    })

    it.each(['arrow', 'spike'])('keeps the count of a lone %s cluster next to it', (name) => {
      const others: Place[] = [['Madrid', -3.7, 40.4, 45], ['Berlin', 13.4, 52.52, 30], ['Warsaw', 21, 52.23, 26]]
      renderSymbols({ ...CLUSTERED, shape: name }, dataOf([...SUBURBS, ...others]), { center: '5,48', zoom: '3' })
      expect(countTexts()).toEqual(['3'])
      expectNearestToOwn(counts())
      expect(gapBetween(counts()[0], symbol('Paris'))).toBeLessThan(5)
    })

    it('puts the count of an arrow against its shaft, far from the tip of its neighbour', () => {
      const others: Place[] = [['Madrid', -3.7, 40.4, 45], ['Berlin', 13.4, 52.52, 30], ['Warsaw', 21, 52.23, 26]]
      renderSymbols({ ...CLUSTERED, shape: 'arrow' }, dataOf([...SUBURBS, ...others]), { center: '5,48', zoom: '3' })
      const [count] = counts()
      const ownGap = gapBetween(count, symbol('Paris'))
      const otherGaps = ['Madrid', 'Berlin', 'Warsaw'].map(id => gapBetween(count, symbol(id)))
      expect(Math.min(...otherGaps)).toBeGreaterThan(3 * ownGap)
    })

    it('links a count to its arrow when callouts = true and there is no room beside it', () => {
      const ring = d3.range(8).map((index): Place => {
        const angle = index * Math.PI / 4
        return [`Ring ${index}`, 2.35 + 7 * Math.cos(angle), 48.85 + 4.5 * Math.sin(angle), 60]
      })
      const data = dataOf([['Paris', 2.35, 48.85, 60], ['Meaux', 2.36, 48.85, 40], ...ring])
      const props = { ...CLUSTERED, shape: 'arrow', cluster: 5 }
      renderSymbols(props, data, FAR)
      expect(counts()).toHaveLength(0)
      renderSymbols({ ...props, callouts: 'true' }, data, FAR)
      expect(countTexts()).toEqual(['2'])
      expect(all('.bc-map__cluster-labels line.bc-map__callout')).toHaveLength(1)
    })

    it.each([
      ['alone', ['Meaux']],
      ['with another symbol', ['Meaux', 'Madrid']],
    ])('highlights the cluster of a merged row, %s', (_, targets) => {
      const data = dataOf([...SUBURBS, ['Madrid', -3.7, 40.4, 25], ['Warsaw', 21, 52.23, 26]])
      const highlights = targets.map(target => ({ target }))
      renderSymbols(CLUSTERED, data, { ...FAR, highlights })
      expect(isDimmed(symbol('Paris'))).toBe(false)
      expect(isDimmed(counts()[0])).toBe(false)
      expect(isDimmed(symbol('Madrid'))).toBe(!targets.includes('Madrid'))
      expect(isDimmed(symbol('Warsaw'))).toBe(true)
    })

    it('follows the highlight of a merged row into the next scene', async () => {
      const source = `chart map {
        center = "2.5,48.8"
        zoom = 8
        symbols { at = "lonlat" lon = "Lon" lat = "Lat" size = "A" cluster = 20 }
        data {
          series = "Lon","Lat","A"
          "Paris" = 2.35,48.85,60
          "Meaux" = 2.9,48.95,30
          "Madrid" = -3.7,40.4,90
        }
        scene "far" { zoom = 3 highlight "Meaux" }
      }`
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      renderChart(container, definition, { sceneIndex: 0, transition: true })
      await new Promise(resolve => setTimeout(resolve, 800))
      expect(countTexts()).toEqual(['2'])
      expect(isDimmed(symbol('Paris'))).toBe(false)
      expect(isDimmed(symbol('Madrid'))).toBe(true)
    })

    it.each(['Netherlands', 'NLD'])('highlights the cluster of a merged region (%s), but not the region of its largest member', (target) => {
      const data = { labels: ['BEL', 'NLD', 'ESP'], values: [3, 2, 1] }
      const region = (id: string) => q(`path.bc-map__region[data-region-id="${id}"]`)
      renderSymbols({ cluster: 40 }, data, { ...FAR, highlights: [{ target }] })
      expect(isDimmed(symbol('BEL'))).toBe(false)
      expect(isDimmed(symbol('ESP'))).toBe(true)
      expect(isDimmed(region('NLD'))).toBe(false)
      expect(isDimmed(region('BEL'))).toBe(true)
    })

    it.each([
      ['25,110', ['25']],
      ['110', ['100', '50', '10']],
    ])('leaves out the legend values no cluster reaches, which would outgrow the legend (%s)', (sizeLegendValues, expected) => {
      renderSymbols({ ...CLUSTERED, sizeLegendValues }, TOWNS, FAR)
      const values = all('.bc-map__legend__size text').map(text => text.textContent)
      expect(values).toEqual(expected)
    })

    it.each<ChartOptions['legendPosition']>(['top', 'left', 'bottom-right'])('sizes the legend like the clusters (%s)', (legendPosition) => {
      renderSymbols({ ...CLUSTERED, sizeLegendValues: '25,100' }, TOWNS, { ...FAR, legendPosition })
      const [largest, smallest] = all('.bc-map__legend__size path').map(circleRadius)
      expect(all('.bc-map__legend__block')).toHaveLength(1)
      expect(largest).toBeCloseTo(radius('Paris'))
      expect(smallest).toBeCloseTo(radius('Madrid'))
    })

    it('leaves room for the legend of the largest cluster', () => {
      const data = dataOf(d3.range(10).map((index): Place => [`Town ${index}`, 2.35, 48.85, 19]))
      const single = { ...data, labels: data.labels.slice(0, 1) }
      const heightLeft = (chartData: ChartData, props: Props) => {
        renderSymbols(props, chartData, FAR)
        return lastContext.height
      }
      const bestRounded = dataOf([['Paris', 2.35, 48.85, 100]])
      expect(heightLeft(single, BY_LONLAT)).toBeGreaterThan(heightLeft(bestRounded, BY_LONLAT))
      expect(heightLeft(data, CLUSTERED)).toBe(heightLeft(bestRounded, BY_LONLAT))
    })

    it('clusters keep a stable element across scenes when the largest member is unchanged', async () => {
      const source = `chart map {
        center = "2.5,48.8"
        zoom = 3
        symbols { at = "lonlat" lon = "Lon" lat = "Lat" size = "A" cluster = 20 }
        data {
          series = "Lon","Lat","A","B"
          "Paris" = 2.35,48.85,60,40
          "Meaux" = 2.9,48.95,30,20
          "Madrid" = -3.7,40.4,90,15
        }
        scene "next" { symbols { size = "B" } }
      }`
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      const paris = symbol('Paris')
      renderChart(container, definition, { sceneIndex: 0, transition: true })
      await new Promise(resolve => setTimeout(resolve, 800))
      expect(symbol('Paris')).toBe(paris)
      expect(ids()).toEqual(['Paris', 'Madrid'])
      expect(radius('Madrid')).toBeCloseTo(15)
      expect(countTexts()).toEqual(['2'])
    })
  })

  describe('size legend', () => {
    const legendShapes = () => all('.bc-map__legend__size path')
    const legendTexts = () => all('.bc-map__legend__size text').map(text => text.textContent)

    it('outlines the key of missing data, as on the map, or it would be lost on a dark legend', () => {
      const [population] = COUNTRIES.series!
      const data = { ...COUNTRIES, series: [population, { name: 'Growth', values: [1, 2, NaN] }] }
      renderSymbols({ ...BY_POPULATION, color: 'Growth' }, data)
      const outlines = all('.bc-map__legend__item').map(item => item.querySelector('rect')!.getAttribute('stroke'))
      expect(outlines.at(-1)).toBe(TEXT_FILL)
      expect(outlines.slice(0, -1).every(stroke => stroke === null)).toBe(true)
    })

    it('draws nested circles with formatted values; sizeLegend = false hides it', () => {
      renderSymbols({ ...BY_POPULATION, numberFormat: '|.0f| M' })
      expect(legendTexts()).toEqual(['100 M', '50 M', '10 M'])
      const radii = legendShapes().map(circleRadius)
      expect(radii[0]).toBe(radius('FRA'))
      expect(radii[1]).toBeCloseTo(radius('ESP'))
      const bottoms = legendShapes().map((element, index) => positionOf(element)[1] + radii[index])
      expect(bottoms[1]).toBeCloseTo(bottoms[0])
      expect(bottoms[2]).toBeCloseTo(bottoms[0])
      renderSymbols({ ...BY_POPULATION, sizeLegend: 'false' })
      expect(q('.bc-map__legend').childElementCount).toBe(0)
    })

    it('uses the layer shape', () => {
      renderSymbols({ ...BY_POPULATION, shape: 'spike', maxSize: 20 })
      const [largest] = legendShapes()
      expect(largest.getAttribute('d')).toBe(symbolPath('spike', 20))
      expect(outline('FRA')).toBe(symbolPath('spike', 20))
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
    let advance: (ms: number) => Promise<void>
    const settleTween = () => advance(800)

    beforeEach(() => {
      advance = controlClock()
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    function renderScenes(scene: string, shapeName = 'circle'): () => void {
      const source = `chart map {
        symbols { size = "A" shape = "${shapeName}" sizeLegend = false }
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
      const franceShape = shape('FRA')
      goToScene()
      expect(symbol('FRA')).toBe(france)
      expect(shape('FRA')).toBe(franceShape)
      expect(radius('FRA')).toBe(30)
      expect(radius('ITA')).toBeCloseTo(0, 1)
      await settleTween()
      expect(shape('FRA')).toBe(franceShape)
      expect(radius('FRA')).toBe(15)
      expect(radius('ITA')).toBeCloseTo(30 * Math.SQRT1_2)
      expect(symbol('ESP')).toBeNull()
    })

    it.each(['circle', 'square', 'spike', 'arrow'])('grows and shrinks a %s from the start of the scene change', async (name) => {
      const goToScene = renderScenes(`symbols { size = "B" shape = "${name}" }`, name)
      goToScene()
      const [entering, leaving] = [outline('ITA'), outline('ESP')]
      await advance(100)
      expect(outline('ITA')).not.toBe(entering)
      expect(outline('ESP')).not.toBe(leaving)
      await settleTween()
      expect(symbol('ESP')).toBeNull()
    })

    it('keeps the largest symbols at the back after a scene change', async () => {
      const goToScene = renderScenes('symbols { size = "B" }')
      expect(ids()).toEqual(['FRA', 'DEU', 'ESP'])
      goToScene()
      await settleTween()
      expect(ids()).toEqual(['DEU', 'ITA', 'FRA'])
    })

    it('sorts spikes north to south when a scene turns circles into spikes', async () => {
      const source = `chart map {
        symbols { size = "A" sizeLegend = false }
        data {
          series = "A","B"
          "ESP" = 100,100
          "DEU" = 50,""
          "FRA" = 25,50
        }
        scene "next" { symbols { size = "B" shape = "spike" } }
      }`
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      renderChart(container, definition, { sceneIndex: 0, transition: true })
      await settleTween()
      expect(ids()).toEqual(['FRA', 'ESP'])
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
