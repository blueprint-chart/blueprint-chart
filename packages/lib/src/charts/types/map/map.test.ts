import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { serialize } from '../../../dsl/serializer'
import { needAsset, settleAssets } from '../../../render/assets'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { contrastTextColor } from '../../contrast'
import type { ChartData, ChartOptions } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { render } from './map'
import { importGeometry } from './upload'

const NO_DATA: ChartData = { labels: [], values: [] }
const WORLD: ChartOptions = { basemap: 'world-countries' }
const PROJECTIONS = ['equal-earth', 'natural-earth', 'mercator', 'albers-usa', 'conic-conformal', 'orthographic']
const PLOT_GROUPS = ['g.bc-map__plane', 'g.bc-map__overlay', 'g.bc-map__legend', 'text.bc-map__notice']

describe('map chart', () => {
  let container: HTMLElement

  const regions = () => container.querySelectorAll('path.bc-map__region')
  const region = (id: string) => container.querySelector(`path.bc-map__region[data-region-id="${id}"]`)
  const notice = () => container.querySelector('.bc-map__notice')!.textContent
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
    { zoom: '22' },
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
    expect(notice()).toBe('Could not load world-countries.json: not a basemap')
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
    ['a failed download', () => Promise.reject(new Error('503')), 'Could not load gb:FRA-ADM1: 503'],
    ['an HTML error page', async () => '<html>', 'Could not load gb:FRA-ADM1: not a basemap'],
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
    expect(plane().hasAttribute('clip-path')).toBe(false)
  })

  it.each([
    ['the projection cannot draw it', { projection: 'albers-usa' }],
    ['it is off-screen', { projection: 'mercator', center: '139.7,35.7', zoom: '6' }],
  ])('does not clip to a region when %s', async (_, view) => {
    await loadBasemap('world-countries')
    render(container, NO_DATA, { ...WORLD, ...view, clip: 'FRA' })
    expect(notice()).toBe('Region "FRA" is outside this view')
    expect(plane().hasAttribute('clip-path')).toBe(false)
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
    await settle()
    expect(drawLate).toHaveBeenCalledTimes(2)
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

    it.each(['{oops', '{"a":1}', ''])('shows a notice when the geometry is corrupt: %s', (corrupt) => {
      renderChart(container, astToDefinition(parse(mapSource(corrupt))))
      expect(notice()).toBe('Geometry "districts" could not be read')
      expect(regions()).toHaveLength(0)
    })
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
      ['Background tiles need a geographic basemap', { tiles: 'light' }],
      ['Relief needs a geographic basemap', { relief: true }],
      ['', { layers: [{ kind: 'symbols', props: {} }] }],
      ['', { layers: [{ ...MARKER, props: { visible: 'false' } }] }],
    ])('says "%s" for %o', (message, options) => {
      render(container, NO_DATA, { ...HEX, ...options })
      expect(notice()).toBe(message)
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
