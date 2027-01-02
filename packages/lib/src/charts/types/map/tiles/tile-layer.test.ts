import * as d3 from 'd3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../../dsl/parser'
import { settleAssets } from '../../../../render/assets'
import { astToDefinition } from '../../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../../render/backends/geo-loader'
import { themeColor } from '../../../../render/frame-svg'
import { render as renderSource } from '../../../../render/public-render'
import { renderChart } from '../../../../render/render-chart'
import { getSceneTransition } from '../../../../transitions'
import { contrastTextColor } from '../../../contrast'
import { measureTextWidth } from '../../../text-measure'
import type { ChartData, ChartOptions, LayerConfig } from '../../../types'
import { clearAssets, configureMapSources, mapSources, setAssetLoader } from '../asset-store'
import { registerMapLayer, type MapContext } from '../context'
import { getReaderView, setReaderView } from '../interaction'
import { render } from '../map'
import { zoomOf } from '../projection'
import { BORDER_STROKE, LAND_FILL } from '../regions'
import { answerTileFixture, controlClock, sceneChangeMs, TILE_FIXTURE } from '../test-helpers'
import { coveringTiles } from './tile-math'
import { TILE_STYLES } from './tile-style'

/** Added to those of the fixture, which only holds the suburbs of Paris. */
const { addedPlaces, addedLines } = vi.hoisted(() => ({
  addedPlaces: [] as GeoJSON.Feature[],
  addedLines: [] as GeoJSON.Feature[],
}))

vi.mock('./tile-source', async (importOriginal) => {
  const original = await importOriginal<typeof import('./tile-source')>()
  const decodeTile: typeof original.decodeTile = (buffer, tile) => {
    const features = original.decodeTile(buffer, tile)
    const place = [...features.place ?? [], ...addedPlaces]
    const transportation = [...features.transportation ?? [], ...addedLines]
    const boundary = [...features.boundary ?? [], ...addedLines]
    return { ...features, place, transportation, boundary }
  }
  return { ...original, decodeTile }
})

const NO_DATA: ChartData = { labels: [], values: [] }
/** The middle of the tile of the fixture. */
const MIDDLE: [number, number] = [2.362, 48.883]
const CENTER = MIDDLE.join(',')
const PARIS: ChartOptions = { basemap: 'none', tiles: 'light', center: CENTER, zoom: '15' }
const PARIS_ON_WORLD: ChartOptions = { ...PARIS, basemap: 'world-countries' }
const TILE_JSON_URL = 'https://tiles.openfreemap.org/planet'
const TILE_JSON = { tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] }
const PROJECTIONS = ['equal-earth', 'natural-earth', 'mercator', 'albers-usa', 'conic-conformal', 'orthographic']
const VIEWS: ChartOptions[] = [{}, { zoom: '4' }, { center: '178,-17', zoom: '6' }, { center: '0,85', zoom: '4' }, { crop: 'data' }]
const CREDIT = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap'
const FAILURE_NOTICE = 'Some map tiles could not be loaded'
const COMPOSITE_NOTICE = 'Background tiles cannot be drawn with the albers-usa projection'
const FAR_NOTICE = 'Background tiles need a zoom of 3 or more'
const AUTOMATIC_FAR_NOTICE = `${FAR_NOTICE}. Without a set zoom, it depends on the width of the map`

let lastContext: MapContext

