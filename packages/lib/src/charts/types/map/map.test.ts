import * as d3 from 'd3'
import { topology } from 'topojson-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LAYER_KINDS } from '../../../dsl/layer-kinds'
import { parse } from '../../../dsl/parser'
import { serialize } from '../../../dsl/serializer'
import { needAsset, settleAssets } from '../../../render/assets'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { contrastTextColor } from '../../contrast'
import { measureTextWidth } from '../../text-measure'
import type { ChartData, ChartOptions } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { orderedMapLayers, registerMapLayer, type MapContext } from './context'
import { withoutDistantParts } from './distant-parts'
import { setReaderView } from './interaction'
import { labelSize } from './labels'
import { render } from './map'
import { markerBoxes } from './markers'
import { groundPoint, tiltMatrix } from './tilt'
import { importGeometry } from './upload'

const NO_DATA: ChartData = { labels: [], values: [] }
const WORLD: ChartOptions = { basemap: 'world-countries' }
const PROJECTIONS = ['equal-earth', 'natural-earth', 'mercator', 'albers-usa', 'conic-conformal', 'conic-equal-area', 'orthographic']
const PLOT_GROUPS = ['g.bc-map__plane', 'g.bc-map__overlay', 'g.bc-map__legend', 'text.bc-map__notice']

