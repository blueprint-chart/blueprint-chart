import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { contrastTextColor } from '../../contrast'
import { measureTextWidth } from '../../text-measure'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import type { LabelBox } from './labels'
import { render } from './map'
import { goOffline, settleMap, stubTileServer } from './test-helpers'
import { TILE_STYLES } from './tiles/tile-style'
import { importGeometry } from './upload'

type Props = LayerConfig['props']

const NO_DATA: ChartData = { labels: [], values: [] }
const ZONE: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[0, 0], [20, 0], [20, 10], [0, 10], [0, 0]]] }
const ROUTE: GeoJSON.LineString = { type: 'LineString', coordinates: [[0, 0], [10, 0], [40, 0]] }
const STOP: GeoJSON.Point = { type: 'Point', coordinates: [5, 5] }

/** Relative to the font size. */
const LINE_HEIGHT = 1.2
const CAPITAL_HEIGHT = 0.75

let lastContext: MapContext

function textBox(text: Element, lineHeight: number): LabelBox {
  const fontSize = parseFloat(text.getAttribute('font-size')!)
  const fontWeight = text.getAttribute('font-weight') ?? undefined
  const width = measureTextWidth(text.textContent!, fontSize, fontWeight)
  const height = fontSize * lineHeight
  const shift = { start: 0, middle: width / 2, end: width }[text.getAttribute('text-anchor')!]!
  const x = Number(text.getAttribute('x')) - shift
  const y = Number(text.getAttribute('y')) - height / 2
  return { x, y, width, height }
}