describe('tiles layer', () => {
  let container: HTMLElement
  let requested: string[]

  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const plane = () => container.querySelector('.bc-map__plane')!
  const tiles = () => container.querySelector('g.bc-map__tiles')
  const paths = () => all('g.bc-map__tiles path')
  const places = () => all('g.bc-map__place text')
  const region = (id: string) => container.querySelector(`path[data-region-id="${id}"]`)!
  const notice = () => all('.bc-map__notice tspan').map(line => line.textContent).join(' ')
  const source = () => container.querySelector('.bc-frame-source')?.textContent ?? ''

  const answerFixture = () => answerTileFixture(requested.at(-1)!)
  const answerNothing = () => new Response('')

  /** Answers the TileJSON, then each tile. */
  function stubServer(answerTile: (index: number) => Response, tileJson: object = TILE_JSON): void {
    requested = []
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === TILE_JSON_URL) {
        return Response.json(tileJson)
      }
      requested.push(url)
      return answerTile(requested.length - 1)
    })
  }

  async function settle(): Promise<void> {
    let wasPending = true
    while (wasPending) {
      wasPending = await settleAssets(container)
      await Promise.resolve()
    }
  }

  async function draw(options: ChartOptions, layers: LayerConfig[] = []): Promise<void> {
    render(container, NO_DATA, { ...options, layers })
    await settle()
  }

  function countOutlines(): number {
    const outlines = paths().map(path => path.getAttribute('d')!)
    return outlines.join('').split('M').length - 1
  }

  /** How many shapes are drawn when only some tiles load. */
  async function countOutlinesOf(isLoaded: (index: number) => boolean): Promise<number> {
    clearAssets()
    stubServer(index => isLoaded(index) ? answerFixture() : new Response('', { status: 500 }))
    await draw(PARIS)
    return countOutlines()
  }

  beforeEach(() => {
    addedPlaces.length = 0
    addedLines.length = 0
    clearAssets()
    setAssetLoader(loadGeoAsset)
    stubServer(answerFixture)
    registerMapLayer('test-context', (ctx) => {
      lastContext = ctx
    }, 90, true)
    container = document.createElement('div')
    container.dataset.bcContentWidth = '640'
    container.dataset.bcContentHeight = '400'
    document.body.replaceChildren(container)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('draws tiles under the regions and credits the sources', async () => {
    await draw(PARIS_ON_WORLD)
    expect(tiles()).not.toBeNull()
    expect(plane().firstElementChild).toBe(tiles())
    expect(region('FRA')).not.toBeNull()
    expect(source()).toBe(`Map: Natural Earth, ${CREDIT}`)
  })

  it('basemap = "none" with tiles renders a tiles-only map centred on center/zoom', async () => {
    await draw(PARIS)
    expect(paths().length).toBeGreaterThan(5)
    expect(all('.bc-map__region')).toHaveLength(0)
    expect(notice()).toBe('')
    expect(requested).toContain('https://tiles.test/14/8299/5634.pbf')
    const [x, y] = lastContext.project(MIDDLE)!
    expect(x).toBeCloseTo(lastContext.width / 2)
    expect(y).toBeCloseTo(lastContext.height / 2)
    expect(source()).toBe(`Map: ${CREDIT}`)
  })

  it('draws one path per style rule, not one per feature', async () => {
    await draw(PARIS)
    expect(paths().length).toBeGreaterThan(5)
    expect(paths().length).toBeLessThanOrEqual(TILE_STYLES.light.rules.length)
    expect(all('g.bc-map__tiles')).toHaveLength(1)
  })

  it('draws motorways thinner and paler over a country than over a city', async () => {
    const [lon, lat] = MIDDLE
    const coordinates = [[lon - 0.1, lat - 0.1], MIDDLE, [lon + 0.1, lat + 0.1]]
    const geometry: GeoJSON.LineString = { type: 'LineString', coordinates }
    addedLines.push({ type: 'Feature', properties: { class: 'motorway' }, geometry })
    // The fixture shares its decoded tiles between tests, without this road.
    stubServer(() => new Response(TILE_FIXTURE))
    const motorway = () => all('g.bc-map__tiles path[stroke*="road-major"]').at(-1)!
    const lookOf = (path: Element) => ['stroke-width', 'stroke-opacity'].map(name => path.getAttribute(name))
    await draw({ ...PARIS, zoom: '5.6' })
    expect(lookOf(motorway())).toEqual(['0.5', '0.5'])
    await draw(PARIS)
    expect(lookOf(motorway())).toEqual(['2.5', '1'])
  })

  it('does not draw the points that name an area, such as a park', async () => {
    const pointRule = { layer: 'poi', fill: '#ff0000' }
    TILE_STYLES.light.rules.push(pointRule)
    await draw(PARIS)
    TILE_STYLES.light.rules.pop()
    expect(all('g.bc-map__tiles path[fill="#ff0000"]')).toHaveLength(0)
  })

  it('a tile that fails to load leaves a hole and a notice, the others render', async () => {
    const whole = await countOutlinesOf(() => true)
    const first = await countOutlinesOf(index => index === 0)
    const others = await countOutlinesOf(index => index > 0)
    expect(requested.length).toBeGreaterThan(1)
    expect(first).toBeGreaterThan(0)
    expect(others).toBe(whole - first)
    expect(notice()).toBe(FAILURE_NOTICE)
  })

  it.each(['light', 'dark'] as const)('writes the notice in the ink of the %s tiles', async (style) => {
    await draw({ ...PARIS, tiles: style }, [{ kind: 'marker', target: 'Stray', props: { at: 'nowhere' } }])
    const text = container.querySelector('.bc-map__notice')!
    expect(text.getAttribute('fill')).toBe(TILE_STYLES[style].labelColor)
    expect(text.getAttribute('stroke')).toBe(TILE_STYLES[style].background)
  })

  it('a tile that cannot be read counts as one that failed to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const corrupt = () => new Response(TILE_FIXTURE.slice(0, 5000))
    stubServer(index => index === 0 ? corrupt() : answerFixture())
    await draw(PARIS)
    await draw(PARIS)
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('[blueprint-chart]'), expect.any(Error))
    warn.mockRestore()
    expect(paths().length).toBeGreaterThan(5)
    expect(notice()).toBe(FAILURE_NOTICE)
  })

  it('an unreachable tile server leaves the data layers intact', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    const marker = { kind: 'marker', target: 'Paris', props: { at: CENTER } }
    await draw(PARIS_ON_WORLD, [marker])
    expect(notice()).toBe('Detailed basemap unavailable Reload the page to try again')
    expect(container.querySelector('.bc-map__notice')!.getAttribute('stroke')).toContain('--bc-map-halo')
    expect(tiles()).toBeNull()
    expect(all('.bc-map__marker')).toHaveLength(1)
    expect(region('FRA').getAttribute('fill')).toContain('--bc-map-land')
  })

  it('a server without a tile URL is unavailable too', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}'))
    await draw(PARIS)
    expect(notice()).toBe('Detailed basemap unavailable Reload the page to try again')
    expect(tiles()).toBeNull()
  })

  it('shows the tiles through the land, not through colored regions', async () => {
    await draw(PARIS_ON_WORLD)
    expect(region('FRA').getAttribute('fill')).toBe('none')
    // The tiles have the same borders, in more detail.
    expect(region('FRA').getAttribute('stroke')).toBe('none')
    const layers = [{ kind: 'regions', props: {} }]
    render(container, { labels: ['FRA'], values: [1] }, { ...PARIS_ON_WORLD, layers })
    expect(tiles()).not.toBeNull()
    expect(region('FRA').getAttribute('fill')).not.toBe('none')
  })

  it('tiles are skipped on planar basemaps without a notice', async () => {
    await draw({ basemap: 'us-states-hex', tiles: 'light' })
    expect(tiles()).toBeNull()
    expect(requested).toEqual([])
    expect(notice()).toBe('')
    expect(source()).toBe('Map: Blueprint Chart')
  })

  it.each(['none', 'world-countries'])('says which zoom the tiles need when the one set is too low (%s)', async (basemap) => {
    await draw({ ...PARIS, basemap, zoom: '2.9' })
    expect(tiles()).toBeNull()
    expect(requested).toEqual([])
    expect(notice()).toBe(FAR_NOTICE)
  })

  it.each(['none', 'world-countries'])('says that an automatic zoom too low for the tiles depends on the width (%s)', async (basemap) => {
    await draw({ basemap, tiles: 'light' })
    expect(tiles()).toBeNull()
    expect(requested).toEqual([])
    expect(notice()).toBe(AUTOMATIC_FAR_NOTICE)
  })

  it('explains why a narrow map has no tiles when a wide one has them', async () => {
    const conic: ChartOptions = { basemap: 'nuts-0', projection: 'conic-conformal', tiles: 'light', frame: null }
    await draw(conic)
    expect(tiles() === null).toBe(false)
    expect(notice()).toBe('')
    container.dataset.bcContentWidth = '200'
    await draw(conic)
    expect(tiles() === null).toBe(true)
    expect(notice()).toBe(AUTOMATIC_FAR_NOTICE)
  })

  it('does not blame the width once the reader has zoomed out', async () => {
    await draw({ basemap: 'nuts-0', tiles: 'light', interactive: true })
    expect(notice()).toBe('')
    setReaderView(container, { center: MIDDLE, zoom: 2 })
    await new Promise(resolve => requestAnimationFrame(resolve))
    await settle()
    expect(notice()).toBe(FAR_NOTICE)
  })

  it('still blames the width once the reader has moved a map too narrow for the tiles', async () => {
    container.dataset.bcContentWidth = '200'
    await draw({ basemap: 'nuts-0', projection: 'conic-conformal', tiles: 'light', interactive: true, frame: null })
    expect(notice()).toBe(AUTOMATIC_FAR_NOTICE)
    const zoom = zoomOf(lastContext.projection)
    setReaderView(container, { center: MIDDLE, zoom })
    await new Promise(resolve => requestAnimationFrame(resolve))
    await settle()
    expect(getReaderView(container)?.center).toEqual(MIDDLE)
    expect(notice()).toBe(AUTOMATIC_FAR_NOTICE)
  })

  it.each(['none', 'world-countries'])('names a tile style that does not exist (%s)', async (basemap) => {
    const source = `chart map { basemap = "${basemap}" tiles = "satellite" center = "2.35,48.85" zoom = 12 }`
    renderChart(container, astToDefinition(parse(source)))
    await settle()
    expect(tiles()).toBeNull()
    expect(requested).toEqual([])
    expect(notice()).toBe('Background tiles "satellite" not found')
  })

  it('leaves the tiles out of the composite US projection, which moves Alaska and Hawaii over Mexico', async () => {
    await draw({ basemap: 'us-states', tiles: 'light' })
    expect(tiles()).toBeNull()
    expect(places()).toHaveLength(0)
    expect(requested).toEqual([])
    expect(notice()).toBe(COMPOSITE_NOTICE)
    expect(source()).not.toContain(CREDIT)
    expect(region('06').getAttribute('fill')).toContain('--bc-map-land')
  })

  it('draws the tiles under the US states in another projection', async () => {
    await draw({ basemap: 'us-states', tiles: 'light', projection: 'mercator', center: '-98,39', zoom: '4' })
    expect(tiles()).not.toBeNull()
    expect(notice()).toBe('')
  })

  it('never asks for more detail than the server has', async () => {
    stubServer(answerNothing, { ...TILE_JSON, maxzoom: 10 })
    await draw(PARIS)
    const zooms = new Set(requested.map(url => url.split('/').at(-3)))
    expect([...zooms]).toEqual(['10'])
  })

  it('credits the configured server', async () => {
    const defaults = mapSources()
    configureMapSources({ tileAttribution: 'City of Paris' })
    await draw(PARIS)
    configureMapSources(defaults)
    expect(source()).toBe('Map: City of Paris')
  })

  it.each([
    ['world-countries', 'Map: Natural Earth', `Map: Natural Earth, ${CREDIT}`],
    ['none', '', `Map: ${CREDIT}`],
  ])('credits the tiles only while the zoom of the reader shows them (%s)', async (basemap, farCredit, closeCredit) => {
    const zoomTo = async (zoom: number) => {
      setReaderView(container, { center: MIDDLE, zoom })
      await new Promise(resolve => requestAnimationFrame(resolve))
      await settle()
    }
    await draw({ basemap, tiles: 'light', interactive: true })
    expect(notice()).toBe(AUTOMATIC_FAR_NOTICE)
    expect(source()).toBe(farCredit)
    await zoomTo(5)
    expect(tiles()).not.toBeNull()
    expect(source()).toBe(closeCredit)
    await zoomTo(2)
    expect(tiles()).toBeNull()
    expect(source()).toBe(farCredit)
  })

  it('draws an inset over the tiles and credits both', async () => {
    await draw(PARIS, [{ kind: 'inset', props: {} }])
    expect(tiles()).not.toBeNull()
    expect(all('.bc-map__inset__land')).toHaveLength(1)
    expect(source()).toBe(`Map: Natural Earth, ${CREDIT}`)
  })

  it('draws the tiles at zoom 3 exactly', async () => {
    await draw({ ...PARIS, zoom: '3' })
    expect(tiles()).not.toBeNull()
  })

  it('covers the plot, and what a drag brings into view, when the ground is tilted', async () => {
    await draw({ ...PARIS, zoom: '16', tilt: '60' })
    const background = tiles()!.querySelector('rect')!
    const { height } = lastContext
    const pad = 50
    expect(Number(background.getAttribute('y'))).toBeCloseTo(-height / 2 - pad)
    expect(Number(background.getAttribute('height'))).toBeCloseTo(2 * height + 2 * pad)
    const corner = lastContext.projection.invert!([1, 1 - height / 2])!
    const [{ z, x, y }] = coveringTiles([corner, corner], 14)
    expect(requested).toContain(`https://tiles.test/${z}/${x}/${y}.pbf`)
  })

  it('asks for nothing without the option', async () => {
    await draw({ ...PARIS, tiles: 'none' })
    expect(tiles()).toBeNull()
    expect(requested).toEqual([])
    expect(source()).toBe('')
  })

  it.each(PROJECTIONS)('never writes NaN into the DOM without a basemap (%s)', async (projection) => {
    for (const view of VIEWS) {
      const label = JSON.stringify(view)
      stubServer(answerNothing)
      await draw({ basemap: 'none', tiles: 'light', projection, ...view })
      expect(container.innerHTML, label).not.toMatch(/NaN|Infinity/)
      expect(requested.length, label).toBeLessThanOrEqual(24)
      const farNotice = view.zoom ? '' : AUTOMATIC_FAR_NOTICE
      expect(notice(), label).toBe(projection === 'albers-usa' ? COMPOSITE_NOTICE : farNotice)
    }
  })

  it('asks for the tiles on both sides of the antimeridian', async () => {
    stubServer(answerNothing)
    await draw({ ...PARIS, center: '180,0', zoom: '6' })
    const columns = new Set(requested.map(url => Number(url.split('/').at(-2))))
    expect(columns).toContain(0)
    expect(columns).toContain(31)
    expect(columns.size).toBeLessThan(6)
  })

  it('keeps the tiles under the regions when a scene moves the view', async () => {
    await draw(PARIS_ON_WORLD)
    render(container, NO_DATA, { ...PARIS_ON_WORLD, zoom: '15.2' }, true)
    await settle()
    expect(all('g.bc-map__tiles')).toHaveLength(1)
    expect(plane().firstElementChild).toBe(tiles())
  })

  it('holds the old tiles, scaled, while the camera moves, then swaps them', async () => {
    const source = `chart map { basemap = "none" tiles = "light" center = "${CENTER}" zoom = 14
      scene "Closer" { zoom = 16 } scene "Wider" { zoom = 13 } }`
    const definition = astToDefinition(parse(source))
    const goToScene = (sceneIndex: number) => renderChart(container, definition, { sceneIndex, transition: true })
    const scale = () => Number(tiles()!.getAttribute('transform')!.match(/scale\((.+)\)/)![1])
    renderChart(container, definition)
    await settle()
    const held = tiles()
    const advance = controlClock()
    goToScene(0)
    const requestCount = requested.length
    await advance(sceneChangeMs(container) / 2)
    expect(tiles()).toBe(held)
    expect(scale()).toBeGreaterThan(1)
    expect(scale()).toBeLessThan(4)
    expect(places()).toHaveLength(0)
    expect(requested).toHaveLength(requestCount)
    const interruptedScale = scale()
    goToScene(1)
    expect(tiles()).toBe(held)
    expect(scale()).toBeCloseTo(interruptedScale)
    await advance(sceneChangeMs(container) * 2)
    await settle()
    expect(all('g.bc-map__tiles')).toHaveLength(1)
    expect(tiles()).not.toBe(held)
    expect(tiles()!.hasAttribute('transform')).toBe(false)
    vi.restoreAllMocks()
  })

  it('shows the countries around the old tiles while the camera moves', async () => {
    const chart = `chart map { tiles = "light" center = "${CENTER}" zoom = 5 scene "Wider" { zoom = 4 } scene "Far" { zoom = 2 } }`
    const definition = astToDefinition(parse(chart))
    renderChart(container, definition)
    await settle()
    expect(region('FRA').getAttribute('fill')).toBe('none')
    const advance = controlClock()
    const landed = ['none', LAND_FILL]
    for (const [sceneIndex, fill] of landed.entries()) {
      renderChart(container, definition, { sceneIndex, transition: true })
      const duration = sceneChangeMs(container)
      await advance(duration / 2)
      expect(region('FRA').getAttribute('fill')).toBe(LAND_FILL)
      expect(region('FRA').getAttribute('stroke')).toBe(BORDER_STROKE)
      expect(all('.bc-map__region ~ .bc-map__tiles')).toHaveLength(1)
      expect(all('.bc-map__tiles ~ .bc-map__region')).toHaveLength(0)
      await advance(duration)
      await settle()
      expect(region('FRA').getAttribute('fill')).toBe(fill)
    }
    vi.restoreAllMocks()
  })

  describe('between two scenes with tiles', () => {
    /** The shift and the scale of the held tiles. */
    function heldMove(): number[] {
      const transform = tiles()!.getAttribute('transform')!
      return transform.match(/-?[\d.]+(e-?\d+)?/g)!.map(Number)
    }

    /** Opens a map, then goes to its scenes on the clock of the test. */
    async function open(body: string) {
      const source = `chart map { tiles = "light" center = "${CENTER}" ${body} }`
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      await settle()
      const advance = controlClock()
      const goToScene = (sceneIndex: number) => renderChart(container, definition, { sceneIndex, transition: true })
      return { goToScene, advance }
    }

    /** The widths and dashes of the lines, as they are on the screen. */
    function drawnLines(scale: number): number[][] {
      return all('g.bc-map__tiles path[stroke]').map((line) => {
        const dash = line.getAttribute('stroke-dasharray')?.split(',') ?? []
        const lengths = [line.getAttribute('stroke-width'), ...dash]
        return lengths.map(length => Number((Number(length) * scale).toFixed(6)))
      })
    }

    const backdrops = () => all('.bc-map__plane > rect.bc-map__backdrop')

    function expectWholeBackground(groundTop = 0): void {
      expect(backdrops()).toHaveLength(1)
      const [backdrop] = backdrops()
      const { width, height } = lastContext
      const [y, drawnWidth, drawnHeight] = ['y', 'width', 'height'].map(name => Number(backdrop.getAttribute(name)))
      expect(plane().firstElementChild).toBe(backdrop)
      expect(backdrop.getAttribute('fill')).toBe(TILE_STYLES.light.background)
      expect(drawnWidth).toBeCloseTo(width)
      expect(y).toBeCloseTo(groundTop)
      expect(drawnHeight).toBeCloseTo(height - 2 * groundTop)
    }

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('keeps the width of the roads while the camera moves', async () => {
      const geometry: GeoJSON.LineString = { type: 'LineString', coordinates: [[2, 48], [3, 49]] }
      addedLines.push({ type: 'Feature', geometry, properties: { class: 'motorway', admin_level: 4 } })
      const { goToScene, advance } = await open('basemap = "none" zoom = 6 scene "Closer" { zoom = 9 } scene "Closest" { zoom = 10 }')
      const lines = drawnLines(1)
      expect(lines).toEqual([[0.5], [0.5, 3, 2]])
      for (const sceneIndex of [0, 1]) {
        goToScene(sceneIndex)
        await advance(sceneChangeMs(container) / 2)
        const [, , scale] = heldMove()
        expect(scale).toBeGreaterThan(1.5)
        expect(drawnLines(scale)).toEqual(lines)
      }
    })

    it('keeps the background of the tiles over the whole map while the camera moves', async () => {
      const { goToScene, advance } = await open('basemap = "none" zoom = 9 scene "Wider" { zoom = 7 } scene "Aside" { center = "4,47" zoom = 8 }')
      for (const sceneIndex of [0, 1]) {
        goToScene(sceneIndex)
        await advance(sceneChangeMs(container) / 2)
        expectWholeBackground()
      }
      await advance(sceneChangeMs(container) * 2)
      await settle()
      expect(backdrops()).toHaveLength(0)
    })

    it('keeps the background of the previous scene when the style changes', async () => {
      const { goToScene, advance } = await open('basemap = "none" zoom = 9 scene "Dark" { zoom = 7 tiles = "dark" }')
      goToScene(0)
      await advance(sceneChangeMs(container) / 2)
      expectWholeBackground()
    })

    it('keeps the countries between the background and the old tiles', async () => {
      const { goToScene, advance } = await open('zoom = 5 scene "Wider" { zoom = 4 }')
      goToScene(0)
      await advance(sceneChangeMs(container) / 2)
      expectWholeBackground()
      expect(all('.bc-map__backdrop ~ .bc-map__region ~ .bc-map__tiles')).toHaveLength(1)
    })

    it('keeps the background over the whole map while it tilts', async () => {
      const { goToScene, advance } = await open('basemap = "none" zoom = 9 scene "Oblique" { zoom = 7 tilt = 60 }')
      goToScene(0)
      await advance(sceneChangeMs(container) / 2)
      const { height } = lastContext
      const ratio = Number(plane().getAttribute('transform')!.split(',')[3])
      expect(ratio).toBeLessThan(0.95)
      const middle = height / 2
      expectWholeBackground(middle - middle / ratio)
    })

    it('adds no background on the way to a scene too far for tiles', async () => {
      const { goToScene, advance } = await open('zoom = 5 scene "Far" { zoom = 2 }')
      goToScene(0)
      await advance(sceneChangeMs(container) / 2)
      expect(tiles()).not.toBeNull()
      expect(backdrops()).toHaveLength(0)
    })
  })

  it('credits the tiles until they leave with the camera', async () => {
    const chart = `chart map { basemap = "none" tiles = "light" center = "${CENTER}" zoom = 14 scene "Far" { zoom = 2 } }`
    const definition = astToDefinition(parse(chart))
    renderChart(container, definition)
    await settle()
    const advance = controlClock()
    renderChart(container, definition, { sceneIndex: 0, transition: true })
    const duration = sceneChangeMs(container)
    await advance(duration / 2)
    expect(tiles()).not.toBeNull()
    expect(source()).toContain(CREDIT)
    await advance(duration)
    await settle()
    expect(tiles()).toBeNull()
    expect(source()).toBe('')
    vi.restoreAllMocks()
  })

  it('renders headlessly through render().toSvg()', async () => {
    const chart = `chart map { basemap = "none" tiles = "dark" center = "${CENTER}" zoom = 15 }`
    const handle = await renderSource(chart)
    const svg = await handle.toSvg()
    expect(svg).toContain('bc-map__tiles')
    expect(svg).toContain(TILE_STYLES.dark.background)
    expect(svg).toContain(CREDIT)
  })

  describe('tone', () => {
    const PIN: LayerConfig = { kind: 'marker', target: 'Station', props: { at: CENTER, style: 'pin' } }
    const DOT: LayerConfig = { kind: 'marker', target: 'Stop', props: { at: '2.365,48.884', style: 'dot' } }
    const LAYERS: LayerConfig[] = [{ kind: 'inset', props: {} }, PIN, DOT]
    const STYLES = ['light', 'dark', 'minimal', 'terrain'] as const
    const PAGES = ['light', 'dark'] as const
    const CASES = d3.cross(STYLES, PAGES)
    const PARTS: [string, string][] = [
      ['.bc-map__inset__frame', 'fill'],
      ['.bc-map__inset__land', 'fill'],
      ['.bc-map__inset__land', 'stroke'],
      ['.bc-map__marker path', 'stroke'],
      ['.bc-map__marker path + circle', 'fill'],
      ['.bc-map__marker circle:only-child', 'stroke'],
    ]

    /** What a page of a theme paints: jsdom does not resolve variables. */
    function paint(color: string, theme: string): string {
      const [, variable, fallback] = color.match(/^var\((--[\w-]+), (.+)\)$/) ?? []
      return variable ? themeColor(variable, theme) ?? fallback : color
    }

    function toneOf(root: ParentNode, selector: string, attribute: string, theme: string): string {
      const color = root.querySelector(selector)!.getAttribute(attribute)!
      const painted = paint(color, theme)
      return d3.lab(painted).l < 50 ? 'dark' : 'light'
    }

    function tonesOf(root: ParentNode, theme: string): string[] {
      return PARTS.map(([selector, attribute]) => toneOf(root, selector, attribute, theme))
    }

    it.each(CASES)('draws the inset and the markers in the tone of %s tiles on a %s page', async (style, page) => {
      await draw({ ...PARIS, tiles: style }, LAYERS)
      const tone = toneOf(container, '.bc-map__tiles rect', 'fill', page)
      expect(tone).toBe(style === 'dark' ? 'dark' : 'light')
      expect(tonesOf(container, page)).toEqual(PARTS.map(() => tone))
    })

    it.each(CASES)('exports %s tiles in one tone from a %s page', async (style, page) => {
      const layers = `inset {} marker "Station" { at = "${CENTER}" style = "pin" } marker "Stop" { at = "2.365,48.884" style = "dot" }`
      const chart = `chart map { basemap = "none" tiles = "${style}" center = "${CENTER}" zoom = 15 ${layers} }`
      const handle = await renderSource(chart, { theme: page })
      const picture = document.createElement('div')
      picture.innerHTML = await handle.toSvg()
      const tone = toneOf(picture, '.bc-map__tiles rect', 'fill', page)
      expect(tonesOf(picture, page)).toEqual(PARTS.map(() => tone))
    })

    it('keeps dark tiles in one tone when the chart does not allow dark mode', async () => {
      await draw({ ...PARIS, tiles: 'dark', allowDarkMode: false }, LAYERS)
      expect(tonesOf(container, 'light')).toEqual(PARTS.map(() => 'dark'))
    })

    it.each(PAGES)('follows a %s page when the tiles cannot be drawn', async (page) => {
      vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
      await draw(PARIS, LAYERS)
      expect(tiles()).toBeNull()
      expect(tonesOf(container, page)).toEqual(PARTS.map(() => page))
    })
  })

  describe('places', () => {
    /** Farther away, so that more places are in view. */
    const AROUND_PARIS = { ...PARIS, zoom: '12.6' }

    function boxOf(text: Element, weight: number | string = 'normal') {
      const fontSize = parseFloat(text.getAttribute('font-size')!)
      const width = measureTextWidth(text.textContent!, fontSize, weight)
      const x = Number(text.getAttribute('x'))
      const y = Number(text.getAttribute('y'))
      const shift = { start: 0, middle: width / 2, end: width }[text.getAttribute('text-anchor')!]!
      const reach = fontSize * 0.6
      return { left: x - shift, right: x - shift + width, top: y - reach, bottom: y + reach }
    }

    function intersect(a: ReturnType<typeof boxOf>, b: ReturnType<typeof boxOf>): boolean {
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    }

    it('writes the places in the colors of the style, out of reach of highlights', async () => {
      await draw({ ...AROUND_PARIS, tiles: 'dark' })
      expect(places().length).toBeGreaterThan(2)
      expect(places()[0].getAttribute('stroke')).toBe(TILE_STYLES.dark.background)
      expect(all('g.bc-map__place [data-emphasis-id]')).toHaveLength(0)
    })

    it('writes the places over colored regions in the ink of each region, and the others in the colors of the style', async () => {
      stubServer(answerNothing)
      const cities: Record<string, [number, number]> = { Agadez: [7.99, 16.97], Abeche: [20.8, 13.8], Tamanrasset: [5.5, 22.8], Buoy: [2, 3] }
      for (const [name, coordinates] of Object.entries(cities)) {
        addedPlaces.push({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties: { class: 'city', name } })
      }
      const data = { labels: ['NER', 'TCD'], values: [1, 9] }
      const layers = [{ kind: 'regions', props: {} }]
      render(container, data, { basemap: 'world-countries', tiles: 'light', center: '9,14', zoom: '4', layers })
      await settle()
      const colorsOf = (name: string) => {
        const place = places().find(({ textContent }) => textContent === name)!
        return ['fill', 'stroke'].map(attribute => place.getAttribute(attribute))
      }
      const [niger, chad, algeria] = ['NER', 'TCD', 'DZA'].map(id => region(id).getAttribute('fill')!)
      expect(colorsOf('Agadez')).toEqual([contrastTextColor(niger), niger])
      expect(colorsOf('Abeche')).toEqual([contrastTextColor(chad), chad])
      expect(colorsOf('Tamanrasset')).toEqual(['var(--bc-map-tile-label, #333)', algeria])
      expect(colorsOf('Buoy')).toEqual([TILE_STYLES.light.labelColor, TILE_STYLES.light.background])
    })

    it('place labels never overlap marker labels', async () => {
      await draw(AROUND_PARIS)
      const [first] = places()
      const count = places().length
      const x = Number(first.getAttribute('x'))
      const y = Number(first.getAttribute('y'))
      const at = lastContext.projection.invert!([x, y])!.join(',')
      await draw(AROUND_PARIS, [{ kind: 'marker', target: 'A marker with a long label', props: { at } }])
      const [markerLabel] = all('.bc-map__marker-labels text')
      const markerBox = boxOf(markerLabel, 600)
      expect(places().length).toBeGreaterThan(0)
      expect(places().length).toBeLessThan(count)
      const overlapping = places().filter(place => intersect(boxOf(place), markerBox))
      expect(overlapping).toHaveLength(0)
    })

    describe('around a notice', () => {
      const STRAY_MARKER: LayerConfig = { kind: 'marker', target: 'Stray', props: { at: 'nowhere' } }
      const NEAR_MARKER: LayerConfig = { kind: 'marker', target: 'Near', props: { at: CENTER, style: 'dot' } }

      function noticeBox() {
        const text = container.querySelector('.bc-map__notice')!
        const lines = [...text.querySelectorAll('tspan')]
        const widths = lines.map(line => measureTextWidth(line.textContent!, 11))
        const top = Number(text.getAttribute('y')) - 11
        return { left: 6, right: 6 + Math.max(...widths), top, bottom: lastContext.height }
      }

      function barBox() {
        const bar = container.querySelector('.bc-map__scale-bar')!
        const [left, top] = bar.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
        const width = measureTextWidth(bar.querySelector('text')!.textContent!, 11)
        return { left, right: left + width, top, bottom: top + 11 }
      }

      const placesOver = (box: ReturnType<typeof boxOf>) => places().filter(place => intersect(boxOf(place), box))

      /** A view with a place name around a point near the bottom left corner. */
      async function viewWithNameAt(options: ChartOptions, left: number, fromBottom: number): Promise<ChartOptions> {
        await draw(options)
        const [place] = places()
        const { width, height, projection } = lastContext
        const x = Number(place.getAttribute('x')) - left + width / 2
        const y = Number(place.getAttribute('y')) - (height - fromBottom) + height / 2
        const view = { ...options, center: projection.invert!([x, y])!.join(',') }
        await draw(view)
        const point = { left, right: left + 1, top: height - fromBottom, bottom: height - fromBottom + 1 }
        expect(placesOver(point)).toHaveLength(1)
        return view
      }

      it('a failed tile leaves no name under its notice', async () => {
        const view = await viewWithNameAt(AROUND_PARIS, 80, 14)
        clearAssets()
        stubServer(index => index === 0 ? new Response('', { status: 500 }) : answerFixture())
        await draw(view)
        expect(notice()).toBe(FAILURE_NOTICE)
        expect(places().length).toBeGreaterThan(0)
        expect(placesOver(noticeBox())).toHaveLength(0)
      })

      it('a message that comes after the names makes them leave too', async () => {
        const view = await viewWithNameAt(AROUND_PARIS, 80, 14)
        await draw(view, [STRAY_MARKER])
        expect(notice()).toBe('Marker "Stray" has no valid position')
        expect(places().length).toBeGreaterThan(0)
        expect(placesOver(noticeBox())).toHaveLength(0)
      })

      it('gives the names their room back once the message is gone', async () => {
        const view = await viewWithNameAt(AROUND_PARIS, 80, 14)
        const count = places().length
        await draw(view, [STRAY_MARKER])
        await draw(view)
        expect(places()).toHaveLength(count)
      })

      it('the scale bar the notice moves up stands on no name', async () => {
        const options = { ...AROUND_PARIS, scaleBar: true }
        const view = await viewWithNameAt(options, 40, 45)
        await draw(view, [STRAY_MARKER])
        expect(barBox().bottom).toBeLessThan(noticeBox().top)
        expect(placesOver(barBox())).toHaveLength(0)
      })

      it('makes room at the end of a scene change that brings a message', async () => {
        const view = await viewWithNameAt(AROUND_PARIS, 80, 14)
        const scene = getSceneTransition(container)
        const advance = controlClock()
        scene.run(() => render(container, NO_DATA, { ...view, layers: [NEAR_MARKER] }, true))
        await advance(1000)
        const marker = container.querySelector('.bc-map__marker')
        expect(notice()).toBe('')
        scene.run(() => render(container, NO_DATA, { ...view, layers: [NEAR_MARKER, STRAY_MARKER] }, true))
        await advance(1000)
        await settle()
        vi.restoreAllMocks()
        expect(notice()).toBe('Marker "Stray" has no valid position')
        expect(container.querySelector('.bc-map__marker')).toBe(marker)
        expect(placesOver(noticeBox())).toHaveLength(0)
      })
    })

    it.each([
      ['alone', []],
      ['above a notice', [{ kind: 'marker', target: 'Stray', props: { at: 'nowhere' } }]],
    ])('stay out of the box of a corner legend %s', async (_, strays: LayerConfig[]) => {
      const values = { labels: ['FRA', 'DEU', 'ESP'], values: [1, 2, 3] }
      const layers = [{ kind: 'regions', props: {} }, ...strays]
      const legendPosition = 'bottom-left' as ChartOptions['legendPosition']
      const drawLegend = async (view: ChartOptions) => {
        render(container, values, { ...view, legendPosition, layers })
        await settle()
        const background = container.querySelector('.bc-map__legend__background')!
        const [left, top, width, height] = ['x', 'y', 'width', 'height'].map(name => Number(background.getAttribute(name)))
        const shift = container.querySelector('.bc-map__legend')!.getAttribute('transform')?.match(/-?[\d.]+/g) ?? [0, 0]
        const shiftedTop = top + Number(shift[1])
        return { left, right: left + width, top: shiftedTop, bottom: shiftedTop + height }
      }
      const around: ChartOptions = { ...AROUND_PARIS, basemap: 'world-countries' }
      const legend = await drawLegend(around)
      await draw(around)
      const [place] = places()
      const { width, height, projection } = lastContext
      const x = Number(place.getAttribute('x')) + width / 2 - (legend.left + legend.right) / 2
      const y = Number(place.getAttribute('y')) + height / 2 - legend.top
      const view = { ...around, center: projection.invert!([x, y])!.join(',') }
      await draw(view)
      const isUnderLegend = (name: Element) => intersect(boxOf(name), legend)
      expect(places().some(isUnderLegend)).toBe(true)
      await drawLegend(view)
      expect(places().length).toBeGreaterThan(0)
      expect(places().filter(isUnderLegend)).toHaveLength(0)
    })

    it('stands under the markers', async () => {
      await draw(PARIS, [{ kind: 'marker', target: 'A', props: { at: CENTER } }])
      const [lowest] = all('.bc-map__overlay > g')
      expect(lowest.getAttribute('class')).toBe('bc-map__place')
    })

    it('leaves out the places outside the clip region', async () => {
      const onTheRhine = { ...PARIS_ON_WORLD, zoom: '12.6', center: '7.58,48.1' }
      await draw(onTheRhine)
      const count = places().length
      await draw({ ...onTheRhine, clip: 'FRA' })
      const shown = places().map(place => [Number(place.getAttribute('x')), Number(place.getAttribute('y'))])
      const france = lastContext.basemap!.features.find(({ properties }) => properties.id === 'FRA')!
      const outside = shown.filter(point => !d3.geoContains(france, lastContext.projection.invert!(point as [number, number])!))
      expect(shown.length).toBeGreaterThan(0)
      expect(shown.length).toBeLessThan(count)
      expect(outside).toHaveLength(0)
    })

    describe('named once', () => {
      const EUROPE: ChartOptions = { basemap: 'world-countries', tiles: 'light', center: '5,48', zoom: '5' }
      const ITALY: ChartOptions = { ...EUROPE, center: '12,43', zoom: '6' }
      const CLOSE_TO_PARIS: ChartOptions = { ...PARIS, center: '2.35,48.85', zoom: '12' }

      const names = () => places().map(place => place.getAttribute('data-label-id'))
      const placeNamed = (name: string) => places().find(place => place.getAttribute('data-label-id') === name)!
      const regionNames = () => all('.bc-map__region-labels text').map(label => label.textContent)

      function addPlace(coordinates: [number, number], properties: Record<string, string>): void {
        addedPlaces.push({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties })
      }

      async function drawRegions(labels: string, options = EUROPE): Promise<void> {
        const layers = [{ kind: 'regions', props: { labels } }]
        render(container, { labels: ['ITA'], values: [83] }, { ...options, layers })
        await settle()
      }

      beforeEach(() => {
        stubServer(answerNothing)
        addPlace([2.351, 48.854], { 'class': 'city', 'name': 'Paris', 'name:latin': 'Paris', 'name:it': 'Parigi' })
        addPlace([13.398, 52.516], { 'class': 'city', 'name': 'Berlin', 'name:latin': 'Berlin' })
        addPlace([12.673, 42.638], { 'class': 'country', 'iso_a2': 'IT', 'name': 'Italia', 'name:latin': 'Italia' })
        addPlace([10.333, 55.671], { 'class': 'country', 'iso_a2': 'DK', 'name': 'Danmark', 'name:latin': 'Danmark' })
      })

      describe('with a hierarchy', () => {
        beforeEach(() => {
          addPlace([12.5, 41.9], { class: 'city', name: 'Roma' })
          addPlace([12.4, 43.3], { class: 'state', name: 'Umbria' })
        })

        it('writes countries in spaced capitals, cities in bold and regions in a lighter tone', async () => {
          await draw(ITALY)
          const [country, city, region] = ['Italia', 'Roma', 'Umbria'].map(placeNamed)
          expect([country, city, region].map(({ textContent }) => textContent)).toEqual(['ITALIA', 'Roma', 'Umbria'])
          expect(parseFloat(country.getAttribute('letter-spacing')!)).toBeGreaterThan(0)
          expect(city.getAttribute('letter-spacing')).toBeNull()
          expect([country, city, region].map(place => place.getAttribute('font-weight'))).toEqual([null, '600', null])
          expect(city.getAttribute('fill')).toBe(TILE_STYLES.light.labelColor)
          expect(region.getAttribute('fill')).toContain('--bc-map-tiles-label-muted')
        })

        it('writes a region over a colored country in the ink of that country', async () => {
          addPlace([8, 45], { class: 'state', name: 'Piemonte' })
          await drawRegions('value', ITALY)
          const fill = region('ITA').getAttribute('fill')!
          expect(placeNamed('Piemonte').getAttribute('fill')).toBe(contrastTextColor(fill))
        })
      })

      describe('beside each other', () => {
        const PIEDMONT: ChartOptions = { ...EUROPE, center: '7.68,45.07', zoom: '8' }
        const MARSEILLE: ChartOptions = { ...EUROPE, center: '5.37,43.296', zoom: '10' }

        const count = (name: string) => names().filter(other => other === name).length
        const at = (x: number, y: number) => lastContext.projection.invert!([x, y])!

        it.each([1, 5])('keeps a gap between the names of a city and of its region, %s px apart', async (distance) => {
          await draw(PIEDMONT)
          const [x, y] = lastContext.project([7.68, 45.07])!
          const widths = measureTextWidth('Torino', 12, 600) + measureTextWidth('Piemonte', 11)
          addPlace([7.68, 45.07], { class: 'city', name: 'Torino' })
          addPlace(at(x + widths / 2 + distance, y), { class: 'state', name: 'Piemonte' })
          clearAssets()
          await draw(PIEDMONT)
          const [city, state] = [boxOf(placeNamed('Torino'), 600), boxOf(placeNamed('Piemonte'))]
          expect(intersect({ ...city, right: city.right + 6 }, state)).toBe(false)
        })

        it.each([
          ['dot', '5.37,43.296'],
          ['dot', '5.374,43.295'],
          ['pin', '5.37,43.296'],
          ['icon', '5.37,43.296'],
        ])('moves the name of a city off a marker near its center (%s at %s)', async (style, position) => {
          addPlace([5.37, 43.296], { class: 'city', name: 'Marseille' })
          await draw(MARSEILLE, [{ kind: 'marker', target: 'Old Port', props: { at: position, style } }])
          const marker = boxOf(container.querySelector('.bc-map__marker-label text')!, 600)
          expect(count('Marseille')).toBe(1)
          const city = placeNamed('Marseille')
          const [x, y] = lastContext.project([5.37, 43.296])!
          expect(Number(city.getAttribute('x'))).toBeCloseTo(x)
          expect(Math.abs(Number(city.getAttribute('y')) - y)).toBeLessThan(24)
          expect(intersect(boxOf(city, 600), marker)).toBe(false)
        })

        it.each([
          ['dot', '24'],
          ['pin', '12'],
          ['icon', '12'],
        ])('moves the name of a city off a marker larger than usual (%s of size %s)', async (style, size) => {
          addPlace([5.37, 43.296], { class: 'city', name: 'Marseille' })
          await draw(MARSEILLE, [{ kind: 'marker', target: 'Old Port', props: { at: '5.37,43.296', style, size } }])
          expect(count('Marseille')).toBe(1)
          const city = boxOf(placeNamed('Marseille'), 600)
          const [x, y] = lastContext.project([5.37, 43.296])!
          const radius = style === 'dot' ? 24 : 16
          const marker = { left: x - radius, right: x + radius, top: y - radius, bottom: y + (style === 'pin' ? 0 : radius) }
          expect(intersect(city, marker)).toBe(false)
        })

        it('moves the name of a city beside a column of markers', async () => {
          addPlace([5.37, 43.296], { class: 'city', name: 'Marseille' })
          const positions = ['5.37,43.296', '5.37,43.312', '5.37,43.28']
          const markers = positions.map((position, index) => ({ kind: 'marker', target: `Stop ${index}`, props: { at: position } }))
          await draw({ ...MARSEILLE, zoom: '11' }, markers)
          expect(count('Marseille')).toBe(1)
          const [x, y] = lastContext.project([5.37, 43.296])!
          const city = placeNamed('Marseille')
          const distance = Math.hypot(Number(city.getAttribute('x')) - x, Number(city.getAttribute('y')) - y)
          expect(distance).toBeLessThan(24)
        })

        it('moves the name of a city off the label of a marker', async () => {
          addPlace([5.37, 43.296], { class: 'city', name: 'Marseille' })
          const props = { at: '5.33,43.296', labelPosition: 'E' }
          await draw(MARSEILLE, [{ kind: 'marker', target: 'The Old Port of the city', props }])
          const label = boxOf(container.querySelector('.bc-map__marker-label text')!, 600)
          expect(count('Marseille')).toBe(1)
          expect(intersect(boxOf(placeNamed('Marseille'), 600), label)).toBe(false)
        })

        it('leaves out the name of a city rather than move it off the name of another', async () => {
          await draw(MARSEILLE)
          addPlace(at(300, 100), { class: 'city', name: 'Ankara' })
          addPlace(at(310, 94), { class: 'city', name: 'Istanbul' })
          clearAssets()
          await draw(MARSEILLE)
          const shown = ['Ankara', 'Istanbul'].filter(name => names().includes(name))
          expect(shown).toHaveLength(1)
          const expected = { Ankara: 100, Istanbul: 94 }[shown[0]]!
          expect(Number(placeNamed(shown[0]).getAttribute('y'))).toBeCloseTo(expected)
        })

        it('does not name a city outside the map', async () => {
          await draw(MARSEILLE)
          addPlace(at(300, -5), { class: 'city', name: 'Aix' })
          addPlace(at(300, 100), { class: 'city', name: 'Gardanne' })
          clearAssets()
          await draw(MARSEILLE)
          expect(names()).toContain('Gardanne')
          expect(names()).not.toContain('Aix')
        })

        it('names a city once when its region has the same name', async () => {
          addPlace([13.42, 52.5], { class: 'state', name: 'Berlin' })
          await draw({ ...EUROPE, center: '13.4,52.5', zoom: '7' })
          expect(count('Berlin')).toBe(1)
        })
      })

      it('leaves out the name of a place under a symbol', async () => {
        await draw(EUROPE)
        expect(names()).toEqual(expect.arrayContaining(['Paris', 'Berlin']))
        const layers = [{ kind: 'symbols', props: { at: 'place' } }]
        render(container, { labels: ['Paris'], values: [11] }, { ...EUROPE, layers })
        await settle()
        expect(all('.bc-map__symbol')).toHaveLength(1)
        expect(names()).toContain('Berlin')
        expect(names()).not.toContain('Paris')
      })

      describe('beside a symbol', () => {
        type Row = [label: string, lon: number, lat: number]

        const symbolNames = () => all('.bc-map__symbol-labels text').map(label => label.textContent)

        async function drawSymbols(rows: Row[], props: LayerConfig['props'], options = CLOSE_TO_PARIS): Promise<void> {
          const data: ChartData = {
            labels: rows.map(([label]) => label),
            values: rows.map(() => 1),
            series: [
              { name: 'Size', values: rows.map(() => 1) },
              { name: 'Lon', values: rows.map(([, lon]) => lon) },
              { name: 'Lat', values: rows.map(([, , lat]) => lat) },
            ],
          }
          const placed = { at: 'lonlat', lon: 'Lon', lat: 'Lat', size: 'Size', maxSize: 6, ...props }
          render(container, data, { ...options, layers: [{ kind: 'symbols', props: placed }] })
          await settle()
        }

        it.each<[string, Row]>([
          ['at the center of the city', ['Paris', 2.351, 48.854]],
          ['a little away from it', ['Paris', 2.33, 48.84]],
        ])('leaves out the name of a place that a symbol %s shows', async (_, row) => {
          await drawSymbols([row], { labels: 'name' })
          expect(symbolNames()).toEqual(['Paris'])
          expect(names()).not.toContain('Paris')
        })

        it('keeps the name of a place when the symbol beside it has none', async () => {
          await drawSymbols([['Paris', 2.33, 48.84]], {})
          expect(names()).toContain('Paris')
        })

        it('keeps the name of another place with the same name', async () => {
          await drawSymbols([['Paris', 0, 45]], { labels: 'name' }, EUROPE)
          expect(symbolNames()).toEqual(['Paris'])
          expect(names()).toContain('Paris')
        })

        it('keeps the name of a place beside the count of a cluster', async () => {
          await drawSymbols([['Paris', 2.33, 48.84], ['Montrouge', 2.33, 48.84]], { labels: 'name', cluster: 20 })
          expect(all('.bc-map__cluster-labels text')).toHaveLength(1)
          expect(names()).toContain('Paris')
        })

        it('leaves out the name of a country that the symbol of its region has in another language', async () => {
          const layers = [{ kind: 'symbols', props: { labels: 'name', maxSize: 6 } }]
          await draw(ITALY)
          expect(names()).toContain('Italia')
          render(container, { labels: ['ITA'], values: [83] }, { ...ITALY, layers })
          await settle()
          expect(symbolNames()).toEqual(['Italy'])
          expect(names()).not.toContain('Italia')
        })
      })

      it.each(['Paris', 'Parigi'])('leaves out the name of a place that a marker names "%s"', async (target) => {
        await draw(CLOSE_TO_PARIS)
        expect(names()).toContain('Paris')
        await draw(CLOSE_TO_PARIS, [{ kind: 'marker', target, props: { at: '2.35,48.85' } }])
        expect(names()).not.toContain('Paris')
      })

      it('keeps the name of a place far from a marker with the same name', async () => {
        await draw(EUROPE, [{ kind: 'marker', target: 'Paris', props: { at: '0,45' } }])
        expect(names()).toContain('Paris')
      })

      it('keeps the name of a place beside a marker with another name', async () => {
        await draw(CLOSE_TO_PARIS, [{ kind: 'marker', target: 'Office', props: { at: '2.35,48.85' } }])
        expect(names()).toContain('Paris')
      })

      it.each(['name', 'both'])('leaves out the name of a country that its region has in another language (labels = "%s")', async (labels) => {
        await draw(ITALY)
        expect(names()).toContain('Italia')
        await drawRegions(labels, ITALY)
        expect(regionNames().join()).toContain('Italy')
        expect(names()).not.toContain('Italia')
      })

      it('keeps the name of a country whose region has no room for its own', async () => {
        await drawRegions('name')
        expect(regionNames()).not.toContain('Denmark')
        expect(names()).toContain('Danmark')
      })

      it('keeps the names of the countries when only the values are written', async () => {
        await drawRegions('value')
        expect(regionNames()).toEqual(['83'])
        expect(names()).toContain('Italia')
      })
    })
  })
})