describe('map chart', () => {
  let container: HTMLElement

  const regions = () => container.querySelectorAll('path.bc-map__region')
  const region = (id: string) => container.querySelector(`path.bc-map__region[data-region-id="${id}"]`)
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
  const plane = () => container.querySelector('.bc-map__plane')!

  async function settle(): Promise<void> {
    await settleAssets(container)
    await Promise.resolve()
  }

  beforeEach(() => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  it('draws a notice first, then the regions once the basemap is loaded', async () => {
    render(container, NO_DATA, WORLD)
    expect(notice()).toContain('Loading map')
    expect(await settleAssets(container)).toBe(true)
    render(container, NO_DATA, WORLD)
    expect(regions().length).toBeGreaterThan(170)
    expect(region('FRA')).not.toBeNull()
    expect(notice()).toBe('')
  })

  it('exposes the plot groups', () => {
    render(container, NO_DATA, WORLD)
    const plot = container.querySelector('svg.bc-map')!
    for (const selector of PLOT_GROUPS) {
      expect(plot.querySelectorAll(selector)).toHaveLength(1)
    }
  })

  it('re-renders by itself in the browser path when the basemap arrives', async () => {
    render(container, NO_DATA, WORLD)
    await settle()
    expect(regions().length).toBeGreaterThan(170)
    expect(container.querySelectorAll('.bc-frame')).toHaveLength(1)
  })

  it('keeps the theme and the accessible name when it re-renders by itself', async () => {
    const source = 'chart map { title = "Hello" marker "A" { at = "0,0" } }'
    renderChart(container, astToDefinition(parse(source)), { theme: 'dark' })
    await settle()
    expect(region('FRA')).not.toBeNull()
    expect(container.querySelectorAll('.bc-frame.bc-theme-dark')).toHaveLength(1)
    expect(container.querySelector('svg.bc-map')!.getAttribute('aria-label')).toBe('Hello')
  })

  it('leaves the container alone when something else was rendered meanwhile', async () => {
    render(container, NO_DATA, WORLD)
    container.replaceChildren()
    await settle()
    expect(container.childElementCount).toBe(0)
  })

  it('keeps the last width when it changes while the basemap loads', async () => {
    const drawnWidths: Array<string | null> = []
    registerMapLayer('test-width', ctx => drawnWidths.push(ctx.svg.getAttribute('width')), 90, true)
    container.dataset.bcContentHeight = '400'
    for (const width of ['628', '268']) {
      container.dataset.bcContentWidth = width
      render(container, NO_DATA, { ...WORLD, frame: null })
    }
    drawnWidths.length = 0
    await settle()
    expect(regions().length).toBeGreaterThan(170)
    expect(new Set(drawnWidths)).toEqual(new Set(['268']))
    expect(container.querySelector('svg.bc-map')!.getAttribute('width')).toBe('268')
  })

  it('never writes NaN into the DOM (antimeridian, poles, every projection)', async () => {
    await loadBasemap('world-countries')
    for (const projection of PROJECTIONS) {
      render(container, NO_DATA, { ...WORLD, projection })
      expect(regions().length, projection).toBeGreaterThan(170)
      expect(container.innerHTML, projection).not.toMatch(/NaN|Infinity/)
    }
  })

  it.each([
    { zoom: '5000' },
    { zoom: '-5000' },
    { zoom: '40' },
    { zoom: '20' },
    { zoom: '3', center: '0,90' },
    { zoom: '3', center: '0,-90' },
  ])('never writes NaN into the DOM (extreme view %o)', async (view) => {
    await loadBasemap('world-countries')
    for (const projection of PROJECTIONS) {
      render(container, NO_DATA, { ...WORLD, projection, ...view })
      const isBroken = /NaN|Infinity/.test(container.innerHTML)
      expect(isBroken, projection).toBe(false)
    }
  })

  it('leaves the off-screen geometry out of a zoomed plot', async () => {
    await loadBasemap('world-countries')
    const mercator = { ...WORLD, projection: 'mercator' }
    render(container, NO_DATA, mercator)
    const worldSize = plane().innerHTML.length
    render(container, NO_DATA, { ...mercator, center: '2.35,48.85', zoom: '14' })
    expect(plane().innerHTML.length).toBeLessThan(worldSize)
  })

  it.each([
    ['an empty object', {}],
    ['null', null],
    ['a topology without a region collection', { type: 'Topology', arcs: [], objects: { regions: {} } }],
  ])('shows a notice when the basemap file is %s', async (_, asset) => {
    setAssetLoader(async () => asset)
    render(container, NO_DATA, WORLD)
    await settle()
    expect(notice()).toBe('Could not load the map "World countries"')
    expect(regions()).toHaveLength(0)
  })

  it('shows a notice when a layer throws while the map re-renders by itself', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failure = new Error('broken layer')
    const drawBroken = () => {
      throw failure
    }
    registerMapLayer('test-broken', drawBroken, 40)
    render(container, NO_DATA, { ...WORLD, layers: [{ kind: 'test-broken', props: {} }] })
    await settle()
    expect(notice()).toBe('Could not draw the map')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[blueprint-chart]'), failure)
    warn.mockRestore()
  })

  it('shows a notice and no regions when the basemap fails to load', async () => {
    setAssetLoader(() => Promise.reject(new Error('404')))
    render(container, NO_DATA, WORLD)
    await settle()
    expect(notice()).toContain('Could not load')
    expect(regions()).toHaveLength(0)
  })

  it.each([
    ['a failed download', () => Promise.reject(new Error('503')), 'Could not load the map "FRA ADM1"'],
    ['an HTML error page', async () => '<html>', 'Could not load the map "FRA ADM1"'],
  ])('%s of a hosted geography leaves a notice and no crash', async (_, loader, message) => {
    setAssetLoader(loader)
    const options = { basemap: 'gb:FRA-ADM1', frame: { title: 'Regions' } }
    render(container, NO_DATA, options)
    await settle()
    render(container, NO_DATA, options)
    expect(notice()).toBe(message)
    expect(container.querySelector('.bc-frame-title')!.textContent).toBe('Regions')
    expect(regions()).toHaveLength(0)
  })

  it('names an unknown basemap in the notice', () => {
    render(container, NO_DATA, { basemap: 'nope' })
    expect(notice()).toBe('Unknown basemap "nope"')
  })

  it('suggests the nearest basemap in the notice', () => {
    render(container, NO_DATA, { basemap: 'world-country' })
    expect(notice()).toBe('Unknown basemap "world-country". Did you mean "world-countries"?')
  })

  describe('in a narrow plot', () => {
    const WIDTH = 200
    const HEIGHT = 300
    const INSET = 6
    const FONT_PX = 11
    const LINE_PX = 15
    const LONG_NAME = 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch'

    const lines = () => [...container.querySelectorAll('.bc-map__notice tspan')]
    const lineTexts = () => lines().map(line => line.textContent!)

    beforeEach(() => {
      const box = { width: WIDTH, height: HEIGHT } as DOMRect
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box)
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    function expectInsidePlot(): void {
      const widths = lineTexts().map(text => measureTextWidth(text, FONT_PX))
      const firstBaseline = Number(container.querySelector('.bc-map__notice')!.getAttribute('y'))
      const lastBaseline = firstBaseline + (lines().length - 1) * LINE_PX
      const steps = lines().map(line => Number(line.getAttribute('dy')))
      expect(Math.max(...widths)).toBeLessThanOrEqual(WIDTH - 2 * INSET)
      expect(firstBaseline).toBeGreaterThan(FONT_PX)
      expect(lastBaseline).toBe(HEIGHT - INSET)
      expect(steps).toEqual(steps.map((_, index) => index === 0 ? 0 : LINE_PX))
    }

    it('splits a long notice over several lines, all inside the plot', () => {
      render(container, NO_DATA, { basemap: 'a basemap with quite a long name' })
      expect(lineTexts().length).toBeGreaterThan(1)
      expect(lineTexts().join(' ')).toBe('Unknown basemap "a basemap with quite a long name"')
      expectInsidePlot()
    })

    it('breaks a word that is wider than the plot', () => {
      render(container, NO_DATA, { basemap: LONG_NAME })
      expect(lineTexts().join('')).toContain(LONG_NAME)
      expectInsidePlot()
    })

    it('stacks several notices when some are split', async () => {
      await loadBasemap('world-countries')
      const messages = ['The first message is far too long for one line', 'Short', 'The last message is also too long for one line']
      registerMapLayer('test-notices', ctx => messages.forEach(ctx.notice), 40)
      render(container, NO_DATA, { ...WORLD, layers: [{ kind: 'test-notices', props: {} }] })
      expect(lineTexts().length).toBeGreaterThan(messages.length)
      expect(lineTexts().join(' ')).toBe(messages.join(' '))
      expectInsidePlot()
    })

    it('counts the messages that would cover too much of the map', async () => {
      await loadBasemap('world-countries')
      const messages = d3.range(10).map(index => `Message ${index}`)
      registerMapLayer('test-notices', ctx => messages.forEach(ctx.notice), 40)
      render(container, NO_DATA, { ...WORLD, layers: [{ kind: 'test-notices', props: {} }] })
      expect(lineTexts()).toEqual([...messages.slice(0, 4), 'and 6 more messages'])
      expectInsidePlot()
    })

    it('shortens a first message that would cover too much of the map', async () => {
      await loadBasemap('world-countries')
      const longMessage = d3.range(5).map(() => LONG_NAME.slice(0, 26)).join(' ')
      registerMapLayer('test-notices', ctx => [longMessage, 'Short'].forEach(ctx.notice), 40)
      render(container, NO_DATA, { ...WORLD, layers: [{ kind: 'test-notices', props: {} }] })
      expect(lineTexts()).toHaveLength(5)
      expect(lineTexts().at(-2)).toMatch(/…$/)
      expect(lineTexts().at(-1)).toBe('and 1 more message')
      expectInsidePlot()
    })

    it('never cuts the message of a map that cannot be drawn', () => {
      const names = d3.range(40).map(index => `name-${index}`)
      const basemap = names.join(' ')
      render(container, NO_DATA, { basemap })
      expect(lineTexts().join(' ')).toBe(`Unknown basemap "${basemap}"`)
    })
  })

  describe('messages on a tile grid', () => {
    const LINE_PX = 15
    const FONT_PX = 11
    const GRID: ChartOptions = { basemap: 'world-countries-tiles', frame: null }
    const LONG_MESSAGE = 'Areas with a geometry, markers, insets, symbols placed by coordinates, relief, buildings and tilt need a geographic basemap'
    const MESSAGES = [LONG_MESSAGE, '1 row not matched: "Portland, Oregon"']

    const lineTexts = () => [...container.querySelectorAll('.bc-map__notice tspan')].map(line => line.textContent!)
    const codes = () => [...container.querySelectorAll('.bc-map__tile-label')]
    const bottomOf = (code: Element) => Number(code.getAttribute('y')) + parseFloat(code.getAttribute('font-size')!) / 2
    const noticeTop = () => Number(container.querySelector('.bc-map__notice')!.getAttribute('y')) - FONT_PX

    async function drawGrid(width: number, height: number, messages: string[]): Promise<void> {
      await loadBasemap('world-countries-tiles')
      registerMapLayer('test-notices', ctx => messages.forEach(ctx.notice), 40)
      container.dataset.bcContentWidth = String(width)
      container.dataset.bcContentHeight = String(height)
      const layers = [{ kind: 'regions', props: {} }, { kind: 'test-notices', props: {} }]
      render(container, NO_DATA, { ...GRID, legend: false, layers })
    }

    it.each([
      [626, 350],
      [266, 85],
    ])('do not cover the codes on a plot of %i x %i px', async (width, height) => {
      await drawGrid(width, height, MESSAGES)
      const bottoms = codes().map(bottomOf)
      expect(bottoms.length).toBeGreaterThan(100)
      expect(Math.max(...bottoms)).toBeLessThanOrEqual(noticeTop())
    })

    it.each([
      [85, 1],
      [130, 2],
    ])('take a limited share of a plot of %i px high', async (height, lineCount) => {
      await drawGrid(266, height, MESSAGES)
      const widths = lineTexts().map(text => measureTextWidth(text, FONT_PX))
      expect(lineTexts()).toHaveLength(lineCount)
      expect(lineTexts().length * LINE_PX).toBeLessThanOrEqual(height / 4)
      expect(Math.max(...widths)).toBeLessThanOrEqual(266 - 12)
      expect(lineTexts().join(' ')).toMatch(/^Areas with a.*… and 1 more message$/)
    })

    it('counts the other messages next to a short first one', async () => {
      await drawGrid(266, 85, ['Short', 'Second', 'Third'])
      expect(lineTexts()).toEqual(['Short and 2 more messages'])
    })

    it('shortens an only message', async () => {
      await drawGrid(266, 85, [LONG_MESSAGE])
      expect(lineTexts()).toHaveLength(1)
      expect(lineTexts()[0]).toMatch(/^Areas with a.*…$/)
    })

    it('leave room for the grid on a plot shorter than a message', async () => {
      await drawGrid(266, 18, MESSAGES)
      const tops = codes().map(code => Number(code.getAttribute('y')))
      expect(Math.min(...tops)).toBeGreaterThanOrEqual(0)
      expect(d3.max(tops)! - d3.min(tops)!).toBeGreaterThan(5)
    })

    it('leave the whole plot to the grid when there are none', async () => {
      await drawGrid(626, 350, [])
      const lowest = Math.max(...codes().map(bottomOf))
      expect(lowest).toBeGreaterThan(330)
    })
  })

  it('reads the view from the DSL', async () => {
    await loadBasemap('world-countries')
    const contexts: MapContext[] = []
    registerMapLayer('test-view', ctx => contexts.push(ctx), 5, true)
    const source = 'chart map { projection = "mercator" center = "10,15" zoom = 4 marker "A" { at = "0,0" } }'
    renderChart(container, astToDefinition(parse(source)))
    const [ctx] = contexts
    expect(ctx.config.view).toMatchObject({ center: [10, 15], zoom: 4 })
    const [x, y] = ctx.project([10, 15])!
    expect(x).toBeCloseTo(ctx.width / 2)
    expect(y).toBeCloseTo(ctx.height / 2)
  })

  it('projects a point behind the globe to null', async () => {
    await loadBasemap('world-countries')
    const contexts: MapContext[] = []
    registerMapLayer('test-project', ctx => contexts.push(ctx), 5, true)
    render(container, NO_DATA, { ...WORLD, projection: 'orthographic' })
    expect(contexts[0].project([180, 0])).toBeNull()
    expect(contexts[0].project([0, 0])).not.toBeNull()
  })

  it('clips the plane to the clip region', async () => {
    await loadBasemap('world-countries')
    render(container, NO_DATA, { ...WORLD, clip: 'France' })
    const outline = container.querySelector('clipPath > path')!
    expect(outline.getAttribute('d')).toBe(region('FRA')!.getAttribute('d'))
    expect(plane().getAttribute('clip-path')).toBe(`url(#${outline.parentElement!.id})`)
  })

  it('names an unknown clip region in the notice and draws the whole basemap', async () => {
    await loadBasemap('world-countries')
    render(container, NO_DATA, { ...WORLD, clip: 'Atlantis' })
    expect(notice()).toBe('Region "Atlantis" not found')
    expect(container.querySelector('clipPath > path')).toBeNull()
  })

  it.each([
    ['the projection cannot draw it', { projection: 'albers-usa' }],
    ['it is off-screen', { projection: 'mercator', center: '139.7,35.7', zoom: '6' }],
  ])('does not clip to a region when %s', async (_, view) => {
    await loadBasemap('world-countries')
    render(container, NO_DATA, { ...WORLD, ...view, clip: 'FRA' })
    expect(notice()).toBe('Region "FRA" is outside this view')
    expect(container.querySelector('clipPath > path')).toBeNull()
  })

  describe('inside its plot', () => {
    const PARIS = 'projection = "mercator" center = "2.35,48.86" zoom = 6'

    async function draw(source: string): Promise<MapContext> {
      await loadBasemap('world-countries')
      const contexts: MapContext[] = []
      registerMapLayer('test-plot', ctx => contexts.push(ctx), 5, true)
      const definition = astToDefinition(parse(`chart map { ${source} }`))
      renderChart(container, definition)
      return contexts[0]
    }

    function clipSize(name: string): number[] | undefined {
      const clip = container.querySelector(`.bc-map__${name}`)!.getAttribute('clip-path')
      if (!clip) {
        return undefined
      }
      const id = clip.slice('url('.length, -1)
      const rect = container.querySelector(`${id} rect`)!
      return ['x', 'y', 'width', 'height'].map(side => Number(rect.getAttribute(side)))
    }

    it('clips a map with a center and a zoom, without a legend', async () => {
      const { width, height } = await draw(PARIS)
      expect(clipSize('overlay')).toEqual([0, 0, width, height])
      expect(clipSize('plane')).toEqual([0, 0, width, height])
    })

    it('stays between the header and the footer of a fixed height', async () => {
      const offsetHeight = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      offsetHeight.mockImplementation(function (this: HTMLElement) {
        return this.matches('.bc-frame-header, .bc-frame-footer') ? 30 : 0
      })
      const { svg, width, height } = await draw(`title = "Paris" heightMode = "fixed" fixedHeight = 400 ${PARIS}`)
      offsetHeight.mockRestore()
      expect(svg.getAttribute('viewBox')).toBe('0 0 600 400')
      expect(height).toBe(340)
      expect(clipSize('overlay')).toEqual([0, 0, width, height])
      expect(clipSize('plane')).toEqual([0, 0, width, height])
    })

    it.each([
      'fit = "FRA"',
      'clip = "FRA"',
      'crop = "data" legend = false regions { } data { "FRA" = 1 }',
    ])('clips a map framed on a part of its basemap (%s)', async (source) => {
      const { width, height } = await draw(source)
      expect(clipSize('overlay')).toEqual([0, 0, width, height])
    })

    it('clips the ground of a whole-world map, but not its labels and symbols', async () => {
      const { width, height } = await draw('marker "Edge" { at = "179,0" }')
      expect(clipSize('plane')).toEqual([0, 0, width, height])
      expect(clipSize('overlay')).toBeUndefined()
    })

    it('clips a whole-world map once the reader has zoomed in', async () => {
      await draw('interactive = true')
      expect(clipSize('overlay')).toBeUndefined()
      setReaderView(container, { center: [2.35, 48.86], zoom: 5 })
      await vi.waitFor(() => expect(clipSize('overlay')).toBeDefined())
    })
  })

  describe('height', () => {
    const NARROW = 343
    const WIDE = 600
    const DATA = 'data { "France" = 1 "Japan" = 2 "Brazil" = 3 }'
    const MAP = `regions { } legend = false ${DATA}`

    /** A page without a height of its own, unless one is given. */
    async function draw(source: string, width = NARROW, pageHeight = 0): Promise<MapContext> {
      await loadBasemap('world-countries')
      const contexts: MapContext[] = []
      registerMapLayer('test-height', ctx => contexts.push(ctx), 5, true)
      const rect = new DOMRect(0, 0, width, pageHeight)
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect)
      renderChart(container, astToDefinition(parse(`chart map { ${source} }`)))
      return contexts.at(-1)!
    }

    const svgHeight = () => Number(container.querySelector('svg.bc-map')!.getAttribute('height'))

    function landSize({ projection, basemap }: MapContext): [number, number] {
      const land: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: basemap!.features }
      const [[left, top], [right, bottom]] = d3.geoPath(projection).bounds(land)
      return [right - left, bottom - top]
    }

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('follows the shape of a world map on a narrow page', async () => {
      const ctx = await draw(MAP)
      const [landWidth, landHeight] = landSize(ctx)
      expect(landWidth).toBeGreaterThan(NARROW - 2)
      expect(ctx.height - landHeight).toBeLessThan(2)
      expect(svgHeight()).toBe(ctx.height)
    })

    it('follows the shape of the data with the space around it', async () => {
      const ctx = await draw(`crop = "data" ${MAP}`)
      const [left] = ctx.path.bounds(ctx.basemap!.features.find(({ properties }) => properties.id === 'BRA')!)
      expect(ctx.height).toBeLessThan(300)
      expect(left[0]).toBeCloseTo(NARROW * 0.05, 0)
    })

    it('stays the same when the map is drawn again', async () => {
      await draw(`interactive = true ${MAP}`)
      const height = svgHeight()
      setReaderView(container, { center: [2.35, 48.86], zoom: 5 })
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(svgHeight()).toBe(height)
    })

    it('brings Antarctica back once the reader moves the map, at the same height', async () => {
      await draw(`interactive = true ${MAP}`)
      const height = svgHeight()
      expect(region('ATA')).toBeNull()
      setReaderView(container, { center: [0, -70], zoom: 2 })
      await vi.waitFor(() => expect(region('ATA')).not.toBeNull())
      expect(svgHeight()).toBe(height)
    })

    it.each([240, NARROW])('has room for the buttons below a map %s px wide', async (width) => {
      const ctx = await draw(`interactive = true ${MAP}`, width)
      const [landWidth, landHeight] = landSize(ctx)
      const [, buttonsTop] = ctx.controlsRow!
      expect(buttonsTop).toBeGreaterThanOrEqual(ctx.height)
      expect(svgHeight()).toBeGreaterThan(buttonsTop)
      expect(landWidth).toBeGreaterThan(width - 2)
      expect(ctx.height - landHeight).toBeLessThan(2)
    })

    it('is never more than the default', async () => {
      await draw(MAP, 1400)
      expect(svgHeight()).toBe(400)
    })

    it.each([
      ['above', 240, 'top', 10],
      ['beside', WIDE, 'right', 12],
      ['over', WIDE, 'top-left', 12],
    ])('leaves room for a long legend %s the map', async (_, width, position, count) => {
      const countries = ['FRA', 'JPN', 'BRA', 'DEU', 'ITA', 'ESP', 'CHN', 'IND', 'CAN', 'USA', 'MEX', 'ARG']
      const ids = countries.slice(0, count)
      const rows = ids.map((id, index) => `"${id}" = 1,"Category number ${index}"`).join(' ')
      const colors = d3.schemePaired.join(',')
      await draw(`legendPosition = "${position}" colors = "${colors}" regions { value = "Kind" } data { series = "Rate","Kind" ${rows} }`, width)
      expect(container.querySelectorAll('.bc-map__legend__item').length).toBeGreaterThanOrEqual(count)
      expect(svgHeight()).toBeLessThan(400)
    })

    it.each([
      ['a fixed height', `heightMode = "fixed" fixedHeight = 320 ${MAP}`, 320],
      ['a page with a height', MAP, 500],
    ])('holds with %s', async (_, source, pageHeight) => {
      const { svg } = await draw(source, NARROW, pageHeight)
      const [, , , boxHeight] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number)
      expect(boxHeight ?? svgHeight()).toBe(pageHeight)
    })

    it('leaves a frame of a fixed height as it is, even before the page gives it room', async () => {
      const { svg } = await draw(`heightMode = "fixed" fixedHeight = 320 ${MAP}`)
      expect(svg.hasAttribute('height')).toBe(false)
    })

    it.each([
      ['a center and a zoom', `center = "2,48" zoom = 3 ${MAP}`],
      ['a tilt', `tilt = 40 ${MAP}`],
      ['background tiles', `tiles = "light" ${MAP}`],
      ['scenes', `${MAP} scene "One" { fit = "France" }`],
    ])('keeps the default with %s', async (_, source) => {
      await draw(source)
      expect(svgHeight()).toBe(400)
    })
  })

  describe('framing', () => {
    const FRANCE_AND_GERMANY: ChartData = { labels: ['FRA', 'DEU'], values: [1, 2] }

    async function draw(options: ChartOptions, data = NO_DATA): Promise<MapContext> {
      await loadBasemap('world-countries')
      const contexts: MapContext[] = []
      registerMapLayer('test-framing', ctx => contexts.push(ctx), 5, true)
      render(container, data, { ...WORLD, ...options })
      return contexts[0]
    }

    function expectFramed(ctx: MapContext, ids: string[], padding = 0): void {
      const regions = ctx.basemap!.features.filter(({ properties }) => ids.includes(properties.id))
      const features = regions.map(withoutDistantParts)
      const path = d3.geoPath(ctx.projection.clipExtent(null))
      const [[x0, y0], [x1, y1]] = path.bounds({ type: 'FeatureCollection', features })
      const insetX = ctx.width * padding
      const insetY = ctx.height * padding
      expect(x0).toBeGreaterThanOrEqual(insetX - 0.01)
      expect(y0).toBeGreaterThanOrEqual(insetY - 0.01)
      expect(x1).toBeLessThanOrEqual(ctx.width - insetX + 0.01)
      expect(y1).toBeLessThanOrEqual(ctx.height - insetY + 0.01)
      const widthRatio = (x1 - x0) / (ctx.width - 2 * insetX)
      const heightRatio = (y1 - y0) / (ctx.height - 2 * insetY)
      expect(Math.max(widthRatio, heightRatio)).toBeCloseTo(1, 3)
    }

    it('crop = data frames the matched regions without their distant parts, with 5% padding', async () => {
      const layers = [{ kind: 'regions', props: {} }]
      const ctx = await draw({ crop: 'data', layers }, FRANCE_AND_GERMANY)
      expectFramed(ctx, ['FRA', 'DEU'], 0.05)
      for (const id of ['AUS', 'CHN', 'ZAF']) {
        expect(region(id)!.getAttribute('d'), id).toBe('')
      }
    })

    describe('crop = data with a marker', () => {
      const CAYENNE: [number, number] = [-52.33, 4.92]

      function drawWithMarker(at: string, data: ChartData = FRANCE_AND_GERMANY): Promise<MapContext> {
        const layers = [{ kind: 'regions', props: {} }, { kind: 'marker', target: 'Place', props: { at } }]
        return draw({ crop: 'data', layers }, data)
      }

      it('keeps a marker on a distant part of the data in the frame', async () => {
        const ctx = await drawWithMarker('-52.33,4.92')
        const [x, y] = ctx.project(CAYENNE)!
        expect(x).toBeGreaterThan(0)
        expect(x).toBeLessThan(ctx.width)
        expect(y).toBeGreaterThan(0)
        expect(y).toBeLessThan(ctx.height)
      })

      it.each([
        ['on the main part of the data', '2.35,48.85', FRANCE_AND_GERMANY],
        ['on a region without data', '139.69,35.69', FRANCE_AND_GERMANY],
        ['on a distant part of a region without data', '-52.33,4.92', { labels: ['DEU'], values: [2] }],
      ])('frames the data alone when the marker is %s', async (_, at, data) => {
        const ctx = await drawWithMarker(at, data)
        expectFramed(ctx, data.labels, 0.05)
      })
    })

    it('crop = data matches the rows with the key of the regions layer', async () => {
      const layers = [{ kind: 'regions', props: { key: 'iso2' } }]
      const data = { labels: ['FRA', 'JP'], values: [1, 2] }
      const ctx = await draw({ crop: 'data', layers }, data)
      expectFramed(ctx, ['JPN'], 0.05)
    })

    it('crop = data shows the whole basemap when no row matches', async () => {
      const whole = await draw({})
      const ctx = await draw({ crop: 'data' })
      expect(ctx.projection.scale()).toBe(whole.projection.scale())
    })

    it('fit frames one region and wins over crop', async () => {
      const ctx = await draw({ fit: 'Japan', crop: 'data' }, FRANCE_AND_GERMANY)
      expectFramed(ctx, ['JPN'])
    })

    it('center + zoom wins over fit', async () => {
      const ctx = await draw({ projection: 'mercator', fit: 'JPN', center: '10,15', zoom: '4' })
      const [x, y] = ctx.project([10, 15])!
      expect(x).toBeCloseTo(ctx.width / 2)
      expect(y).toBeCloseTo(ctx.height / 2)
      expect(ctx.projection.scale()).toBeCloseTo(256 * 2 ** 4 / (2 * Math.PI))
    })

    it('clip alone frames the region', async () => {
      const ctx = await draw({ clip: 'JPN' })
      expect(plane().hasAttribute('clip-path')).toBe(true)
      expectFramed(ctx, ['JPN'])
    })

    it('orthographic rotates to the view center and clips the far side', async () => {
      const ctx = await draw({ projection: 'orthographic', center: '100,20' })
      expect(ctx.projection.rotate()).toEqual([-100, -20, 0])
      expect(region('BRA')!.getAttribute('d')).toBe('')
      expect(region('CHN')!.getAttribute('d')).not.toBe('')
      expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
    })

    it.each(['fit', 'clip'])('an unknown %s region shows a notice and falls back to the basemap', async (key) => {
      const whole = await draw({})
      const ctx = await draw({ [key]: 'Atlantis' })
      expect(notice()).toBe('Region "Atlantis" not found')
      expect(ctx.projection.scale()).toBe(whole.projection.scale())
    })

    it.each([
      ['a fit region', { fit: 'FRA' }, 'Region "FRA" is outside this view'],
      ['the data', { crop: 'data' }, 'The data is outside this view'],
      ['a region to fit and clip', { fit: 'FRA', clip: 'FRA' }, 'Region "FRA" is outside this view'],
    ])('albers-usa falls back to the basemap when it cannot draw %s', async (_, view, message) => {
      const whole = await draw({ projection: 'albers-usa' })
      const ctx = await draw({ projection: 'albers-usa', ...view }, FRANCE_AND_GERMANY)
      expect(notice()).toBe(message)
      expect(ctx.projection.scale()).toBe(whole.projection.scale())
      expect(region('USA')!.getAttribute('d')).not.toBe('')
    })

    it.each(['RUS', 'CAN', 'MEX', 'BHS'])('albers-usa does not frame a neighbour of the US (%s)', async (id) => {
      const whole = await draw({ projection: 'albers-usa' })
      for (const key of ['fit', 'clip']) {
        const ctx = await draw({ projection: 'albers-usa', [key]: id })
        expect(notice(), key).toBe(`Region "${id}" is outside this view`)
        expect(ctx.projection.scale(), key).toBe(whole.projection.scale())
        expect(container.querySelector('clipPath > path'), key).toBeNull()
      }
    })

    it('albers-usa falls back to the basemap when part of the data is outside the US', async () => {
      const whole = await draw({ projection: 'albers-usa' })
      const data = { labels: ['USA', 'FRA', 'DEU'], values: [1, 2, 3] }
      const ctx = await draw({ projection: 'albers-usa', crop: 'data' }, data)
      expect(notice()).toBe('The data is outside this view')
      expect(ctx.projection.scale()).toBe(whole.projection.scale())
    })

    it.each([{}, { fit: 'USA' }, { clip: 'USA' }, { crop: 'data' }])('albers-usa shows no notice for %o', async (view) => {
      await draw({ projection: 'albers-usa', ...view }, { labels: ['USA'], values: [1] })
      expect(notice()).toBe('')
    })

    it.each([{}, { fit: 'FR' }])('albers-usa gives way to the default projection on a basemap outside the US (%o)', async (view) => {
      await loadBasemap('nuts-0')
      const expected = await draw({ basemap: 'nuts-0', ...view })
      const outline = region('FR')!.getAttribute('d')
      const ctx = await draw({ basemap: 'nuts-0', projection: 'albers-usa', ...view })
      expect(notice()).toBe('The basemap is outside this view')
      expect(region('FR')!.getAttribute('d')).toBe(outline)
      expect(ctx.projection.scale()).toBe(expected.projection.scale())
    })

    describe('without a view', () => {
      const REGIONS = { kind: 'regions', props: {} }
      const FRANCE: ChartData = { labels: ['FRA'], values: [1] }
      const LONGYEARBYEN: [number, number] = [15.65, 78.22]
      const FUNCHAL: [number, number] = [-16.92, 32.65]
      const PONTA_DELGADA: [number, number] = [-25.67, 37.74]
      const markerAt = (at: string) => ({ kind: 'marker', target: 'Place', props: { at } })

      function isInPlot(ctx: MapContext, place: [number, number]): boolean {
        const [x, y] = ctx.projection(place)!
        return x >= 0 && x <= ctx.width && y >= 0 && y <= ctx.height
      }

      async function drawEurope(basemap: string, options: ChartOptions = {}, data = NO_DATA): Promise<MapContext> {
        await loadBasemap(basemap)
        return draw({ basemap, layers: [REGIONS], ...options }, data)
      }

      it.each([
        ['world-countries', 'ATA', 'FRA'],
        ['continents', 'antarctica', 'europe'],
      ])('leaves out Antarctica when it has no data (%s)', async (basemap, antarctica, other) => {
        await loadBasemap(basemap)
        await draw({ basemap, layers: [REGIONS] }, { labels: [other], values: [1] })
        expect(region(other)).not.toBeNull()
        expect(region(antarctica)).toBeNull()
      })

      it.each([
        ['its own row', {}, { labels: ['Antarctica'], values: [1] }],
        ['a marker', { layers: [markerAt('0,-85')] }, FRANCE],
        ['a highlight', { highlights: [{ target: 'Antarctica' }] }, FRANCE],
        ['a region to fit', { fit: 'ATA' }, FRANCE],
        ['a center', { center: '0,-80' }, FRANCE],
        ['a globe', { projection: 'orthographic' }, FRANCE],
      ] as [string, ChartOptions, ChartData][])('keeps Antarctica with %s', async (_, options, data) => {
        await draw({ layers: [REGIONS], ...options }, data)
        expect(region('ATA')).not.toBeNull()
        expect(notice()).toBe('')
      })

      it('makes room for Antarctica when it has data', async () => {
        const ctx = await draw({ layers: [REGIONS] }, { labels: ['Antarctica'], values: [1] })
        expect(isInPlot(ctx, [0, -80])).toBe(true)
      })

      it.each(['nuts-0', 'nuts-1', 'nuts-2'])('frames Europe without Svalbard and the Atlantic islands (%s)', async (basemap) => {
        const ctx = await drawEurope(basemap)
        const [, northCape] = ctx.projection([25.7, 71])!
        const [, crete] = ctx.projection([25, 35])!
        expect(crete - northCape).toBeGreaterThan(ctx.height * 0.85)
        expect(isInPlot(ctx, [-9.14, 38.72])).toBe(true)
        expect(isInPlot(ctx, LONGYEARBYEN)).toBe(false)
      })

      it.each(['nuts-0', 'nuts-1', 'nuts-2'])('leaves Madeira and the Azores out of a narrow frame (%s)', async (basemap) => {
        container.dataset.bcContentWidth = '300'
        const ctx = await drawEurope(basemap, { frame: null })
        expect(isInPlot(ctx, [-9.14, 38.72])).toBe(true)
        expect(isInPlot(ctx, FUNCHAL)).toBe(false)
        expect(isInPlot(ctx, PONTA_DELGADA)).toBe(false)
      })

      it.each([320, 1280])('keeps Europe whole around a center, %s px wide', async (width) => {
        container.dataset.bcContentWidth = String(width)
        const ctx = await drawEurope('nuts-0', { center: '24,55' })
        const reykjavik: [number, number] = [-21.9, 64.15]
        const nicosia: [number, number] = [33.36, 35.18]
        const easternTurkey: [number, number] = [44.5, 39.7]
        const canaryIslands: [number, number] = [-17.9, 28.6]
        const places = [reykjavik, nicosia, easternTurkey, canaryIslands]
        expect(places.filter(place => !isInPlot(ctx, place))).toEqual([])
      })

      it('leaves out the distant parts of a country with data', async () => {
        const ctx = await drawEurope('nuts-0', {}, { labels: ['NO', 'PT'], values: [1, 2] })
        expect(isInPlot(ctx, LONGYEARBYEN)).toBe(false)
      })

      it.each([
        ['its own row', {}, { labels: ['NO0B'], values: [1] }, LONGYEARBYEN],
        ['a marker', { layers: [markerAt('-16.92,32.65')] }, NO_DATA, FUNCHAL],
        ['an annotation', { annotations: [{ kind: 'point', target: 'PT30', text: 'Madeira' }] }, NO_DATA, FUNCHAL],
      ] as [string, ChartOptions, ChartData, [number, number]][])('keeps a distant place with %s in the frame', async (_, options, data, place) => {
        const ctx = await drawEurope('nuts-2', options, data)
        expect(isInPlot(ctx, place)).toBe(true)
      })

      it.each([
        ['pin on Svalbard', 'nuts-0', '15.6,78.2', 'pin', 6],
        ['dot on Svalbard', 'nuts-0', '15.6,78.2', 'dot', 6],
        ['large icon on Svalbard', 'nuts-0', '15.6,78.2', 'icon', 12],
        ['pin on the North Cape', 'nuts-0', '25.78,71.17', 'pin', 6],
        ['dot on Las Palmas', 'nuts-0', '-15.43,28.12', 'dot', 6],
        ['dot on Antarctica', 'world-countries', '106.8,-78.5', 'dot', 6],
      ])('draws a whole %s', async (_, basemap, at, style, size) => {
        await loadBasemap(basemap)
        const place = { kind: 'marker', target: 'Place', props: { at, style, size } }
        const ctx = await draw({ basemap, layers: [REGIONS, place] }, { labels: ['FR', 'NO', 'PT', 'ES'], values: [1, 2, 3, 4] })
        const [box] = markerBoxes(ctx)
        const outline = 0.74
        expect(box.x).toBeGreaterThanOrEqual(outline)
        expect(box.y).toBeGreaterThanOrEqual(outline)
        expect(box.x + box.width).toBeLessThanOrEqual(ctx.width - outline)
        expect(box.y + box.height).toBeLessThanOrEqual(ctx.height - outline)
      })
    })

    it('albers-usa only reports the clip region it does not know', async () => {
      await draw({ projection: 'albers-usa', clip: 'Atlantis' })
      expect(notice()).toBe('Region "Atlantis" not found')
    })

    describe.each(PROJECTIONS)('with the %s projection', (projection) => {
      it.each(['FJI', 'RUS', 'ATA', 'JPN', 'USA'])('never writes NaN into the DOM, however %s is framed', async (id) => {
        const views = [{ fit: id }, { clip: id }, { crop: 'data' }, { fit: id, center: '0,0' }, { fit: id, zoom: '3' }]
        for (const view of views) {
          await draw({ projection, ...view }, { labels: [id], values: [1] })
          const isBroken = /NaN|Infinity/.test(container.innerHTML)
          expect(isBroken, JSON.stringify(view)).toBe(false)
        }
      })
    })
  })

  describe('tilt', () => {
    type Point = [number, number]

    const ARGENTINA: ChartOptions = { ...WORLD, projection: 'mercator', fit: 'ARG' }
    const CORDOBA: Point = [-64.18, -31.42]
    const DATA: ChartData = {
      labels: ['Cordoba'],
      values: [CORDOBA[0]],
      series: [
        { name: 'Lon', values: [CORDOBA[0]] },
        { name: 'Lat', values: [CORDOBA[1]] },
        { name: 'Size', values: [4] },
      ],
    }

    async function draw(options: ChartOptions, data = NO_DATA): Promise<MapContext> {
      await loadBasemap('world-countries')
      const contexts: MapContext[] = []
      registerMapLayer('test-tilt', ctx => contexts.push(ctx), 5, true)
      render(container, data, options)
      return contexts[0]
    }

    /** Where something drawn in the plane shows up. */
    function throughPlane([x, y]: Point): Point {
      const [a, b, c, d, e, f] = plane().getAttribute('transform')!.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number)
      return [a * x + c * y + e, b * x + d * y + f]
    }

    it.each(PROJECTIONS)('the plane transform and ctx.project agree (%s)', async (projection) => {
      const ctx = await draw({ ...WORLD, projection, center: '-98,39', tilt: '45' })
      const place: Point = [-90, 42]
      const drawn = ctx.path.centroid({ type: 'Point', coordinates: place })
      const [planeX, planeY] = throughPlane(drawn)
      const [x, y] = ctx.project(place)!
      expect(Math.abs(x - planeX)).toBeLessThan(0.5)
      expect(Math.abs(y - planeY)).toBeLessThan(0.5)
      expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
    })

    it('leaves a flat map as it is', async () => {
      await draw(ARGENTINA)
      expect(plane().getAttribute('transform')).toBe('matrix(1,0,0,1,0,0)')
    })

    it('a fitted region still fills the plot', async () => {
      const ctx = await draw({ ...ARGENTINA, tilt: '60' })
      const argentina = ctx.basemap!.features.find(({ properties }) => properties.id === 'ARG')!
      const [topLeft, bottomRight] = ctx.path.bounds(argentina)
      expect(throughPlane(topLeft)[1]).toBeCloseTo(0)
      expect(throughPlane(bottomRight)[1]).toBeCloseTo(ctx.height)
    })

    it('shows the ground up to the edges of the plot, around the center', async () => {
      const ctx = await draw({ ...WORLD, projection: 'mercator', center: '10,48', zoom: '6', tilt: '60' })
      const [x, y] = ctx.project([10, 48])!
      expect(x).toBeCloseTo(ctx.width / 2)
      expect(y).toBeCloseTo(ctx.height / 2)
      const nearTop = ctx.projection.invert!([ctx.width / 2, -0.4 * ctx.height])!
      expect(ctx.project(nearTop)![1]).toBeCloseTo(0.05 * ctx.height)
    })

    it('markers and symbols stay upright and on their ground position when tilted', async () => {
      const marker = { kind: 'marker', target: 'Cordoba', props: { at: CORDOBA.join(',') } }
      const symbols = { kind: 'symbols', props: { at: 'lonlat', lon: 'Lon', lat: 'Lat', size: 'Size' } }
      const ctx = await draw({ ...ARGENTINA, tilt: '45', layers: [marker, symbols] }, DATA)
      const [groundX, groundY] = throughPlane(ctx.projection(CORDOBA)!)
      for (const name of ['marker', 'symbol']) {
        const transform = container.querySelector(`.bc-map__overlay g.bc-map__${name}`)!.getAttribute('transform')!
        const [x, y] = transform.match(/-?[\d.]+/g)!.map(Number)
        expect(transform, name).toMatch(/^translate\([^)]+\)$/)
        expect(x, name).toBeCloseTo(groundX)
        expect(y, name).toBeCloseTo(groundY)
      }
      expect(container.querySelector('.bc-map__overlay')!.hasAttribute('transform')).toBe(false)
    })

    it('tilt outside 0..60 is clamped', async () => {
      const { width, height } = await draw({ ...ARGENTINA, tilt: '85' })
      expect(plane().getAttribute('transform')).toBe(tiltMatrix(60, [width, height]))
      await draw({ ...ARGENTINA, tilt: '-20' })
      expect(plane().getAttribute('transform')).toBe(tiltMatrix(0, [width, height]))
    })

    it('is not cut short by the clip that keeps the ground off the legend', async () => {
      const layers = [{ kind: 'regions', props: {} }]
      const ctx = await draw({ ...ARGENTINA, tilt: '60', layers }, { labels: ['ARG', 'BRA'], values: [1, 2] })
      const clipId = plane().getAttribute('clip-path')!.slice('url(#'.length, -1)
      const rect = container.querySelector(`clipPath[id="${clipId}"] rect`)!
      const top = Number(rect.getAttribute('y'))
      const bottom = top + Number(rect.getAttribute('height'))
      expect(throughPlane([0, top])[1]).toBeCloseTo(0)
      expect(throughPlane([0, bottom])[1]).toBeCloseTo(ctx.height)
    })

    it('only names the regions still tall enough for their label', async () => {
      const layers = [{ kind: 'regions', props: { labels: 'name' } }]
      const europe = { ...WORLD, projection: 'mercator', center: '15,48', zoom: '4', layers }
      const { projection, basemap, width, height } = await draw({ ...europe, tilt: '60' }, { labels: ['FRA'], values: [1] })
      const labels = [...container.querySelectorAll('.bc-map__region-labels text')]
      const outside = labels.filter((label) => {
        const x = Number(label.getAttribute('x'))
        const y = Number(label.getAttribute('y'))
        const reach = labelSize(label.textContent!).height / 2
        const country = basemap!.features.find(({ properties }) => properties.name === label.textContent)!
        const edges = [y - reach, y + reach].map(edge => groundPoint([x, edge], 60, [width, height]))
        return !edges.every(edge => d3.geoContains(country, projection.invert!(edge)!))
      })
      expect(labels.length).toBeGreaterThan(5)
      expect(outside).toHaveLength(0)
    })

    it('makes room for the spikes', async () => {
      const spikes = { kind: 'symbols', props: { at: 'lonlat', lon: 'Lon', lat: 'Lat', size: 'Size', shape: 'spike', maxSize: 200 } }
      const north: ChartData = { ...DATA, series: [DATA.series![0], { name: 'Lat', values: [-23] }, DATA.series![2]] }
      const options = { ...ARGENTINA, tilt: '45', legend: false }
      const fitted = await draw(options, north)
      const shrunk = await draw({ ...options, layers: [spikes] }, north)
      const heightOf = ({ project, height }: MapContext) => height - project([-68, -50])![1]
      const ratio = shrunk.projection.scale() / fitted.projection.scale()
      expect(ratio).toBeLessThan(1)
      expect(heightOf(shrunk)).toBeCloseTo(heightOf(fitted) * ratio)
    })

    it('a scene can change the tilt', async () => {
      await loadBasemap('world-countries')
      const source = 'chart map { fit = "ARG" marker "A" { at = "-64,-31" } scene "Oblique" { tilt = 30 } }'
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      const flat = plane().getAttribute('transform')
      renderChart(container, definition, { sceneIndex: 0, transition: true })
      expect(flat).toBe('matrix(1,0,0,1,0,0)')
      await vi.waitFor(() => expect(plane().getAttribute('transform')).toMatch(/^matrix\(1,0,0,0\.866/))
    })
  })

  it('keeps the region elements across a transition', async () => {
    await loadBasemap('world-countries')
    render(container, NO_DATA, WORLD)
    const before = region('FRA')
    render(container, NO_DATA, { ...WORLD, zoom: '3' }, true)
    expect(region('FRA')).toBe(before)
    expect(container.querySelectorAll('.bc-frame')).toHaveLength(1)
  })

  it('moves to the view of a scene with the same region elements', async () => {
    await loadBasemap('world-countries')
    const source = 'chart map { marker "A" { at = "0,0" } scene "Sahel" { center = "10,15" zoom = 4 } }'
    const definition = astToDefinition(parse(source))
    renderChart(container, definition)
    const before = region('FRA')
    const drawView = vi.fn()
    registerMapLayer('test-scene', drawView, 5, true)
    renderChart(container, definition, { sceneIndex: 0, transition: true })
    expect(drawView.mock.calls[0][0].config.view).toMatchObject({ center: [10, 15], zoom: 4 })
    expect(region('FRA')).toBe(before)
    expect(regions().length).toBeGreaterThan(170)
  })

  it('has a renderer for every kind of layer but the geometry, which other layers draw', () => {
    const registered = orderedMapLayers().map(({ kind }) => kind)
    const missing = LAYER_KINDS.filter(kind => !registered.includes(kind))
    expect(missing).toEqual(['geometry'])
  })

  it('calls registered layer renderers in order', async () => {
    await loadBasemap('world-countries')
    const calls: string[] = []
    const drawA = vi.fn(() => calls.push('a'))
    const drawB = vi.fn(() => calls.push('b'))
    const drawHidden = vi.fn()
    registerMapLayer('test-a', drawA, 20)
    registerMapLayer('test-b', drawB, 10, true)
    registerMapLayer('test-hidden', drawHidden, 15)
    const shown = { kind: 'test-a', props: {} }
    const hidden = { kind: 'test-hidden', props: { visible: 'false' } }
    render(container, NO_DATA, { ...WORLD, layers: [shown, hidden] })
    expect(calls).toEqual(['b', 'a'])
    expect(drawA).toHaveBeenCalledWith(expect.anything(), [shown])
    expect(drawB).toHaveBeenCalledWith(expect.anything(), [])
    expect(drawHidden).not.toHaveBeenCalled()
  })

  it('draws again when a layer needed an asset', async () => {
    await loadBasemap('world-countries')
    let ready = false
    const load = async () => {
      await Promise.resolve()
      ready = true
    }
    const drawLate = vi.fn((ctx: MapContext) => {
      if (!ready) {
        needAsset(ctx.container, load())
        ctx.notice('Loading places…')
      }
    })
    registerMapLayer('test-late', drawLate, 30)
    render(container, NO_DATA, { ...WORLD, layers: [{ kind: 'test-late', props: {} }] })
    expect(notice()).toBe('Loading places…')
    const drawCount = drawLate.mock.calls.length
    await settle()
    expect(drawLate.mock.calls.length).toBeGreaterThan(drawCount)
    expect(notice()).toBe('')
  })

  describe('with an uploaded basemap', () => {
    const districts = ['North', 'South', 'East'].map((name, x) => {
      const coordinates = [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]]
      return { type: 'Feature', properties: { name }, geometry: { type: 'Polygon', coordinates } }
    })
    const collection = JSON.stringify({ type: 'FeatureCollection', features: districts })

    function mapSource(topojson: string): string {
      const geometry = `geometry "districts" { topojson = ${JSON.stringify(topojson)} }`
      const data = 'data {\n series = "Rate"\n "North" = 1\n "South" = 2\n "East" = 3\n }'
      return `chart map {\n basemap = "geometry:districts"\n ${geometry}\n regions { value = "Rate" }\n ${data}\n}`
    }

    it('renders synchronously, with no asset pending', async () => {
      const { topojson } = importGeometry(collection)
      const contexts: MapContext[] = []
      registerMapLayer('test-uploaded', ctx => contexts.push(ctx), 5, true)
      renderChart(container, astToDefinition(parse(mapSource(topojson))))
      expect(notice()).toBe('')
      expect(regions()).toHaveLength(3)
      expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
      expect(container.querySelectorAll('.bc-map__region--no-data')).toHaveLength(0)
      expect(contexts[0].config.projection).toBe('mercator')
      expect(await settleAssets(container)).toBe(false)
    })

    it('survives a round trip through the DSL', () => {
      const quotedName = collection.replace('North', String.raw`The \"North\"`)
      const { topojson } = importGeometry(quotedName)
      const ast = parse(mapSource(topojson))
      const again = parse(serialize(ast))
      expect(topojson).toContain(String.raw`The \"North\"`)
      expect(again.layers[0].properties[0].value).toBe(topojson)
    })

    it('shows a notice when the geometry is not defined', () => {
      render(container, NO_DATA, { basemap: 'geometry:districts' })
      expect(notice()).toBe('Geometry "districts" is not defined')
      expect(regions()).toHaveLength(0)
    })

    it('suggests the nearest geometry as a basemap', () => {
      const { topojson } = importGeometry(collection)
      const layers = [{ kind: 'geometry', target: 'districts', props: { topojson } }]
      render(container, NO_DATA, { basemap: 'geometry:district', layers })
      expect(notice()).toBe('Geometry "district" is not defined. Did you mean "geometry:districts"?')
    })

    it('shows a notice when neither the basemap nor the geometry has a name', () => {
      const { topojson } = importGeometry(collection)
      render(container, NO_DATA, { basemap: 'geometry:', layers: [{ kind: 'geometry', props: { topojson } }] })
      expect(notice()).toBe('Geometry "" is not defined')
      expect(regions()).toHaveLength(0)
    })

    it.each(['{oops', '{"a":1}', ''])('shows a notice when the geometry is corrupt: %s', (corrupt) => {
      renderChart(container, astToDefinition(parse(mapSource(corrupt))))
      expect(notice()).toBe('Geometry "districts" could not be read')
      expect(regions()).toHaveLength(0)
    })
  })

  it('opens a hosted country in an equal-area projection', async () => {
    const provinces = [['Ontario', 45], ['Nunavut', 70]].map(([shapeName, south]) => {
      const north = Number(south) + 5
      const ring = [[-110, south], [-110, north], [-90, north], [-90, south], [-110, south]]
      const geometry = { type: 'Polygon', coordinates: [ring] }
      return { type: 'Feature', properties: { shapeName, shapeID: shapeName, shapeISO: '' }, geometry }
    })
    const collection = { type: 'FeatureCollection', features: provinces } as GeoJSON.FeatureCollection
    setAssetLoader(async () => topology({ CANADM1: collection }))
    const contexts: MapContext[] = []
    registerMapLayer('test-hosted', ctx => contexts.push(ctx), 5, true)
    const options: ChartOptions = { basemap: 'gb:CAN-ADM1', layers: [{ kind: 'regions', props: {} }] }
    render(container, { labels: ['Ontario', 'Nunavut'], values: [1, 2] }, options)
    await settle()
    const { path, basemap } = contexts.at(-1)!
    const [ontario, nunavut] = basemap.features.map(feature => path.area(feature) / d3.geoArea(feature))
    expect(nunavut / ontario).toBeCloseTo(1, 1)
  })

  describe('on a planar basemap', () => {
    const HEX: ChartOptions = { basemap: 'us-states-hex' }
    const STATES: ChartData = { labels: ['CA', 'TX'], values: [1, 100] }
    const MARKER = { kind: 'marker', target: 'Paris', props: { at: '2.35,48.85' } }

    const tileLabels = () => [...container.querySelectorAll('text.bc-map__tile-label')]
    const tileLabel = (code: string) => tileLabels().find(label => label.textContent === code)!

    beforeEach(async () => {
      await loadBasemap('us-states-hex')
    })

    it('ignores the projection option', () => {
      render(container, NO_DATA, HEX)
      const outline = region('06')!.getAttribute('d')
      render(container, NO_DATA, { ...HEX, projection: 'mercator' })
      expect(region('06')!.getAttribute('d')).toBe(outline)
      expect(notice()).toBe('')
    })

    it.each(['us-states-hex', 'eu-countries-tiles', 'world-countries-tiles'])('labels each tile with its code (%s)', async (basemap) => {
      const { features } = await loadBasemap(basemap)
      render(container, NO_DATA, { basemap })
      const codes = tileLabels().map(label => label.textContent)
      expect(codes).toEqual(features.map(({ properties }) => properties.iso2 ?? properties.id))
      expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
    })

    it('does not label a geographic basemap', async () => {
      await loadBasemap('us-states')
      render(container, NO_DATA, { basemap: 'us-states' })
      expect(regions()).toHaveLength(51)
      expect(tileLabels()).toHaveLength(0)
    })

    it('contrasts the label with the tile and lets the pointer through', () => {
      const layers = [{ kind: 'regions', props: {} }]
      render(container, STATES, { ...HEX, layers })
      for (const [code, id] of [['CA', '06'], ['TX', '48']]) {
        const fill = region(id)!.getAttribute('fill')!
        expect(tileLabel(code).getAttribute('fill'), code).toBe(contrastTextColor(fill))
      }
      expect(tileLabel('CA').getAttribute('fill')).not.toBe(tileLabel('TX').getAttribute('fill'))
      expect(tileLabel('NY').getAttribute('fill')).toContain('--bc-map-tile-label')
      expect(tileLabel('CA').getAttribute('pointer-events')).toBe('none')
    })

    it('contrasts the label with a custom no-data color', () => {
      const layers = [{ kind: 'regions', props: { noDataColor: '#000000' } }]
      render(container, STATES, { ...HEX, layers })
      expect(tileLabel('NY').getAttribute('fill')).toBe('#fff')
    })

    it('clips the labels with the tiles', () => {
      render(container, NO_DATA, { ...HEX, clip: 'California' })
      const labels = container.querySelector('.bc-map__tile-labels')!
      expect(labels.getAttribute('clip-path')).toMatch(/^url/)
      expect(labels.getAttribute('clip-path')).toBe(plane().getAttribute('clip-path'))
    })

    it('shows one notice instead of markers in the wrong place', async () => {
      const drawMarkers = vi.fn()
      registerMapLayer('marker', drawMarkers, 60)
      render(container, NO_DATA, { ...HEX, layers: [MARKER, MARKER] })
      expect(notice()).toBe('Markers need a geographic basemap')
      expect(drawMarkers).not.toHaveBeenCalled()
      await loadBasemap('world-countries')
      render(container, NO_DATA, { ...WORLD, layers: [MARKER] })
      expect(drawMarkers).toHaveBeenCalled()
      expect(notice()).toBe('')
    })

    it.each<[string, ChartOptions]>([
      ['Insets need a geographic basemap', { layers: [{ kind: 'inset', props: {} }] }],
      ['Symbols placed by coordinates need a geographic basemap', { layers: [{ kind: 'symbols', props: { at: 'lonlat' } }] }],
      ['Symbols placed by coordinates need a geographic basemap', { layers: [{ kind: 'symbols', props: { at: 'place' } }] }],
      ['', { tiles: 'light' }],
      ['Relief needs a geographic basemap', { relief: true }],
      ['Buildings need a geographic basemap', { buildings: true }],
      ['Tilt needs a geographic basemap', { tilt: '45' }],
      ['', { layers: [{ kind: 'symbols', props: {} }] }],
      ['', { layers: [{ ...MARKER, props: { visible: 'false' } }] }],
    ])('says "%s" for %o', (message, options) => {
      render(container, NO_DATA, { ...HEX, ...options })
      expect(notice()).toBe(message)
    })

    it('names everything it leaves out in one sentence, and stays visible', async () => {
      await loadBasemap('world-countries-tiles')
      container.dataset.bcContentWidth = '266'
      container.dataset.bcContentHeight = '380'
      const layers = [
        { kind: 'area', props: { geometry: 'flood-zone' } },
        MARKER,
        { kind: 'inset', props: {} },
        { kind: 'symbols', props: { at: 'place' } },
        { kind: 'regions', props: {} },
      ]
      const data = { labels: ['France', 'Portland, Oregon'], values: [5, 1] }
      const options = { basemap: 'world-countries-tiles', relief: true, buildings: true, tilt: '30', layers, frame: null }
      render(container, data, options)
      const lines = [...container.querySelectorAll('.bc-map__notice tspan')].map(line => line.textContent)
      const need = 'Areas with a geometry, markers, insets, symbols placed by coordinates, relief, buildings and tilt need a geographic basemap'
      expect(lines.join(' ')).toBe(`${need} 1 row not matched: "Portland, Oregon"`)
      expect(lines.length).toBeLessThanOrEqual(6)
    })

    it('only hands over what it can place', () => {
      const contexts: MapContext[] = []
      registerMapLayer('test-planar', ctx => contexts.push(ctx), 5, true)
      const onRegions = { kind: 'symbols', props: { at: 'region' } }
      const onCoordinates = { kind: 'symbols', props: { at: 'lonlat' } }
      render(container, NO_DATA, { ...HEX, tiles: 'light', relief: true, layers: [onRegions, onCoordinates, MARKER] })
      expect(contexts[0].config).toMatchObject({ tiles: 'none', relief: false, layers: [onRegions] })
    })
  })
})