function intersect(a: LabelBox, b: LabelBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function geometry(target: string, shape: GeoJSON.Geometry): LayerConfig {
  const { topojson } = importGeometry(JSON.stringify(shape))
  return { kind: 'geometry', target, props: { topojson } }
}

const GEOMETRIES = [geometry('zone', ZONE), geometry('route', ROUTE), geometry('stop', STOP)]

describe('areas and paths', () => {
  let container: HTMLElement

  const q = (selector: string) => container.querySelector(selector)!
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const areas = () => all('.bc-map__plane path.bc-map__area')
  const paths = () => all('.bc-map__plane path.bc-map__path')
  const region = (id: string) => q(`path.bc-map__region[data-region-id="${id}"]`)
  const label = (text: string) => all('.bc-map__shape-labels text').find(element => element.textContent === text)!
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''

  function renderLayers(layers: LayerConfig[], options: ChartOptions = {}, data = NO_DATA): void {
    render(container, data, { basemap: 'world-countries', layers: [...GEOMETRIES, ...layers], ...options })
  }

  function setSize(width: number, height: number): void {
    const rect = { width, height } as DOMRect
    const boundingRect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect)
    onTestFinished(() => boundingRect.mockRestore())
  }

  function codeBox(code: Element): LabelBox {
    const { x, y, width, height } = textBox(code, CAPITAL_HEIGHT)
    const { k } = lastContext.readerTransform
    const [left, top] = lastContext.readerTransform.apply([x, y])
    return { x: left, y: top, width: width * k, height: height * k }
  }

  function codesUnder(text: Element, lineHeight = LINE_HEIGHT): (string | null)[] {
    const placed = textBox(text, lineHeight)
    const covered = all('text.bc-map__tile-label').filter(code => intersect(placed, codeBox(code)))
    return covered.map(code => code.textContent)
  }

  const area = (props: Props, target?: string): LayerConfig => ({ kind: 'area', target, props })
  const path = (props: Props): LayerConfig => ({ kind: 'path', props })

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

  it('area "FRA" fills the region above the choropleth; an unknown region leaves a notice', () => {
    const regions = { kind: 'regions', props: {} }
    const data = { labels: ['FRA'], values: [1] }
    renderLayers([area({ fill: '#f5d76e', opacity: 0.4 }, 'FRA'), area({}, 'Atlantis'), regions], {}, data)
    expect(areas()).toHaveLength(1)
    const [france] = areas()
    expect(france.getAttribute('d')).toBe(region('FRA').getAttribute('d'))
    expect(france.getAttribute('fill')).toBe('#f5d76e')
    expect(france.getAttribute('fill-opacity')).toBe('0.4')
    const isAbove = region('FRA').compareDocumentPosition(france) & Node.DOCUMENT_POSITION_FOLLOWING
    expect(isAbove).toBeTruthy()
    expect(notice()).toBe('Region "Atlantis" not found')
  })

  describe('the label of an area over tiles', () => {
    const FRANCE_VIEW: ChartOptions = { center: '2.5,46.5', zoom: '5', tiles: 'dark' }
    const colorsOf = (text: string) => ['fill', 'stroke'].map(attribute => label(text).getAttribute(attribute))

    beforeEach(() => {
      stubTileServer()
      onTestFinished(() => {
        vi.unstubAllGlobals()
      })
    })

    it('takes the colors of the tiles', async () => {
      renderLayers([area({ label: 'Here' }, 'FRA')], FRANCE_VIEW)
      await settleMap(container)
      expect(colorsOf('Here')).toEqual([TILE_STYLES.dark.labelColor, TILE_STYLES.dark.background])
    })

    it('takes the colors of the page when the tile server is out of reach', async () => {
      goOffline()
      renderLayers([area({ label: 'Here' }, 'FRA')], FRANCE_VIEW)
      await settleMap(container)
      expect(colorsOf('Here')).toEqual(['var(--bc-text-color, #555)', 'var(--bc-map-halo, #fff)'])
    })

    it('takes the ink of the colored region under it', async () => {
      const data = { labels: ['FRA', 'DEU'], values: [1, 9] }
      renderLayers([{ kind: 'regions', props: {} }, area({ label: 'Here' }, 'FRA')], FRANCE_VIEW, data)
      await settleMap(container)
      const fill = region('FRA').getAttribute('fill')!
      expect(colorsOf('Here')).toEqual([contrastTextColor(fill), fill])
    })

    it('takes the ink of the highlighted region under it when a marker is highlighted too', async () => {
      const data = { labels: ['FRA', 'DEU'], values: [1, 9] }
      const marker = { kind: 'marker', target: 'Bern', props: { at: '7.45,46.95' } }
      const highlights = [{ target: 'France' }, { target: 'Bern' }]
      renderLayers([{ kind: 'regions', props: {} }, area({ label: 'Here' }, 'FRA'), marker], { ...FRANCE_VIEW, highlights }, data)
      await settleMap(container)
      const fill = region('FRA').getAttribute('fill')!
      expect(colorsOf('Here')).toEqual([contrastTextColor(fill), fill])
    })
  })

  it('finds the region of an area by name', () => {
    renderLayers([area({}, 'France')])
    expect(areas()[0].getAttribute('d')).toBe(region('FRA').getAttribute('d'))
  })

  it('area and path draw uploaded geometry, and refuse the wrong kind', () => {
    renderLayers([area({ geometry: 'zone', stroke: '#c0392b' }), path({ geometry: 'route', stroke: '#222222', strokeWidth: 3 })])
    expect(areas()[0].getAttribute('d')).toMatch(/^M.*Z$/)
    expect(areas()[0].getAttribute('stroke')).toBe('#c0392b')
    expect(paths()[0].getAttribute('d')).toMatch(/^M[^Z]*$/)
    expect(paths()[0].getAttribute('stroke')).toBe('#222222')
    expect(paths()[0].getAttribute('stroke-width')).toBe('3')
    expect(paths()[0].getAttribute('fill')).toBe('none')
    expect(notice()).toBe('')

    renderLayers([path({ geometry: 'zone' })])
    expect(paths()[0].getAttribute('d')).toMatch(/Z$/)
    expect(paths()[0].getAttribute('fill')).toBe('none')

    renderLayers([area({ geometry: 'route' }), path({ geometry: 'stop' })])
    expect(areas()).toHaveLength(0)
    expect(paths()).toHaveLength(0)
    expect(notice()).toContain('Geometry "route" has no area to fill')
    expect(notice()).toContain('Geometry "stop" has no line to draw')
  })

  it('says when there is nothing to draw', () => {
    const corrupt = { kind: 'geometry', target: 'corrupt', props: { topojson: '{oops' } }
    renderLayers([corrupt, area({ geometry: 'zones' }), area({}), path({}), path({ geometry: 'corrupt' })])
    expect(notice()).toContain('Geometry "zones" is not defined')
    expect(notice()).toContain('Geometry "corrupt" could not be read')
    expect(notice()).toContain('An area needs a region or a geometry')
    expect(notice()).toContain('A path needs a geometry')
  })

  it('suggests the nearest geometry', () => {
    renderLayers([path({ geometry: 'rout' })])
    expect(notice()).toBe('Geometry "rout" is not defined. Did you mean "route"?')
  })

  it.each([['dashed', '6,4'], ['dotted', '2,4'], ['solid', 'none'], ['wavy', 'none']])('dash = "%s" sets stroke-dasharray to %s', (dash, expected) => {
    renderLayers([path({ geometry: 'route', dash })])
    expect(paths()[0].getAttribute('stroke-dasharray')).toBe(expected)
  })

  it('area and path labels are placed at the shape centre / line midpoint', () => {
    renderLayers([area({ geometry: 'zone', label: 'Zone' }), path({ geometry: 'route', label: 'Route' })], { center: '15,5', zoom: '3' })
    const [zoneX, zoneY] = lastContext.project([10, 5])!
    expect(Number(label('Zone').getAttribute('x'))).toBeCloseTo(zoneX, 0)
    expect(Number(label('Zone').getAttribute('y'))).toBeCloseTo(zoneY, 0)
    const [routeX, routeY] = lastContext.project([20, 0])!
    expect(Number(label('Route').getAttribute('x'))).toBeCloseTo(routeX, 0)
    expect(Math.abs(Number(label('Route').getAttribute('y')) - routeY)).toBeLessThan(20)
  })

  it('links the label of a path to a point that no other label covers', () => {
    const paris = { kind: 'marker', target: 'Paris', props: { at: '18,0', labelPosition: 'E' } }
    renderLayers([path({ geometry: 'route', label: 'Route' }), paris], { center: '20,0', zoom: '3' })
    const parisLeft = Number(q('.bc-map__marker-labels text').getAttribute('x'))
    const parisRight = parisLeft + measureTextWidth('Paris', 12, 600)
    const [midpoint] = lastContext.project([20, 0])!
    expect(midpoint).toBeGreaterThan(parisLeft)
    expect(midpoint).toBeLessThan(parisRight)
    expect(label('Route')).toBeDefined()
    const starts = all('.bc-map__shape-labels line').map(line => Number(line.getAttribute('x1')))
    const covered = starts.filter(x => x > parisLeft && x < parisRight)
    expect(covered).toEqual([])
  })

  it('links the label of a path to a point that the label of an area does not cover', () => {
    const square: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[10, -3], [10, 3], [16, 3], [16, -3], [10, -3]]] }
    const france = area({ geometry: 'square', label: 'France' })
    const paris = { kind: 'marker', target: 'Paris', props: { at: '19,0', labelPosition: 'E' } }
    const route = path({ geometry: 'route', label: 'Route' })
    renderLayers([geometry('square', square), route, france, paris], { center: '20,0', zoom: '3' })
    const { x: left, width } = textBox(label('France'), LINE_HEIGHT)
    const [covered] = lastContext.project([16, 0])!
    expect(covered).toBeGreaterThan(left)
    expect(covered).toBeLessThan(left + width)
    const { x, width: routeWidth } = textBox(label('Route'), LINE_HEIGHT)
    const [line] = all('.bc-map__shape-labels line')
    const start = line ? Number(line.getAttribute('x1')) : x + routeWidth / 2
    expect(start < left || start > left + width).toBe(true)
  })

  it('lets the pointer through to the regions', () => {
    renderLayers([area({}, 'FRA'), path({ geometry: 'route' })])
    expect(areas()[0].closest('[pointer-events="none"]')).not.toBeNull()
    expect(paths()[0].closest('[pointer-events="none"]')).not.toBeNull()
  })

  it('dims an area with its region', () => {
    renderLayers([area({ opacity: 0.4 }, 'France')], { highlights: [{ target: 'DEU' }] })
    expect(areas()[0].classList.contains('bc-map--dimmed')).toBe(true)
    expect(areas()[0].getAttribute('fill-opacity')).toBe('0.4')
  })

  it('needs a geographic basemap to draw a geometry, not a region', async () => {
    await loadBasemap('us-states-hex')
    renderLayers([area({ geometry: 'zone' }), path({ geometry: 'route' }), area({}, 'CA')], { basemap: 'us-states-hex' })
    expect(areas()).toHaveLength(1)
    expect(areas()[0].getAttribute('d')).toBe(region('06').getAttribute('d'))
    expect(paths()).toHaveLength(0)
    expect(notice()).toBe('Areas with a geometry and paths need a geographic basemap')
  })

  describe.each([600, 375])('on a tile grid in a chart %i px wide', (width) => {
    it.each([
      ['eu-countries-tiles', 'FRA', 'France area'],
      ['eu-countries-tiles', 'CHE', 'Swiss area'],
      ['us-states-hex', 'TX', 'Texas'],
    ])('of %s, the label of %s covers no code', async (basemap, target, text) => {
      setSize(width, 400)
      await loadBasemap(basemap)
      renderLayers([area({ label: text }, target)], { basemap })
      expect(lastContext.width).toBe(width)
      expect(all('text.bc-map__tile-label').length).toBeGreaterThan(0)
      expect(codesUnder(label(text))).toEqual([])
    })

    it('the label of an area hides no value', async () => {
      setSize(width, 400)
      await loadBasemap('eu-countries-tiles')
      const regions = { kind: 'regions', props: { labels: 'value' } }
      const data = { labels: ['FRA', 'DEU'], values: [1, 2] }
      renderLayers([regions, area({ label: 'France area' }, 'FRA')], { basemap: 'eu-countries-tiles' }, data)
      const values = all('.bc-map__region-labels text').map(text => text.textContent)
      expect(values.sort()).toEqual(['1', '2'])
    })
  })

  it.each([343, 265])('the label of a state between others touches no code on a map %i px wide', async (width) => {
    setSize(width, 400)
    await loadBasemap('us-states-hex')
    renderLayers([area({ label: 'Kansas' }, 'KS')], { basemap: 'us-states-hex' })
    expect(all('text.bc-map__tile-label').length).toBeGreaterThan(0)
    expect(codesUnder(label('Kansas'), CAPITAL_HEIGHT)).toEqual([])
  })

  it.each([343, 268])('the outline of the label of a state is at least 1 px from the codes on a map %i px wide', async (width) => {
    setSize(width, 400)
    await loadBasemap('us-states-hex')
    renderLayers([area({ label: 'Kansas' }, 'KS')], { basemap: 'us-states-hex' })
    const kansas = label('Kansas')
    const outlineWidth = Number(kansas.getAttribute('stroke-width'))
    const fontSize = parseFloat(kansas.getAttribute('font-size')!)
    expect(outlineWidth).toBeGreaterThan(0)
    const spacing = outlineWidth + 2
    expect(codesUnder(kansas, CAPITAL_HEIGHT + spacing / fontSize)).toEqual([])
  })

  it('the label of a state goes to the free side of its tile rather than between two rows', async () => {
    setSize(265, 400)
    await loadBasemap('us-states-hex')
    renderLayers([area({ label: 'Texas area' }, 'TX')], { basemap: 'us-states-hex' })
    expect(codesUnder(label('Texas area'))).toEqual([])
  })

  it('the label of an area stays off the codes of a tile grid the reader zooms', async () => {
    await loadBasemap('eu-countries-tiles')
    renderLayers([area({ label: 'France area' }, 'FRA')], { basemap: 'eu-countries-tiles', interactive: true })
    q('.bc-map__controls__zoom-in').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(lastContext.readerTransform.k).toBe(2)
    expect(codesUnder(label('France area'))).toEqual([])
  })

  it('fades in and out between scenes, above the regions', async () => {
    const definition = astToDefinition(parse(`chart map {
      area "FRA" { }
      scene "next" { area "FRA" { visible = false } area "DEU" { opacity = 0.5 } }
    }`))
    renderChart(container, definition)
    renderChart(container, definition, { sceneIndex: 0, transition: true })
    const entering = areas().find(element => element.getAttribute('data-emphasis-id') === 'DEU')!
    expect(areas()).toHaveLength(2)
    expect(entering.getAttribute('fill-opacity')).toBe('0')
    await new Promise(resolve => setTimeout(resolve, 800))
    expect(areas()).toEqual([entering])
    expect(entering.getAttribute('fill-opacity')).toBe('0.5')
    const isAbove = q('.bc-map__patterns').compareDocumentPosition(entering) & Node.DOCUMENT_POSITION_FOLLOWING
    expect(isAbove).toBeTruthy()
  })
})
