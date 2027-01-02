import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { needAsset } from '../../../render/assets'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { setReaderView } from './interaction'
import { mapLonLatAt } from './map'
import { controlClock, sceneChangeMs } from './test-helpers'
import { tiltPoint } from './tilt'
import { flightDuration, interpolateCamera, lastCamera, type Camera, type FlatView } from './view-tween'

const SIZE: [number, number] = [800, 500]
const PARIS: Camera = { center: [2.35, 48.85], zoom: 5, tilt: 0 }
const BAMAKO: Camera = { center: [-8, 12.65], zoom: 9, tilt: 45 }
const TOKYO: Camera = { center: [139.7, 35.7], zoom: 6, tilt: 0 }

describe('interpolateCamera', () => {
  it('interpolates endpoints exactly', () => {
    const cameraAt = interpolateCamera(PARIS, BAMAKO, SIZE)
    expect(cameraAt(0)).toEqual(PARIS)
    expect(cameraAt(1)).toEqual(BAMAKO)
  })

  it('zooms out then in when panning far', () => {
    const { zoom } = interpolateCamera(PARIS, TOKYO, SIZE)(0.5)
    expect(zoom).toBeLessThan(PARIS.zoom)
    expect(zoom).toBeLessThan(TOKYO.zoom)
  })

  it.each([[170, -170], [-170, 170]])('takes the short way across the antimeridian, from %d to %d', (start, end) => {
    const from: Camera = { center: [start, 0], zoom: 4, tilt: 0 }
    const to: Camera = { center: [end, 0], zoom: 4, tilt: 0 }
    const cameraAt = interpolateCamera(from, to, SIZE)
    expect(Math.abs(cameraAt(0.5).center[0])).toBeCloseTo(180)
    const longitudes = [0.1, 0.3, 0.7, 0.9].map(time => Math.abs(cameraAt(time).center[0]))
    longitudes.forEach((longitude) => {
      expect(longitude).toBeGreaterThanOrEqual(170)
      expect(longitude).toBeLessThanOrEqual(180)
    })
  })

  it('a pure tilt change keeps centre and zoom fixed', () => {
    const { center, zoom, tilt } = interpolateCamera(PARIS, { ...PARIS, tilt: 40 }, SIZE)(0.25)
    expect(center[0]).toBeCloseTo(PARIS.center[0])
    expect(center[1]).toBeCloseTo(PARIS.center[1])
    expect(zoom).toBeCloseTo(PARIS.zoom)
    expect(tilt).toBeCloseTo(10)
  })

  it('stays finite from pole to pole', () => {
    const cameraAt = interpolateCamera({ ...PARIS, center: [0, 90] }, { ...PARIS, center: [0, -90] }, SIZE)
    const { center, zoom } = cameraAt(0.5)
    expect(center[1]).toBeCloseTo(0)
    expect(Number.isFinite(zoom)).toBe(true)
  })
})

describe('flightDuration', () => {
  const WORLD: Camera = { center: [0, 20], zoom: 1, tilt: 0 }
  const MAP: FlatView = { drawing: 'us-states', scale: 1, translate: [0, 0], tilt: 0 }

  it('lasts longer from the world to one country than for a small pan', () => {
    const pan = flightDuration(PARIS, { ...PARIS, center: [3, 48.85] }, SIZE)
    const flight = flightDuration(WORLD, PARIS, SIZE)
    expect(pan).toBe(500)
    expect(flight).toBeGreaterThan(1000)
    expect(flight).toBeLessThanOrEqual(2000)
  })

  it('has a maximum', () => {
    expect(flightDuration({ ...PARIS, zoom: 12 }, { ...TOKYO, zoom: 12 }, SIZE)).toBe(2000)
  })

  it('takes as long to zoom in as to zoom out on the same place', () => {
    const closer = { ...WORLD, zoom: 5 }
    const zoomIn = flightDuration(WORLD, closer, SIZE)
    expect(zoomIn).toBeGreaterThan(1000)
    expect(flightDuration(closer, WORLD, SIZE)).toBe(zoomIn)
  })

  it('grows with the distance on a map whose view cannot move', () => {
    const closer: FlatView = { ...MAP, scale: 8, translate: [-2800, -1750] }
    expect(flightDuration(MAP, { ...MAP, translate: [10, 0] }, SIZE)).toBe(500)
    expect(flightDuration(MAP, closer, SIZE)).toBeGreaterThan(1000)
  })
})

