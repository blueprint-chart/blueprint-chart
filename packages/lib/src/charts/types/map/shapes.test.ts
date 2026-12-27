import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { measureTextWidth } from '../../text-measure'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { render } from './map'
import { TILE_STYLES } from './tiles/tile-style'
import { importGeometry } from './upload'

type Props = LayerConfig['props']

const NO_DATA: ChartData = { labels: [], values: [] }
const ZONE: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[0, 0], [20, 0], [20, 10], [0, 10], [0, 0]]] }
const ROUTE: GeoJSON.LineString = { type: 'LineString', coordinates: [[0, 0], [10, 0], [40, 0]] }
const STOP: GeoJSON.Point = { type: 'Point', coordinates: [5, 5] }

let lastContext: MapContext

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

  it('the label of an area takes the colors of the tiles', () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}))
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    renderLayers([area({ label: 'Here' }, 'FRA')], { center: '2.5,46.5', zoom: '5', tiles: 'dark' })
    expect(label('Here').getAttribute('fill')).toBe(TILE_STYLES.dark.labelColor)
    expect(label('Here').getAttribute('stroke')).toBe(TILE_STYLES.dark.background)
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
    expect(notice()).toContain('Areas with a geometry need a geographic basemap')
    expect(notice()).toContain('Paths need a geographic basemap')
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