describe('camera between scenes', () => {
  const DATA_BLOCK = 'data { series = "A","B" "FRA" = 10,30 "DEU" = 20,10 "ESP" = 30,20 }'
  const SAHEL = 'marker "A" { at = "0,0" } scene "Sahel" { center = "10,15" zoom = 4 }'

  let container: HTMLElement
  let advance: (ms: number) => Promise<void>
  let lastContext: MapContext
  /** Of the last scene change. */
  let duration: number

  const plane = () => container.querySelector('.bc-map__plane')!
  const outline = (id: string) => container.querySelector(`path.bc-map__region[data-region-id="${id}"]`)!.getAttribute('d')
  const symbol = (id: string) => container.querySelector(`.bc-map__symbol[data-emphasis-id="${id}"]`)!
  const symbolOutline = (id: string) => symbol(id).querySelector('path')!.getAttribute('d')
  const marker = (id: string) => container.querySelector(`[data-marker-id="${id}"]`)!
  const labels = () => container.querySelectorAll('.bc-map__label')
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
  const pointOf = (mark: Element) => numbersIn(mark.getAttribute('transform')!)
  const tiltRatio = () => numbersIn(plane().getAttribute('transform')!)[3]
  const camera = () => lastCamera(container)!

  function numbersIn(text: string): number[] {
    return text.match(/-?[\d.]+(e-?\d+)?/g)!.map(Number)
  }

  function distance([x1, y1]: number[], [x2, y2]: number[]): number {
    return Math.hypot(x2 - x1, y2 - y1)
  }

  /** Where a point of an element is in the SVG, through the transforms of its parents. */
  function screenPoint({ parentElement }: Element, [x, y]: number[]): number[] {
    const transform = parentElement?.getAttribute('transform') ?? 'translate(0,0)'
    const numbers = numbersIn(transform)
    const [ratio, shiftX, shiftY] = transform.startsWith('matrix') ? numbers.slice(3) : [1, ...numbers]
    const point = [x + shiftX, y * ratio + shiftY]
    return parentElement!.tagName === 'svg' ? point : screenPoint(parentElement!, point)
  }

  function outlineStart(id: string): number[] {
    const region = container.querySelector(`path.bc-map__region[data-region-id="${id}"]`)!
    const [x, y] = numbersIn(region.getAttribute('d')!)
    return screenPoint(region, [x, y])
  }

  /** Goes to the scenes of a map one by one. */
  function play(body: string): (sceneIndex?: number) => void {
    const definition = astToDefinition(parse(`chart map { ${body} }`))
    renderChart(container, definition)
    return (sceneIndex = 0) => {
      renderChart(container, definition, { sceneIndex, transition: true })
      duration = sceneChangeMs(container)
    }
  }

  /** France, when the map opens on its first scene. */
  function openedOutline(body: string): string | null {
    const other = document.createElement('div')
    document.body.append(other)
    const definition = astToDefinition(parse(`chart map { ${body} }`))
    renderChart(other, definition, { sceneIndex: 0 })
    return other.querySelector('path[data-region-id="FRA"]')!.getAttribute('d')
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    container = document.createElement('div')
    document.body.replaceChildren(container)
    registerMapLayer('test-context', (ctx) => {
      lastContext = ctx
    }, 95, true)
    vi.spyOn(console, 'warn')
    advance = controlClock()
  })

  afterEach(() => {
    expect(console.warn).not.toHaveBeenCalled()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('has no last camera before the first map', () => {
    expect(lastCamera(container)).toBeUndefined()
  })

  it('a scene with a new view animates the camera over the transition duration', async () => {
    const goToScene = play(SAHEL)
    const before = outline('FRA')
    const start = camera()
    goToScene()
    expect(outline('FRA')).toBe(before)
    await advance(duration / 2)
    const midway = outline('FRA')
    expect(midway).not.toBe(before)
    expect(camera().zoom).toBeGreaterThan(start.zoom)
    expect(camera().zoom).toBeLessThan(4)
    await advance(duration)
    expect(outline('FRA')).not.toBe(midway)
    expect(outline('FRA')).toBe(openedOutline(SAHEL))
    expect(camera().zoom).toBeCloseTo(4)
  })

  it('a flight from the world to one country lasts longer than a small pan', async () => {
    const goToScene = play('scene "Close" { center = "2,47" zoom = 5 } scene "Aside" { center = "3,47" zoom = 5 }')
    goToScene(0)
    expect(duration).toBeGreaterThan(1000)
    expect(duration).toBeLessThanOrEqual(2000)
    await advance(duration * 2)
    goToScene(1)
    expect(duration).toBe(500)
  })

  it('fill, size, camera and tilt finish on the same frame', async () => {
    const goToScene = play(`${DATA_BLOCK} regions { value = "A" steps = "continuous" } symbols { size = "A" sizeLegend = false }
      scene "Next" { center = "5,45" zoom = 4 tilt = 45 regions { value = "B" } symbols { size = "B" } }`)
    const look = () => [
      container.querySelector('[data-region-id="FRA"]')!.getAttribute('fill'),
      symbolOutline('FRA'),
      symbol('FRA').getAttribute('transform'),
      outline('FRA'),
      plane().getAttribute('transform'),
    ]
    const before = look()
    goToScene()
    const lastPart = Math.round(duration * 0.12)
    await advance(duration - lastPart)
    const almost = look()
    await advance(lastPart)
    const settled = look()
    await advance(duration)
    expect(look()).toEqual(settled)
    almost.forEach((value, index) => {
      expect(value).not.toBe(before[index])
      expect(value).not.toBe(settled[index])
    })
  })

  it('starts from the tilt of the previous scene', async () => {
    const goToScene = play('fit = "ARG" scene "Oblique" { tilt = 60 }')
    goToScene()
    expect(tiltRatio()).toBeCloseTo(1)
    await advance(duration / 2)
    expect(tiltRatio()).toBeCloseTo(Math.cos(Math.PI / 6))
    await advance(duration)
    expect(tiltRatio()).toBeCloseTo(0.5)
  })

  it('marker and layer visibility changes fade in and out', async () => {
    const goToScene = play(`${DATA_BLOCK} symbols { size = "A" sizeLegend = false } marker "Old" { at = "0,40" }
      scene "Next" { center = "5,45" zoom = 4 symbols { visible = false } marker "Old" { visible = false } marker "New" { at = "5,45" } }`)
    const opacity = (id: string) => Number(marker(id).querySelector('.bc-map__marker__body')!.getAttribute('opacity'))
    const outlineBefore = symbolOutline('FRA')
    goToScene()
    await advance(duration / 2)
    expect(opacity('Old')).toBeCloseTo(0.5, 1)
    expect(opacity('New')).toBeCloseTo(0.5, 1)
    expect(symbolOutline('FRA')).not.toBe(outlineBefore)
    await advance(duration)
    expect(marker('Old')).toBeNull()
    expect(symbol('FRA')).toBeNull()
    expect(opacity('New')).toBe(1)
  })

  it('marks stay on their place during the move, also those that leave', async () => {
    const goToScene = play(`marker "Stays" { at = "2.35,48.85" } marker "Leaves" { at = "2.35,48.85" }
      scene "Next" { center = "5,45" zoom = 4 tilt = 30 marker "Leaves" { visible = false } }`)
    const start = pointOf(marker('Stays'))
    goToScene()
    await advance(duration / 2)
    const midway = pointOf(marker('Stays'))
    expect(distance(start, midway)).toBeGreaterThan(5)
    expect(distance(pointOf(marker('Leaves')), midway)).toBeCloseTo(0)
    await advance(duration)
    const end = lastContext.project([2.35, 48.85])!
    expect(distance(pointOf(marker('Stays')), end)).toBeCloseTo(0)
  })

  it('a cluster does not jump when the camera takes off or lands', async () => {
    const goToScene = play(`${DATA_BLOCK} symbols { size = "A" sizeLegend = false cluster = 200 } scene "Next" { zoom = 2.5 }`)
    const position = () => pointOf(container.querySelector('.bc-map__symbol')!)
    const start = position()
    goToScene()
    await advance(1)
    expect(distance(position(), start)).toBeLessThan(1)
    await advance(duration - 2)
    const almost = position()
    await advance(duration)
    expect(distance(position(), start)).toBeGreaterThan(5)
    expect(distance(position(), almost)).toBeLessThan(1)
  })

  it('shapes, patterns and clipped regions follow the camera', async () => {
    const goToScene = play('clip = "FRA" pattern "FRA" { type = "hatch" } area "FRA" { fill = "red" } scene "Next" { zoom = 3 center = "2,46" }')
    goToScene()
    await advance(duration / 2)
    const midway = outline('FRA')
    const followers = ['.bc-map__region-pattern', '.bc-map__area', 'clipPath path']
    followers.forEach((selector) => {
      expect(container.querySelector(selector)!.getAttribute('d')).toBe(midway)
    })
  })

  it('labels only come back at the end', async () => {
    const goToScene = play(`${DATA_BLOCK} symbols { size = "A" sizeLegend = false labels = "name" } marker "M" { at = "0,40" }
      scene "Next" { center = "5,45" zoom = 4 }`)
    expect(labels().length).toBeGreaterThan(1)
    goToScene()
    await advance(duration / 2)
    expect(labels()).toHaveLength(0)
    await advance(duration)
    expect(labels().length).toBeGreaterThan(1)
  })

  it('annotations of a place only come back at the end, free notes stay', async () => {
    const goToScene = play(`annotation "FRA" { text = "Place" repeat = true } annotation "ESP" { text = "Leaving place" }
      note { text = "Note" x = 50% y = 25% repeat = true } note { text = "Leaving note" x = 50% y = 75% }
      scene "Next" { center = "5,45" zoom = 4 }`)
    const texts = () => [...container.querySelectorAll('.bc-annotation-text')].map(text => text.textContent)
    expect(texts()).toEqual(['Place', 'Leaving place', 'Note', 'Leaving note'])
    goToScene()
    await advance(duration / 2)
    expect(texts()).toEqual(['Note', 'Leaving note'])
    await advance(duration)
    expect(texts()).toEqual(['Place', 'Note'])
  })

  it('an annotation still fading out is hidden too when the camera takes off', async () => {
    const goToScene = play(`annotation "FRA" { text = "Place" }
      scene "Same view" { title = "Next" } scene "Next" { center = "5,45" zoom = 4 }`)
    const texts = () => container.querySelectorAll('.bc-annotation-text')
    // The text that fades out is removed by a timer, which does not follow the clock.
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    goToScene(0)
    await advance(duration / 2)
    expect(texts()).toHaveLength(1)
    goToScene(1)
    expect(texts()).toHaveLength(0)
  })

  it('a narrow map keeps its list of annotations during the move, without the dots', async () => {
    container.dataset.bcContentWidth = '360'
    container.dataset.bcContentHeight = '400'
    const goToScene = play('annotation "FRA" { text = "Place" repeat = true } scene "Next" { center = "5,45" zoom = 4 }')
    const dots = () => container.querySelectorAll('.bc-map__annotation-ref')
    const list = () => container.querySelector('.bc-map__annotation-list')!.textContent
    expect(dots()).toHaveLength(1)
    goToScene()
    await advance(duration / 2)
    expect(dots()).toHaveLength(0)
    expect(list()).toBe('Place')
    await advance(duration)
    expect(dots()).toHaveLength(1)
    expect(list()).toBe('Place')
  })

  it('finds no place under a pixel until the end of the move', async () => {
    const goToScene = play(SAHEL)
    expect(mapLonLatAt(container, 300, 200)).toBeDefined()
    goToScene()
    await advance(duration / 2)
    expect(mapLonLatAt(container, 300, 200)).toBeUndefined()
    await advance(duration)
    expect(mapLonLatAt(container, 300, 200)).toBeDefined()
  })

  it.each([
    ['without a legend', ''],
    ['with a legend', `${DATA_BLOCK} regions { }`],
  ])('stays inside its plot during the move, %s', async (_, layers) => {
    const goToScene = play(`${layers} scene "In" { center = "10,15" zoom = 5 }`)
    const isClipped = (name: string) => container.querySelector(`.bc-map__${name}`)!.hasAttribute('clip-path')
    goToScene()
    await advance(duration / 2)
    expect(isClipped('plane')).toBe(true)
    expect(isClipped('overlay')).toBe(true)
  })

  it('a map back to the whole world shows the labels at its edge again', async () => {
    const goToScene = play('scene "In" { center = "10,15" zoom = 5 }')
    const isClipped = () => container.querySelector('.bc-map__overlay')!.hasAttribute('clip-path')
    goToScene(0)
    await advance(duration * 2)
    goToScene(-1)
    await advance(duration / 2)
    expect(isClipped()).toBe(true)
    await advance(duration * 2)
    expect(isClipped()).toBe(false)
  })

  it('a second scene change mid-tween starts from the current interpolated camera', async () => {
    const goToScene = play('scene "In" { center = "10,15" zoom = 5 } scene "Away" { center = "100,40" zoom = 3 }')
    goToScene(0)
    await advance(duration / 2)
    const interrupted = camera()
    const midway = outline('FRA')
    goToScene(1)
    expect(camera()).toEqual(interrupted)
    expect(outline('FRA')).toBe(midway)
    await advance(duration * 2)
    expect(camera().zoom).toBeCloseTo(3)
    expect(camera().center[0]).toBeCloseTo(100)
  })

  it('a new render in the middle of the move, on a resize for example, goes on to the same view', async () => {
    const definition = astToDefinition(parse('chart map { scene "In" { center = "10,15" zoom = 5 } scene "Away" { center = "100,40" zoom = 3 } }'))
    renderChart(container, definition)
    renderChart(container, definition, { sceneIndex: 0, transition: true })
    await advance(sceneChangeMs(container) / 2)
    const midway = camera()
    renderChart(container, definition, { sceneIndex: 0 })
    expect(camera()).toEqual(midway)
    await advance(sceneChangeMs(container) * 2)
    expect(camera().zoom).toBeCloseTo(5)
    renderChart(container, definition, { sceneIndex: 1, transition: true })
    await advance(sceneChangeMs(container) / 2)
    expect(camera().center[0]).toBeGreaterThan(10)
    expect(camera().center[0]).toBeLessThan(100)
  })

  it('a reader who moves the map ends the move', async () => {
    const goToScene = play('interactive = true scene "Next" { center = "10,15" zoom = 4 }')
    goToScene()
    await advance(duration / 2)
    setReaderView(container, { center: [100, 40], zoom: 5 })
    await advance(50)
    expect(camera().center[0]).toBeCloseTo(100, 0)
    await advance(duration)
    expect(camera().center[0]).toBeCloseTo(100, 0)
  })

  it('reduced motion jumps to the end state', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const goToScene = play(SAHEL)
    goToScene()
    expect(outline('FRA')).toBe(openedOutline(SAHEL))
    expect(labels()).toHaveLength(1)
  })

  it('transition = false renders the final view at once', async () => {
    const definition = astToDefinition(parse(`chart map { ${SAHEL} }`))
    renderChart(container, definition)
    renderChart(container, definition, { sceneIndex: 0 })
    const opened = outline('FRA')
    expect(camera().zoom).toBeCloseTo(4)
    await advance(duration)
    expect(outline('FRA')).toBe(opened)
  })

  it('a fit region in a scene resolves to a camera, so fit-to-fit transitions animate too', async () => {
    const goToScene = play('fit = "DEU" scene "Brazil" { fit = "BRA" }')
    const start = camera()
    goToScene()
    await advance(duration / 2)
    expect(camera().center[0]).toBeLessThan(start.center[0] - 5)
    expect(camera().center[0]).toBeGreaterThan(-50)
    expect(camera().zoom).toBeLessThan(start.zoom)
    await advance(duration)
    expect(camera().center[0]).toBeLessThan(-50)
  })

  it('an asset that arrives during the move waits for the end', async () => {
    const goToScene = play('scene "Next" { center = "10,15" zoom = 4 }')
    let isReady = false
    registerMapLayer('test-late', (ctx) => {
      if (!isReady) {
        needAsset(ctx.container, Promise.resolve())
      }
      ctx.notice(isReady ? 'Ready' : 'Waiting')
    }, 30, true)
    goToScene()
    isReady = true
    await advance(duration / 2)
    expect(notice()).toBe('Waiting')
    expect(camera().zoom).toBeLessThan(4)
    await advance(duration)
    expect(notice()).toBe('Ready')
    registerMapLayer('test-late', () => {}, 30)
  })

  it('takes off from where the reader left the map', async () => {
    const goToScene = play('interactive = true scene "Next" { center = "10,15" zoom = 4 }')
    setReaderView(container, { center: [100, 40], zoom: 5 })
    await advance(16)
    goToScene()
    await advance(1)
    expect(camera().center[0]).toBeCloseTo(100, 0)
  })

  describe('when the map turns into another drawing', () => {
    const SIZED = 'symbols { size = "A" sizeLegend = false labels = "name" }'
    const DENVER = 'marker "Denver" { at = "-104.99,39.74" }'
    const codes = () => container.querySelectorAll('.bc-map__tile-label')
    const markerLabels = () => container.querySelectorAll('.bc-map__marker-label')
    const symbolLabels = () => container.querySelectorAll('.bc-map__symbol-labels .bc-map__label')
    const shownSymbols = () => container.querySelectorAll('.bc-map__symbol:not([visibility="hidden"])')

    beforeEach(async () => {
      await loadBasemap('us-states')
      await loadBasemap('us-states-hex')
    })

    it('hides the codes of the tiles until the end', async () => {
      const goToScene = play('basemap = "us-states" scene "Next" { basemap = "us-states-hex" }')
      goToScene()
      expect(codes()).toHaveLength(0)
      await advance(duration / 2)
      expect(codes()).toHaveLength(0)
      await advance(duration)
      expect(codes()).toHaveLength(51)
    })

    it('hides the codes of the tiles until the end of an interrupted change', async () => {
      const goToScene = play('basemap = "us-states" scene "Next" { basemap = "us-states-hex" } scene "Same" { title = "Same" }')
      goToScene(0)
      await advance(duration / 2)
      goToScene(1)
      await advance(duration / 2)
      expect(codes()).toHaveLength(0)
      await advance(duration)
      expect(codes()).toHaveLength(51)
    })

    it('hides the labels of markers and symbols until the end', async () => {
      const goToScene = play(`${DATA_BLOCK} ${SIZED} ${DENVER}
        scene "Next" { basemap = "us-states" } scene "Back" { basemap = "world-countries" }`)
      expect(symbolLabels().length).toBeGreaterThan(0)
      for (const sceneIndex of [0, 1]) {
        goToScene(sceneIndex)
        await advance(duration / 2)
        expect(markerLabels()).toHaveLength(0)
        expect(symbolLabels()).toHaveLength(0)
        await advance(duration)
        expect(markerLabels()).toHaveLength(1)
      }
      expect(symbolLabels().length).toBeGreaterThan(0)
    })

    it('only shows the symbols of both drawings until the end', async () => {
      const goToScene = play(`basemap = "us-states" data { series = "A" "CA" = 30 "TX" = 10 } ${SIZED}
        scene "Hexagons" { basemap = "us-states-hex" }
        scene "None" { basemap = "us-states" symbols { visible = false } }
        scene "Again" { basemap = "us-states-hex" symbols { visible = true } }`)
      for (const [sceneIndex, during, after] of [[0, 2, 2], [1, 0, 0], [2, 0, 2]]) {
        goToScene(sceneIndex)
        await advance(duration / 2)
        expect(shownSymbols()).toHaveLength(during)
        await advance(duration)
        expect(shownSymbols()).toHaveLength(after)
      }
    })
  })

  describe('when the room of the legends changes', () => {
    const PARIS_MARKER = 'marker "Paris" { at = "2.35,48.85" }'
    const SYMBOLS = `${DATA_BLOCK} symbols { size = "A" } ${PARIS_MARKER}`
    const NO_LEGEND = `${DATA_BLOCK} symbols { size = "A" sizeLegend = false } ${PARIS_MARKER}`
    const HIDDEN = 'symbols { visible = false }'
    const VIEW = 'center = "5,45" zoom = 4'

    beforeEach(() => {
      container.dataset.bcContentWidth = '800'
      container.dataset.bcContentHeight = '500'
    })

    const plotOrigin = () => plane().parentElement!.getAttribute('transform')!
    const places = () => {
      const paris = marker('Paris')
      return [screenPoint(paris, pointOf(paris)), outlineStart('FRA')]
    }

    function expectSamePlaces(actual: number[][], expected: number[][]): void {
      const distances = actual.map((place, index) => distance(place, expected[index]))
      distances.forEach(moved => expect(moved).toBeLessThan(1))
    }

    it.each([
      ['leaves', `${SYMBOLS} scene "Next" { ${VIEW} ${HIDDEN} }`],
      ['leaves the side of the map', `legendPosition = "left" ${SYMBOLS} scene "Next" { ${VIEW} ${HIDDEN} }`],
      ['leaves a tilted map', `tilt = 40 ${SYMBOLS} scene "Next" { ${VIEW} ${HIDDEN} }`],
      ['leaves a conic map', `projection = "conic-conformal" fit = "FRA" ${SYMBOLS} scene "Next" { ${VIEW} ${HIDDEN} }`],
      ['leaves without a change of view', `center = "5,45" zoom = 3 ${SYMBOLS} scene "Next" { ${HIDDEN} }`],
      ['arrives', `${NO_LEGEND} scene "Next" { ${VIEW} symbols { sizeLegend = true } }`],
    ])('starts from and ends on what is on screen when a legend %s', async (_, body) => {
      const goToScene = play(body)
      const before = places()
      const originBefore = plotOrigin()
      goToScene()
      expect(plotOrigin()).not.toBe(originBefore)
      expectSamePlaces(places(), before)
      await advance(1)
      expectSamePlaces(places(), before)
      await advance(duration - 2)
      const almost = places()
      await advance(duration)
      expectSamePlaces(places(), almost)
      expect(distance(places()[0], before[0])).toBeGreaterThan(5)
    })

    it('goes on from the middle of an interrupted move', async () => {
      const goToScene = play(`${SYMBOLS} scene "One" { ${VIEW} ${HIDDEN} } scene "Two" { center = "20,40" zoom = 3 }`)
      goToScene(0)
      await advance(duration / 2)
      const midway = places()
      goToScene(1)
      expectSamePlaces(places(), midway)
      await advance(1)
      expectSamePlaces(places(), midway)
    })

    it('never draws the map over a legend that arrives', () => {
      const goToScene = play(`${NO_LEGEND} scene "Next" { ${VIEW} symbols { sizeLegend = true } }`)
      goToScene()
      const group = symbol('FRA').parentElement!
      const clipId = group.parentElement!.getAttribute('clip-path')!.slice('url(#'.length, -1)
      const clip = container.querySelector(`[id="${clipId}"] rect`)!
      const [, clipTop] = screenPoint(group, [0, Number(clip.getAttribute('y'))])
      const [, plotTop] = numbersIn(plotOrigin())
      expect(clipTop).toBeCloseTo(plotTop)
    })

    it('keeps the inset in its corner', async () => {
      const goToScene = play(`${SYMBOLS} inset { } scene "Next" { ${VIEW} ${HIDDEN} }`)
      const insetPlace = () => {
        const frame = container.querySelector('.bc-map__inset__frame')!
        return screenPoint(frame, [Number(frame.getAttribute('x')), Number(frame.getAttribute('y'))])
      }
      goToScene()
      const start = insetPlace()
      await advance(duration * 2)
      expect(insetPlace()).toEqual(start)
    })

    describe('with a list of annotations inside a fixed height', () => {
      const LIST_HEIGHT = 60
      const NOTE = 'annotation "FRA" { text = "About France" }'

      beforeEach(() => {
        container.dataset.bcContentWidth = '375'
        container.style.display = 'flex'
        container.style.flexDirection = 'column'
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
          const isFilledList = this.matches('.bc-map__annotation-list') && this.children.length > 0
          return isFilledList ? LIST_HEIGHT : 0
        })
      })

      it.each([
        ['a legend leaves above it', `${SYMBOLS} ${NOTE} scene "Next" { ${VIEW} ${HIDDEN} ${NOTE} }`],
        ['it leaves', `${SYMBOLS} ${NOTE} scene "Next" { ${VIEW} }`],
        ['it arrives', `${SYMBOLS} scene "Next" { ${VIEW} ${NOTE} }`],
      ])('starts from and ends on what is on screen when %s', async (_, body) => {
        const goToScene = play(body)
        const before = places()
        goToScene()
        await advance(1)
        expectSamePlaces(places(), before)
        await advance(duration - 2)
        const almost = places()
        await advance(duration)
        expectSamePlaces(places(), almost)
      })
    })

    it('starts from what is on screen on a map whose view cannot move', async () => {
      const goToScene = play(`projection = "albers-usa" data { series = "A" "USA" = 10 } symbols { size = "A" }
        scene "Next" { ${HIDDEN} }`)
      const before = outlineStart('USA')
      goToScene()
      expect(distance(outlineStart('USA'), before)).toBeLessThan(1)
      await advance(1)
      expect(distance(outlineStart('USA'), before)).toBeLessThan(1)
      await advance(duration - 2)
      const almost = outlineStart('USA')
      await advance(duration)
      expect(distance(outlineStart('USA'), almost)).toBeLessThan(1)
    })

    it('finds no place under a pixel until the end of the move on a map whose view cannot move', async () => {
      const goToScene = play(`projection = "albers-usa" data { series = "A" "USA" = 10 } symbols { size = "A" }
        scene "Next" { ${HIDDEN} }`)
      expect(mapLonLatAt(container, 400, 250)).toBeDefined()
      goToScene()
      await advance(duration / 2)
      expect(mapLonLatAt(container, 400, 250)).toBeUndefined()
      await advance(duration)
      expect(mapLonLatAt(container, 400, 250)).toBeDefined()
    })

    describe.each(['us-states', 'us-states-hex'])('on %s, whose view cannot move', (basemap) => {
      const CALIFORNIA = '06'
      const STATES = `basemap = "${basemap}" data { series = "A" "CA" = 30 "TX" = 10 }`
      const LEGEND_LEAVES = `${STATES} symbols { size = "A" } scene "Next" { ${HIDDEN} } scene "Back" { symbols { visible = true } }`
      const codes = () => container.querySelectorAll('.bc-map__tile-label')

      function outlineCenter(region: Element): [number, number] {
        const numbers = numbersIn(region.getAttribute('d')!)
        const middleOf = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2
        const x = middleOf(numbers.filter((_, index) => index % 2 === 0))
        const y = middleOf(numbers.filter((_, index) => index % 2 === 1))
        return [x, y]
      }

      function regionCenter(id: string): number[] {
        const region = container.querySelector(`path.bc-map__region[data-region-id="${id}"]`)!
        return screenPoint(region, outlineCenter(region))
      }

      /** On the map as the reader zoomed it. */
      function zoomedCenter(id: string): number[] {
        const region = container.querySelector(`path.bc-map__region[data-region-id="${id}"]`)!
        const { readerTransform, config, width, height } = lastContext
        const point = tiltPoint(outlineCenter(region), config.view.tilt, [width, height])
        return screenPoint(plane(), readerTransform.apply(point))
      }

      function symbolOffset(id: string): number[] {
        const [symbolX, symbolY] = screenPoint(symbol(id), pointOf(symbol(id)))
        const [x, y] = regionCenter(id)
        return [symbolX - x, symbolY - y]
      }

      beforeEach(async () => {
        await loadBasemap(basemap)
      })

      it('keeps symbols on their state while they shrink or grow', async () => {
        const goToScene = play(LEGEND_LEAVES)
        const offset = symbolOffset(CALIFORNIA)
        const start = regionCenter(CALIFORNIA)
        goToScene(0)
        await advance(duration - 10)
        expect(distance(regionCenter(CALIFORNIA), start)).toBeGreaterThan(5)
        expect(distance(symbolOffset(CALIFORNIA), offset)).toBeLessThan(2)
        await advance(duration)
        goToScene(1)
        await advance(10)
        expect(distance(symbolOffset(CALIFORNIA), offset)).toBeLessThan(2)
        await advance(duration)
        expect(distance(symbolOffset(CALIFORNIA), offset)).toBeLessThan(2)
      })

      it('goes on from the middle of an interrupted move', async () => {
        const goToScene = play(LEGEND_LEAVES)
        goToScene(0)
        await advance(duration / 2)
        const midway = [regionCenter(CALIFORNIA), regionCenter('48')]
        goToScene(1)
        await advance(1)
        expectSamePlaces([regionCenter(CALIFORNIA), regionCenter('48')], midway)
      })

      it.each([0, 40])('takes off from where the reader zoomed the map, tilted by %d', async (tilt) => {
        const goToScene = play(`interactive = true tilt = ${tilt} ${LEGEND_LEAVES}`)
        const zoomIn = container.querySelector('.bc-map__controls__zoom-in')!
        zoomIn.dispatchEvent(new MouseEvent('click'))
        zoomIn.dispatchEvent(new MouseEvent('click'))
        await advance(16)
        expect(lastContext.readerTransform.k).toBeCloseTo(4)
        const symbolPlace = () => screenPoint(symbol(CALIFORNIA), pointOf(symbol(CALIFORNIA)))
        const start = [zoomedCenter(CALIFORNIA), zoomedCenter('48'), symbolPlace()]
        goToScene()
        expectSamePlaces([regionCenter(CALIFORNIA), regionCenter('48'), symbolPlace()], start)
        await advance(duration / 2)
        const midway = regionCenter('48')
        await advance(duration)
        const end = regionCenter('48')
        expect(distance(start[1], midway)).toBeGreaterThan(5)
        expect(distance(midway, end)).toBeGreaterThan(5)
      })

      it('moves to another part of the map without a legend', async () => {
        const goToScene = play(`${STATES} symbols { size = "A" sizeLegend = false labels = "name" } scene "Next" { fit = "Texas" }`)
        const start = regionCenter(CALIFORNIA)
        const codeCount = codes().length
        expect(labels().length).toBeGreaterThan(0)
        goToScene()
        await advance(duration / 2)
        expect(labels()).toHaveLength(0)
        expect(codes()).toHaveLength(0)
        expect(distance(regionCenter(CALIFORNIA), start)).toBeGreaterThan(5)
        await advance(duration)
        expect(labels().length).toBeGreaterThan(0)
        expect(codes()).toHaveLength(codeCount)
      })
    })

    it('hides the codes of the tiles until the end of the move', async () => {
      await loadBasemap('us-states-hex')
      const goToScene = play(`basemap = "us-states-hex" data { series = "A" "CA" = 30 } symbols { size = "A" }
        scene "Next" { ${HIDDEN} } scene "Back" { symbols { visible = true } }`)
      const codes = () => container.querySelectorAll('.bc-map__tile-label')
      for (const sceneIndex of [0, 1]) {
        goToScene(sceneIndex)
        expect(codes()).toHaveLength(0)
        await advance(duration / 2)
        expect(codes()).toHaveLength(0)
        await advance(duration)
        expect(codes()).toHaveLength(51)
      }
    })

    it('hides the label of a marker until the end of the move on a map whose view cannot move', async () => {
      await loadBasemap('us-states')
      const goToScene = play(`basemap = "us-states" data { series = "A" "CA" = 30 } symbols { size = "A" }
        marker "Denver" { at = "-104.99,39.74" } scene "Next" { ${HIDDEN} } scene "Back" { symbols { visible = true } }`)
      const markerLabels = () => container.querySelectorAll('.bc-map__marker-label')
      for (const sceneIndex of [0, 1]) {
        goToScene(sceneIndex)
        await advance(duration / 2)
        expect(markerLabels()).toHaveLength(0)
        await advance(duration)
        expect(markerLabels()).toHaveLength(1)
      }
    })

    it.each([
      ['a legend leaves', `interactive = true ${SYMBOLS} scene "Next" { ${VIEW} ${HIDDEN} }`],
      ['a legend arrives', `interactive = true ${NO_LEGEND} scene "Next" { ${VIEW} symbols { sizeLegend = true } }`],
      ['a legend leaves a map whose view cannot move', `interactive = true projection = "albers-usa" data { series = "A" "USA" = 10 }
        symbols { size = "A" } scene "Next" { ${HIDDEN} }`],
    ])('moves the zoom buttons with the map when %s', async (_, body) => {
      const goToScene = play(body)
      const place = () => numbersIn(container.querySelector('.bc-map__controls')!.getAttribute('transform')!)
      const placeInPlot = () => {
        const [x, y] = place()
        const [plotX, plotY] = screenPoint(container.querySelector('.bc-map__overlay')!.firstElementChild!, [0, 0])
        return [x - plotX, y - plotY]
      }
      const start = place()
      const startInPlot = placeInPlot()
      goToScene()
      expect(distance(place(), start)).toBeLessThan(1)
      await advance(duration / 2)
      const midway = place()
      expect(distance(placeInPlot(), startInPlot)).toBeLessThan(1)
      await advance(duration)
      const end = place()
      expect(distance(start, end)).toBeGreaterThan(5)
      expect(distance(start, midway)).toBeGreaterThan(1)
      expect(distance(midway, end)).toBeGreaterThan(1)
    })

    it('reduced motion jumps to the end state', () => {
      vi.stubGlobal('matchMedia', () => ({ matches: true }))
      const body = `${SYMBOLS}scene "Next" { ${VIEW} ${HIDDEN} }`
      const goToScene = play(body)
      goToScene()
      expect(outline('FRA')).toBe(openedOutline(body))
      expect(container.querySelector('.bc-map__overlay')!.hasAttribute('transform')).toBe(false)
    })
  })
})
