import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as d3 from 'd3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { needAsset, settleAssets } from '../../../render/assets'
import { AnnotationKind } from '../../../enums'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { render as renderSource } from '../../../render/public-render'
import { renderChart } from '../../../render/render-chart'
import { CHART_CSS } from '../../../runtime/chart-css'
import { getSceneTransition } from '../../../transitions'
import type { ChartData, ChartOptions } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { getReaderView, MAP_VIEW_EVENT, setReaderView, type MapViewDetail } from './interaction'
import { labelSize } from './labels'
import { render } from './map'
import { currentView, OFF_SCREEN_PAD, zoomOf } from './projection'
import { groundPoint, tiltPoint } from './tilt'

type Point = [number, number]

interface Finger {
  identifier: number
  target: Element
  clientX: number
  clientY: number
}

const NO_DATA: ChartData = { labels: [], values: [] }
const EUROPE: ChartOptions = { basemap: 'world-countries', projection: 'mercator', center: '10,48', zoom: '4', interactive: true }
const MOVABLE_PROJECTIONS = ['equal-earth', 'natural-earth', 'mercator', 'conic-conformal', 'orthographic']
const CHART_SCSS = readFileSync(join(import.meta.dirname, '../../chart.scss'), 'utf8')
const HINT = 'Use ctrl + scroll to zoom'
const TOUCH_HINT = 'Use two fingers to move the map'

describe('interactive map', () => {
  let container: HTMLElement
  let contexts: MapContext[]
  let events: MapViewDetail[]

  const svg = () => container.querySelector<SVGSVGElement>('svg.bc-map')!
  const latest = () => contexts.at(-1)!
  const control = (name: string) => container.querySelector<SVGGElement>(`.bc-map__controls__${name}`)!
  const click = (name: string) => control(name).dispatchEvent(new MouseEvent('click', { bubbles: true }))
  const regionOutline = (id: string) => container.querySelector(`[data-region-id="${id}"]`)!.getAttribute('d')

  function viewOf({ projection, width, height }: MapContext): { center: Point, zoom: number } {
    return currentView(projection, [width, height])
  }

  function placeAt({ projection, config, width, height }: MapContext, point: Point): Point {
    const ground = groundPoint(point, config.view.tilt, [width, height])
    return projection.invert!(ground)!
  }

  function expectAt(ctx: MapContext, place: Point, [x, y]: Point): void {
    const drawn = ctx.project(place)!
    expect(Math.abs(drawn[0] - x)).toBeLessThan(0.5)
    expect(Math.abs(drawn[1] - y)).toBeLessThan(0.5)
  }

  async function nextFrame(): Promise<void> {
    await new Promise(resolve => requestAnimationFrame(resolve))
  }

  function wheel([clientX, clientY]: Point, init: WheelEventInit = { ctrlKey: true }): WheelEvent {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX, clientY, deltaY: -30, ...init })
    svg().dispatchEvent(event)
    return event
  }

  function mouse(type: string, target: EventTarget, [clientX, clientY]: Point): void {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY })
    Object.defineProperty(event, 'view', { value: window })
    target.dispatchEvent(event)
  }

  async function drag(from: Point, ...stops: Point[]): Promise<void> {
    mouse('mousedown', svg(), from)
    for (const stop of stops) {
      mouse('mousemove', window, stop)
      await nextFrame()
    }
    mouse('mouseup', window, stops.at(-1)!)
    // Clicks are ignored until a timer of the zoom has run, which a frame may come before.
    await new Promise(resolve => setTimeout(resolve))
  }

  function finger(identifier: number, target: Element, [clientX, clientY]: Point): Finger {
    return { identifier, target, clientX, clientY }
  }

  function touch(type: string, changedTouches: Finger[], touches = changedTouches): Event {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, { touches, changedTouches })
    changedTouches[0].target.dispatchEvent(event)
    return event
  }

  /** Side by side around a point. */
  function twoFingers(target: Element, [x, y]: Point, reach = 20): Finger[] {
    return [finger(0, target, [x - reach, y]), finger(1, target, [x + reach, y])]
  }

  function useTouchScreen(): void {
    vi.stubGlobal('navigator', { ...navigator, maxTouchPoints: 5 })
  }

  function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    document.activeElement!.dispatchEvent(event)
    return event
  }

  function draw(options: ChartOptions = EUROPE, data = NO_DATA, transition = false): MapContext {
    render(container, data, options, transition)
    return latest()
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    container = document.createElement('div')
    document.body.replaceChildren(container)
    contexts = []
    events = []
    registerMapLayer('test-interaction', ctx => contexts.push(ctx), 5, true)
    container.addEventListener(MAP_VIEW_EVENT, event => events.push((event as CustomEvent<MapViewDetail>).detail))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  describe('controls', () => {
    it('interactive = false adds no controls and no listeners', async () => {
      const listen = vi.spyOn(SVGSVGElement.prototype, 'addEventListener')
      draw({ ...EUROPE, interactive: false })
      expect(container.querySelector('.bc-map__controls')).toBeNull()
      expect(svg().hasAttribute('tabindex')).toBe(false)
      expect(listen).not.toHaveBeenCalled()
      listen.mockRestore()
      setReaderView(container, { center: [0, 0], zoom: 3 })
      expect(getReaderView(container)).toBeUndefined()
      expect(events).toHaveLength(0)
    })

    it('exposes three labelled buttons in the top right corner', () => {
      const { width } = draw()
      const buttons = [...container.querySelectorAll('g.bc-map__controls > g[role="button"][tabindex="0"]')]
      const labels = buttons.map(button => button.getAttribute('aria-label'))
      expect(labels).toEqual(['Zoom in', 'Zoom out', 'Reset view'])
      const [x, y] = container.querySelector('.bc-map__controls')!.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
      expect(x + 32).toBeLessThanOrEqual(width)
      expect(x).toBeGreaterThan(width - 60)
      expect(y).toBeLessThan(30)
    })

    describe('on a short map', () => {
      const SIZE = 32

      function drawIn(width: number, height: number, options: ChartOptions = EUROPE): MapContext {
        container.dataset.bcContentWidth = String(width)
        container.dataset.bcContentHeight = String(height)
        return draw({ ...options, frame: null })
      }

      function offsetOf(element: Element): Point {
        const [x, y] = element.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
        return [x, y]
      }

      function buttonCorners(): Point[] {
        const [groupX, groupY] = offsetOf(container.querySelector('.bc-map__controls')!)
        const buttons = [...container.querySelectorAll('.bc-map__controls [role="button"]')]
        return buttons.map(offsetOf).map(([x, y]) => [groupX + x, groupY + y])
      }

      const inset = { kind: 'inset', props: { position: 'top-right' } }

      it.each([
        [343, 65, {}],
        [424, 44, {}],
        [343, 65, { layers: [inset] }],
      ])('sets the buttons side by side inside a plot of %i x %i px (%o)', (width, height, options) => {
        const ctx = drawIn(width, height, { ...EUROPE, ...options })
        expect([ctx.width, ctx.height]).toEqual([width, height])
        const corners = buttonCorners()
        expect(corners).toHaveLength(3)
        for (const [x, y] of corners) {
          expect(x).toBeGreaterThanOrEqual(0)
          expect(y).toBeGreaterThanOrEqual(0)
          expect(x + SIZE).toBeLessThanOrEqual(width)
          expect(y + SIZE).toBeLessThanOrEqual(height)
        }
        for (const [[left], [right]] of d3.pairs(corners)) {
          expect(right - left).toBeGreaterThanOrEqual(SIZE)
        }
      })

      it('keeps the buttons in a column on a taller map', () => {
        drawIn(640, 300)
        const lefts = buttonCorners().map(([x]) => x)
        expect(new Set(lefts).size).toBe(1)
      })

      describe('on a phone', () => {
        const LEGEND: ChartOptions = { layers: [{ kind: 'regions', props: {} }], legendPosition: 'bottom' }
        const VALUES: ChartData = { labels: ['FRA', 'DEU'], values: [1, 2] }

        function plotBottom({ svg, height }: MapContext): number {
          const area = svg.querySelector('.bc-map__plane')!.parentElement!
          return offsetOf(area)[1] + height
        }

        function expectRowBelow(ctx: MapContext, bottom: number): void {
          const corners = buttonCorners()
          expect(new Set(corners.map(([, y]) => y)).size).toBe(1)
          for (const [x, y] of corners) {
            expect(y).toBeGreaterThanOrEqual(bottom)
            expect(y + SIZE).toBeLessThanOrEqual(400)
            expect(x + SIZE).toBeLessThanOrEqual(343)
          }
        }

        it('sets the buttons in a row below the map, where they stay once it is zoomed', async () => {
          const ctx = drawIn(343, 400)
          expectRowBelow(ctx, plotBottom(ctx))
          const corners = buttonCorners()
          click('zoom-in')
          await nextFrame()
          expect(buttonCorners()).toEqual(corners)
          expect(latest().height).toBe(ctx.height)
        })

        it('sets the row below a legend at the bottom', () => {
          container.dataset.bcContentWidth = '343'
          container.dataset.bcContentHeight = '400'
          const plain = draw({ ...EUROPE, frame: null }, VALUES)
          const fullBottom = plotBottom(plain)
          const ctx = draw({ ...EUROPE, ...LEGEND, frame: null }, VALUES)
          expect(plotBottom(ctx)).toBeLessThan(fullBottom)
          expectRowBelow(ctx, fullBottom)
        })

        it('lays out the map of an author as it will be published, with the buttons in a row above it', () => {
          container.dataset.bcAuthoring = ''
          const ctx = drawIn(343, 400)
          expect(ctx.height).toBe(400)
          const tops = buttonCorners().map(([, y]) => y)
          expect(new Set(tops)).toEqual(new Set([12]))
        })
      })

      it('reaches the three actions with the keyboard', async () => {
        const authored = viewOf(drawIn(343, 65)).zoom
        const zooms: number[] = []
        for (const name of ['zoom-out', 'zoom-in', 'zoom-in', 'reset']) {
          control(name).focus()
          press('Enter')
          await nextFrame()
          zooms.push(viewOf(latest()).zoom - authored)
        }
        expect(zooms.map(Math.round)).toEqual([-1, 0, 1, 0])
      })
    })

    it('is a group, as assistive technology ignores the buttons of an image', () => {
      const definition = astToDefinition(parse('chart map { title = "Europe" interactive = true }'))
      renderChart(container, definition)
      expect(svg().getAttribute('role')).toBe('group')
      expect(svg().getAttribute('aria-label')).toBe('Europe')
    })

    it('is a group once its basemap has loaded', async () => {
      clearAssets()
      renderChart(container, astToDefinition(parse('chart map { interactive = true }')))
      await settleAssets(container)
      await nextFrame()
      expect(control('zoom-in')).not.toBeNull()
      expect(svg().getAttribute('role')).toBe('group')
    })

    it('stays an image when drawn as a picture', () => {
      container.dataset.bcStatic = ''
      renderChart(container, astToDefinition(parse('chart map { interactive = true }')))
      expect(svg().getAttribute('role')).toBe('img')
    })

    describe('on a touch screen', () => {
      interface Area { left: number, right: number, top: number, bottom: number }

      const sizeOf = ({ left, right, top, bottom }: Area): Point => [right - left, bottom - top]

      /** In the group of the controls, whose buttons are 32 px wide and 36 px apart. */
      function touchAreas(): Area[] {
        const buttons = [...container.querySelectorAll('.bc-map__controls [role="button"]')]
        return buttons.map((button) => {
          const [x, y] = button.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
          const outline = button.querySelector('.bc-map__touch-area')!.getAttribute('d')!
          const [left, top, right, bottom] = outline.match(/-?[\d.]+/g)!.map(Number)
          return { left: x + left, right: x + right, top: y + top, bottom: y + bottom }
        })
      }

      it('the buttons of a column have an area of about 44 px each, off the other buttons', () => {
        draw()
        const areas = touchAreas()
        expect(areas.map(sizeOf)).toEqual([[44, 44], [44, 40], [44, 44]])
        areas.forEach(({ top, bottom }, index) => {
          expect(top).toBeGreaterThanOrEqual(index * 36 - (index === 0 ? 12 : 4))
          expect(bottom).toBeLessThanOrEqual((index + 1) * 36 + (index === 2 ? 8 : 0))
        })
        for (const [above, below] of d3.pairs(areas)) {
          expect(above.bottom).toBeLessThanOrEqual(below.top)
        }
      })

      it.each(['65', '400'])('the buttons of a row too, on a phone map %s px high', (height) => {
        container.dataset.bcContentWidth = '343'
        container.dataset.bcContentHeight = height
        draw({ ...EUROPE, frame: null })
        const areas = touchAreas()
        expect(areas.map(sizeOf)).toEqual([[44, 44], [40, 44], [44, 44]])
        for (const [before, after] of d3.pairs(areas)) {
          expect(before.right).toBeLessThanOrEqual(after.left)
        }
      })

      it('the areas are invisible, and only there on touch screens', () => {
        draw()
        const area = control('zoom-in').querySelector('.bc-map__touch-area')!
        expect(area.getAttribute('fill')).toBe('transparent')
        expect(area.getAttribute('display')).toBe('none')
        for (const css of [CHART_SCSS, CHART_CSS]) {
          expect(css).toMatch(/@media \(any-pointer: coarse\) \{\s*\.bc-map__touch-area \{\s*display: inline;/)
        }
      })
    })

    it('controls are 32 px targets with visible focus rings in light and dark', () => {
      draw()
      const targets = [...container.querySelectorAll('.bc-map__controls [role="button"] rect')]
      expect(targets).toHaveLength(3)
      for (const target of targets) {
        expect(target.getAttribute('width')).toBe('32')
        expect(target.getAttribute('height')).toBe('32')
      }
      for (const css of [CHART_SCSS, CHART_CSS]) {
        expect(css).toMatch(/\.bc-map__controls \[role="button"\]:focus-visible rect\s*\{[^}]*stroke: var\(--bc-map-focus-ring, #\w+\)/)
        expect(css).toMatch(/\.bc-map:focus-visible\s*\{[^}]*outline: [^;]*var\(--bc-map-focus-ring, #\w+\)/)
        expect(css).toMatch(/\[data-bs-theme="dark"\] \.bc-map[^{]*\{[^}]*--bc-map-focus-ring: #\w+/)
      }
    })

    it.each(['legend', 'inset'])('leaves the top right corner to the %s', (kind) => {
      const inset = { kind: 'inset', props: { position: 'top-right' } }
      const regions = { kind: 'regions', props: {} }
      const layers = kind === 'inset' ? [inset] : [regions]
      const { width } = draw({ ...EUROPE, legendPosition: 'top-right', layers }, { labels: ['FRA', 'DEU'], values: [1, 2] })
      const [x] = container.querySelector('.bc-map__controls')!.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
      expect(x).toBeLessThan(width / 2)
    })

    it('zoom-in doubles the scale about the centre and dispatches bc:mapview', async () => {
      const authored = draw()
      const { center } = viewOf(authored)
      const scale = authored.projection.scale()
      click('zoom-in')
      await nextFrame()
      expect(events).toHaveLength(1)
      expect(events[0].source).toBe('reader')
      expect(events[0].zoom).toBeCloseTo(5)
      expect(latest().projection.scale()).toBeCloseTo(scale * 2)
      expectAt(latest(), center, [latest().width / 2, latest().height / 2])
      expect(getReaderView(container)!.zoom).toBeCloseTo(5)
    })

    it('zoom-out halves the scale', async () => {
      draw()
      click('zoom-out')
      await nextFrame()
      expect(viewOf(latest()).zoom).toBeCloseTo(3)
    })

    it('reset restores the authored view and dispatches source "reset"', async () => {
      const authored = draw()
      const outline = regionOutline('FRA')
      const { center, zoom } = viewOf(authored)
      click('zoom-in')
      await nextFrame()
      expect(regionOutline('FRA')).not.toBe(outline)
      click('reset')
      await nextFrame()
      const event = events.at(-1)!
      expect(event.source).toBe('reset')
      expect(event.zoom).toBeCloseTo(zoom)
      expect(event.center[0]).toBeCloseTo(center[0])
      expect(event.center[1]).toBeCloseTo(center[1])
      expect(regionOutline('FRA')).toBe(outline)
      expect(getReaderView(container)).toBeUndefined()
    })

    it.each(['Enter', ' '])('a control works with the "%s" key and keeps the focus', async (key) => {
      draw()
      control('zoom-in').focus()
      expect(press(key).defaultPrevented).toBe(true)
      await nextFrame()
      press(key)
      await nextFrame()
      expect(viewOf(latest()).zoom).toBeCloseTo(6)
      expect(document.activeElement).toBe(control('zoom-in'))
    })

    it('the event bubbles', () => {
      const listener = vi.fn()
      document.body.addEventListener(MAP_VIEW_EVENT, listener)
      draw()
      click('zoom-in')
      expect(listener).toHaveBeenCalledOnce()
      document.body.removeEventListener(MAP_VIEW_EVENT, listener)
    })
  })

  describe('pointer', () => {
    it.each(MOVABLE_PROJECTIONS)('wheel zooms about the pointer: the lon/lat under the cursor stays under the cursor (%s)', async (projection) => {
      const pointer: Point = [180, 130]
      const place = placeAt(draw({ ...EUROPE, projection }), pointer)
      for (let step = 0; step < 3; step += 1) {
        expect(wheel(pointer).defaultPrevented).toBe(true)
        await nextFrame()
      }
      expect(viewOf(latest()).zoom).toBeGreaterThan(4.5)
      expectAt(latest(), place, pointer)
    })

    it.each(MOVABLE_PROJECTIONS)('drag pans: the lon/lat grabbed follows the pointer (%s)', async (projection) => {
      const place = placeAt(draw({ ...EUROPE, projection }), [200, 150])
      await drag([200, 150], [260, 190], [330, 240])
      expect(viewOf(latest()).zoom).toBeCloseTo(4)
      expectAt(latest(), place, [330, 240])
      expect(events.at(-1)!.source).toBe('reader')
    })

    it.each(MOVABLE_PROJECTIONS)('follows the pointer on a map of the world (%s)', async (projection) => {
      const world = { ...EUROPE, projection, center: undefined, zoom: undefined }
      const place = placeAt(draw(world), [280, 170])
      await drag([280, 170], [300, 190], [320, 200])
      expectAt(latest(), place, [320, 200])
      expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
    })

    it('follows the pointer on a tilted map', async () => {
      const place = placeAt(draw({ ...EUROPE, tilt: '50' }), [200, 150])
      await drag([200, 150], [330, 240])
      expectAt(latest(), place, [330, 240])
    })

    it('follows several moves of the pointer within one frame', async () => {
      const place = placeAt(draw(), [200, 150])
      const drawCount = contexts.length
      mouse('mousedown', svg(), [200, 150])
      mouse('mousemove', window, [220, 160])
      mouse('mousemove', window, [250, 180])
      mouse('mousemove', window, [300, 220])
      await nextFrame()
      expect(contexts).toHaveLength(drawCount + 1)
      mouse('mouseup', window, [300, 220])
      expectAt(latest(), place, [300, 220])
    })

    it.each(MOVABLE_PROJECTIONS)('never breaks the map, wherever it is dragged (%s)', async (projection) => {
      draw({ ...EUROPE, projection, center: undefined, zoom: undefined })
      await drag([5, 5], [590, 390], [300, 5000], [-4000, -3000], [300, 200])
      const { center } = getReaderView(container)!
      expect(center.every(Number.isFinite)).toBe(true)
      expect(/NaN|Infinity/.test(container.innerHTML)).toBe(false)
    })

    it('does not drag the map from its controls', async () => {
      draw()
      mouse('mousedown', control('zoom-in'), [580, 20])
      mouse('mousemove', window, [400, 200])
      await nextFrame()
      expect(events).toHaveLength(0)
    })

    it('two fingers move the map', async () => {
      useTouchScreen()
      const place = placeAt(draw(), [200, 150])
      touch('touchstart', twoFingers(svg(), [200, 150]))
      expect(touch('touchmove', twoFingers(svg(), [250, 180])).defaultPrevented).toBe(true)
      await nextFrame()
      expect(viewOf(latest()).zoom).toBeCloseTo(4)
      expectAt(latest(), place, [250, 180])
    })

    it('two fingers put down one after the other zoom the map, whatever they are on', async () => {
      useTouchScreen()
      const place = placeAt(draw(), [200, 150])
      const france = container.querySelector('[data-region-id="FRA"]')!
      const germany = container.querySelector('[data-region-id="DEU"]')!
      const first = finger(0, france, [180, 150])
      const second = finger(1, germany, [220, 150])
      touch('touchstart', [first])
      touch('touchstart', [second], [first, second])
      const movedSecond = finger(1, germany, [240, 150])
      touch('touchmove', [movedSecond], [first, movedSecond])
      await nextFrame()
      const movedFirst = finger(0, france, [160, 150])
      touch('touchmove', [movedFirst], [movedFirst, movedSecond])
      await nextFrame()
      expect(viewOf(latest()).zoom).toBeCloseTo(5)
      expectAt(latest(), place, [200, 150])
    })

    it('keeps the touched element in the page until the fingers are lifted', async () => {
      useTouchScreen()
      const place = placeAt(draw(), [200, 150])
      const touched = container.querySelector('[data-region-id="FRA"]')!
      touch('touchstart', twoFingers(touched, [200, 150]))
      touch('touchmove', twoFingers(touched, [250, 180]))
      await nextFrame()
      expect(touched.isConnected).toBe(true)
      touch('touchmove', twoFingers(touched, [300, 220]))
      await nextFrame()
      expectAt(latest(), place, [300, 220])
      touch('touchend', twoFingers(touched, [300, 220]), [])
      expect(touched.isConnected).toBe(false)
      expect(container.querySelectorAll('[data-region-id="FRA"]')).toHaveLength(1)
    })
  })

  describe('work done during a drag', () => {
    const MARKER = { kind: 'marker', target: 'Austin', props: { at: '-97.7,30.3' } }
    const START: Point = [200, 150]
    const COUNTIES: ChartOptions = { basemap: 'us-counties', interactive: true, layers: [MARKER] }
    const PLANE = '.bc-map__plane'
    const OVERLAY = '.bc-map__overlay'
    const NUMBERS = /-?[\d.]+(?:e-?\d+)?/g

    const transformOf = (selector: string) => container.querySelector(selector)!.getAttribute('transform') ?? ''

    function clipOf(selector: string): number[] {
      const clip = container.querySelector(selector)!.getAttribute('clip-path')!
      const rect = container.querySelector(`clipPath[id="${clip.slice('url(#'.length, -1)}"] rect`)!
      return ['x', 'y', 'width', 'height'].map(name => Number(rect.getAttribute(name)))
    }

    async function moveTo(point: Point): Promise<void> {
      mouse('mousemove', window, point)
      await nextFrame()
    }

    it.each(['albers-usa', 'mercator'])('moves the counties as they are drawn, and draws them once at the end (%s)', async (projection) => {
      await loadBasemap('us-counties')
      draw({ ...COUNTIES, projection })
      const county = container.querySelector('[data-region-id="48001"]')!
      const setOutline = vi.spyOn(county, 'setAttribute')
      const drawCount = contexts.length
      mouse('mousedown', svg(), START)
      for (const shift of [10, 20, 30]) {
        await moveTo([START[0] + shift, START[1] + shift / 2])
        expect(transformOf(PLANE)).toMatch(new RegExp(`^translate\\(${shift}(\\.0+\\d*)?,`))
      }
      expect(contexts).toHaveLength(drawCount)
      expect(county.isConnected).toBe(true)
      expect(setOutline).not.toHaveBeenCalled()
      mouse('mouseup', window, [START[0] + 30, START[1] + 15])
      expect(contexts).toHaveLength(drawCount + 1)
      expect(county.isConnected).toBe(false)
      expect(transformOf(OVERLAY)).toBe('')
    }, 60_000)

    it('moves the markers with the ground, but not the inset, the scale bar or the edges of the plot', async () => {
      const inset = { kind: 'inset', props: { position: 'top-left' } }
      const { width, height } = draw({ ...EUROPE, scaleBar: true, layers: [{ ...MARKER, props: { at: '2.35,48.85' } }, inset] })
      mouse('mousedown', svg(), START)
      for (const [x, y] of [[10, 5], [20, -10]]) {
        await moveTo([START[0] + x, START[1] + y])
        const [movedX, movedY] = transformOf(OVERLAY).match(NUMBERS)!.map(Number)
        expect(movedX).toBeCloseTo(x)
        expect(movedY).toBeCloseTo(y)
        for (const selector of [PLANE, OVERLAY]) {
          const [left, top, clipWidth, clipHeight] = clipOf(selector)
          expect(left).toBeCloseTo(-x)
          expect(top).toBeCloseTo(-y)
          expect(clipWidth).toBeCloseTo(width)
          expect(clipHeight).toBeCloseTo(height)
        }
      }
      expect(container.querySelector(`${OVERLAY} .bc-map__marker`)).not.toBeNull()
      for (const fixed of ['.bc-map__inset', '.bc-map__scale-bar']) {
        expect(container.querySelector(fixed), fixed).not.toBeNull()
        expect(container.querySelector(`${OVERLAY} ${fixed}`), fixed).toBeNull()
      }
    })

    it.each([
      ['a fixed map already zoomed', { ...COUNTIES, projection: 'albers-usa' }, true],
      ['a tilted map', { ...EUROPE, tilt: '50' }, false],
    ])('moves %s with the pointer, without drawing it again', async (_, options, isZoomed) => {
      await loadBasemap('us-counties')
      draw(options)
      if (isZoomed) {
        click('zoom-in')
        await nextFrame()
      }
      const { width, height, readerTransform, config } = latest()
      const drawnAt = transformOf(PLANE)
      const drawCount = contexts.length
      expect(readerTransform.k > 1).toBe(isZoomed)
      mouse('mousedown', svg(), START)
      await moveTo([START[0] + 20, START[1] + 10])
      expect(contexts).toHaveLength(drawCount)
      const [x, y] = transformOf(PLANE).match(NUMBERS)!.map(Number)
      expect(transformOf(PLANE)).toBe(`translate(${x},${y}) ${drawnAt}`)
      expect(x).toBeCloseTo(20)
      expect(y).toBeCloseTo(10)
      const inPlot = (corner: Point): Point => {
        const tilted = tiltPoint(corner, config.view.tilt, [width, height])
        const [left, top] = readerTransform.apply(tilted)
        return [left + x, top + y]
      }
      const [clipX, clipY, clipWidth, clipHeight] = clipOf(PLANE)
      const [left, top] = inPlot([clipX, clipY])
      const [right, bottom] = inPlot([clipX + clipWidth, clipY + clipHeight])
      expect(left).toBeCloseTo(0)
      expect(top).toBeCloseTo(0)
      expect(right).toBeCloseTo(width)
      expect(bottom).toBeCloseTo(height)
      mouse('mouseup', window, [START[0] + 20, START[1] + 10])
      expect(contexts).toHaveLength(drawCount + 1)
    }, 60_000)

    it('draws the map again before its ground runs out', async () => {
      draw()
      const drawCount = contexts.length
      mouse('mousedown', svg(), START)
      await moveTo([START[0] + 40, START[1]])
      expect(contexts).toHaveLength(drawCount)
      await moveTo([START[0] + 80, START[1]])
      expect(contexts).toHaveLength(drawCount + 1)
      await moveTo([START[0] + 200, START[1]])
      expect(contexts).toHaveLength(drawCount + 1)
    })

    it('keeps drawing a map that turns as it moves', async () => {
      draw({ ...EUROPE, projection: 'orthographic' })
      const drawCount = contexts.length
      mouse('mousedown', svg(), START)
      await moveTo([START[0] + 10, START[1]])
      await moveTo([START[0] + 20, START[1]])
      expect(contexts).toHaveLength(drawCount + 2)
    })

    it('keeps the region clip while it moves', async () => {
      draw({ ...EUROPE, clip: 'FRA' })
      const clip = container.querySelector(PLANE)!.getAttribute('clip-path')
      mouse('mousedown', svg(), START)
      await moveTo([START[0] + 10, START[1]])
      expect(transformOf(PLANE)).toMatch(/^translate/)
      expect(container.querySelector(PLANE)!.getAttribute('clip-path')).toBe(clip)
    })

    it('sends an event once the map is drawn again at the end', async () => {
      draw()
      mouse('mousedown', svg(), START)
      await moveTo([START[0] + 10, START[1]])
      const eventCount = events.length
      const drawCount = contexts.length
      let drawnAtEvent = 0
      container.addEventListener(MAP_VIEW_EVENT, () => drawnAtEvent = contexts.length)
      mouse('mouseup', window, [START[0] + 10, START[1]])
      expect(events).toHaveLength(eventCount + 1)
      expect(events.at(-1)).toEqual({ ...getReaderView(container)!, source: 'reader' })
      expect(drawnAtEvent).toBe(drawCount + 1)
    })

    it('leaves a map drawn before the next frame where it was drawn', async () => {
      draw()
      mouse('mousedown', svg(), START)
      mouse('mousemove', window, [START[0] + 10, START[1]])
      draw()
      const drawnAt = transformOf(PLANE)
      await nextFrame()
      expect(transformOf(PLANE)).toBe(drawnAt)
      expect(transformOf(OVERLAY)).toBe('')
      mouse('mouseup', window, [START[0] + 10, START[1]])
    })

    it('keeps the texts placed on the plot where they are', async () => {
      const free = { kind: AnnotationKind.Free, text: 'Note', x: 100, y: 80 }
      const point = { kind: AnnotationKind.Point, target: '2.35,48.85', text: 'Paris' }
      draw({ ...EUROPE, annotations: [free, point] as ChartOptions['annotations'] })
      mouse('mousedown', svg(), START)
      await moveTo([START[0] + 10, START[1] + 5])
      const groups = [...container.querySelectorAll(`${OVERLAY} g[data-annotation-index]`)]
      const transforms = groups.map(group => [group.textContent, group.getAttribute('transform')])
      expect(transforms).toHaveLength(2)
      expect(Object.fromEntries(transforms)).toEqual({ Note: expect.stringMatching(/^translate\(-(10|9\.9+\d*),-(5|4\.9+\d*)/), Paris: null })
    })

    it('leaves nothing of the drag in the map drawn after a pinch', async () => {
      vi.stubGlobal('navigator', { ...navigator, maxTouchPoints: 5 })
      draw()
      const target = svg()
      const pinch = (type: string, reach: number) => {
        const event = new Event(type, { bubbles: true, cancelable: true })
        const fingers = [-reach, reach].map((shift, identifier) => ({ identifier, target, clientX: START[0] + shift, clientY: START[1] }))
        Object.assign(event, { touches: type === 'touchend' ? [] : fingers, changedTouches: fingers })
        target.dispatchEvent(event)
      }
      pinch('touchstart', 20)
      pinch('touchmove', 40)
      await nextFrame()
      pinch('touchend', 40)
      const outline = regionOutline('RUS')
      const { zoom } = getReaderView(container)!
      expect(zoom).toBeCloseTo(5)
      draw()
      expect(getReaderView(container)!.zoom).toBe(zoom)
      expect(outline).toBe(regionOutline('RUS'))
    })

    it('draws no more ground than usual while two fingers zoom', async () => {
      useTouchScreen()
      draw()
      const target = svg()
      touch('touchstart', twoFingers(target, START))
      touch('touchmove', twoFingers(target, START, 40))
      await nextFrame()
      const { projection, width, height } = latest()
      const extent = (projection as d3.GeoProjection).clipExtent()
      touch('touchend', twoFingers(target, START, 40), [])
      expect(extent).toEqual([[-OFF_SCREEN_PAD, -OFF_SCREEN_PAD], [width + OFF_SCREEN_PAD, height + OFF_SCREEN_PAD]])
    })

    it('hides the tooltip of a region that moves away', async () => {
      const options = { ...EUROPE, tooltips: true, layers: [{ kind: 'regions', props: {} }] }
      draw(options, { labels: ['FRA', 'DEU'], values: [1, 2] })
      container.querySelector('[data-region-id="FRA"]')!.dispatchEvent(new MouseEvent('mouseenter'))
      expect(document.querySelector('.bc-tooltip')).not.toBeNull()
      mouse('mousedown', svg(), START)
      await moveTo([START[0] + 10, START[1]])
      expect(document.querySelector('.bc-tooltip')).toBeNull()
    })
  })

  describe('drawn again during a gesture', () => {
    const PLACE_IN_PAGE: Point = [100, 50]
    const START: Point = [200, 150]
    const definition = astToDefinition(parse('chart map { projection = "mercator" center = "10,48" zoom = 4 interactive = true marker "A" { at = "0,0" } }'))

    const inPage = ([x, y]: Point): Point => [x + PLACE_IN_PAGE[0], y + PLACE_IN_PAGE[1]]

    beforeEach(() => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const isInChart = this.isConnected && container.contains(this)
        const [left, top] = isInChart ? PLACE_IN_PAGE : [0, 0]
        return new DOMRect(left, top, 0, 0)
      })
      renderChart(container, definition)
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('a drag goes on over the new map', async () => {
      const place = placeAt(latest(), START)
      mouse('mousedown', svg(), inPage(START))
      mouse('mousemove', window, inPage([180, 140]))
      await nextFrame()
      renderChart(container, definition)
      mouse('mousemove', window, inPage([120, 100]))
      await nextFrame()
      mouse('mouseup', window, inPage([120, 100]))
      expectAt(latest(), place, [120, 100])
    })

    it.each(['[data-region-id="FRA"]', 'svg.bc-map'])('two fingers put on %s keep moving the new map', async (selector) => {
      useTouchScreen()
      const place = placeAt(latest(), START)
      const touched = container.querySelector(selector)!
      touch('touchstart', twoFingers(touched, inPage(START)))
      touch('touchmove', twoFingers(touched, inPage([180, 140])))
      await nextFrame()
      renderChart(container, definition)
      touch('touchmove', twoFingers(touched, inPage([120, 100])))
      await nextFrame()
      expectAt(latest(), place, [120, 100])
      expect(container.querySelectorAll('[data-region-id="DEU"]')).toHaveLength(1)
      touch('touchend', twoFingers(touched, inPage([120, 100])), [])
      expect(touched.isConnected).toBe(false)
    })

    it('a drag stops moving anything once another chart type replaces the map', () => {
      mouse('mousedown', svg(), inPage(START))
      renderChart(container, astToDefinition(parse('chart bar-vertical { data { "A" = 1 } }')))
      mouse('mousemove', window, inPage([120, 100]))
      mouse('mouseup', window, inPage([120, 100]))
      expect(events).toHaveLength(0)
    })
  })

  describe('page scroll', () => {
    const hint = () => container.querySelector('.bc-map__hint')

    it('wheel does not hijack page scroll: a hint appears for 1.5 s', () => {
      draw()
      vi.useFakeTimers()
      const event = wheel([200, 150], {})
      expect(event.defaultPrevented).toBe(false)
      expect(events).toHaveLength(0)
      expect(hint()!.textContent).toBe(HINT)
      vi.advanceTimersByTime(1400)
      wheel([200, 150], {})
      expect(container.querySelectorAll('.bc-map__hint')).toHaveLength(1)
      vi.advanceTimersByTime(1400)
      expect(hint()).not.toBeNull()
      vi.advanceTimersByTime(100)
      expect(hint()).toBeNull()
    })

    describe('under one finger', () => {
      const swipe = (target: Element) => {
        touch('touchstart', [finger(0, target, [200, 250])])
        const move = touch('touchmove', [finger(0, target, [200, 150])])
        return { move, lift: () => touch('touchend', [finger(0, target, [200, 150])], []) }
      }

      beforeEach(useTouchScreen)

      it('leaves the scroll to the page, and shows a hint for 1.5 s', () => {
        draw()
        vi.useFakeTimers()
        for (let count = 0; count < 2; count += 1) {
          const { move, lift } = swipe(svg())
          lift()
          expect(move.defaultPrevented).toBe(false)
          expect(events).toHaveLength(0)
          expect(hint()?.textContent).toBe(TOUCH_HINT)
          vi.advanceTimersByTime(1500)
          expect(hint()).toBeNull()
        }
      })

      it('scrolls the page over a focused map too', () => {
        draw()
        svg().focus()
        expect(swipe(svg()).move.defaultPrevented).toBe(false)
        expect(events).toHaveLength(0)
      })

      it('replaces the hint about the wheel', () => {
        draw()
        wheel([200, 150], {})
        swipe(svg())
        expect(container.querySelectorAll('.bc-map__hint')).toHaveLength(1)
        expect(hint()?.textContent).toBe(TOUCH_HINT)
      })

      it('a tap shows no hint', () => {
        draw()
        touch('touchstart', [finger(0, svg(), [200, 150])])
        touch('touchend', [finger(0, svg(), [200, 150])], [])
        expect(hint()).toBeNull()
      })

      it('shows no hint for the finger left after two have moved the map', () => {
        draw()
        const [first, second] = twoFingers(svg(), [200, 150])
        touch('touchstart', [first])
        touch('touchstart', [second], [first, second])
        touch('touchmove', twoFingers(svg(), [220, 150]))
        touch('touchend', [second], [first])
        touch('touchmove', [finger(0, svg(), [150, 150])])
        expect(hint()).toBeNull()
      })

      it('nor after both were put down at once', () => {
        draw()
        const [first, second] = twoFingers(svg(), [200, 150])
        touch('touchstart', [first, second])
        touch('touchmove', twoFingers(svg(), [220, 150]))
        touch('touchend', [second], [first])
        touch('touchmove', [finger(0, svg(), [150, 150])])
        expect(hint()).toBeNull()
      })

      it('shows the hint again after the browser has taken a swipe over', () => {
        draw()
        touch('touchstart', [finger(0, svg(), [200, 250])])
        touch('touchcancel', [finger(0, svg(), [200, 250])], [])
        expect(hint()).toBeNull()
        swipe(svg())
        expect(hint()?.textContent).toBe(TOUCH_HINT)
      })

      it('the browser may scroll the page, but not zoom it', () => {
        for (const css of [CHART_SCSS, CHART_CSS]) {
          expect(css).toMatch(/\.bc-map--interactive\s*\{[^}]*touch-action: pan-x pan-y;/)
        }
      })
    })

    it('the hint is written on a background, in light and dark', () => {
      draw()
      wheel([200, 150], {})
      const background = hint()!.querySelector('rect')
      expect(background).not.toBeNull()
      const text = hint()!.querySelector('text')!
      const read = (name: string) => Number(background!.getAttribute(name))
      const { width } = labelSize(HINT, 14)
      expect(background!.getAttribute('fill')).toBe('var(--bc-map-legend-background, #fff)')
      expect(background!.nextElementSibling).toBe(text)
      expect(read('width')).toBeGreaterThan(width)
      expect(read('x') + read('width') / 2).toBeCloseTo(Number(text.getAttribute('x')))
      expect(read('y') + read('height') / 2).toBeCloseTo(Number(text.getAttribute('y')))
      for (const css of [CHART_SCSS, CHART_CSS]) {
        expect(css).toMatch(/\[data-bs-theme="dark"\] \.bc-map[^{]*\{[^}]*--bc-map-legend-background: #\w+/)
      }
    })

    it.each([{ ctrlKey: true }, { metaKey: true }])('wheel zooms with %o', (modifier) => {
      draw()
      expect(wheel([200, 150], modifier).defaultPrevented).toBe(true)
      expect(events).toHaveLength(1)
      expect(hint()).toBeNull()
    })

    it('wheel zooms a focused map', () => {
      draw()
      svg().focus()
      expect(wheel([200, 150], {}).defaultPrevented).toBe(true)
      expect(events).toHaveLength(1)
      expect(hint()).toBeNull()
    })

    it('one notch of the wheel is at most one zoom level', () => {
      draw()
      wheel([200, 150], { ctrlKey: true, deltaY: -240 })
      expect(events[0].zoom).toBeCloseTo(5)
    })
  })

  describe('keyboard', () => {
    it.each<[string, Point]>([
      ['ArrowRight', [0.65, 0.5]],
      ['ArrowLeft', [0.35, 0.5]],
      ['ArrowDown', [0.5, 0.65]],
      ['ArrowUp', [0.5, 0.35]],
    ])('%s pans by 15%% of the plot', async (key, [shareX, shareY]) => {
      const { width, height } = draw()
      const place = placeAt(latest(), [width * shareX, height * shareY])
      svg().focus()
      expect(press(key).defaultPrevented).toBe(true)
      await nextFrame()
      expectAt(latest(), place, [width / 2, height / 2])
    })

    it('+ and - zoom, 0 resets', async () => {
      draw()
      svg().focus()
      press('+')
      press('=')
      expect(events.at(-1)!.zoom).toBeCloseTo(6)
      press('-')
      expect(events.at(-1)!.zoom).toBeCloseTo(5)
      press('0')
      expect(events.at(-1)).toMatchObject({ source: 'reset' })
      await nextFrame()
      expect(viewOf(latest()).zoom).toBeCloseTo(4)
      expect(document.activeElement).toBe(svg())
    })

    it('keeps listening when the redraw replaces the focused legend item', async () => {
      draw({ ...EUROPE, layers: [{ kind: 'regions', props: {} }] }, { labels: ['FRA', 'DEU'], values: [1, 2] })
      container.querySelector<SVGGElement>('.bc-map__legend__item')!.focus()
      press('+')
      await nextFrame()
      expect(document.activeElement).toBe(svg())
      press('+')
      expect(events.at(-1)!.zoom).toBeCloseTo(6)
    })

    it('leaves the shortcuts of the browser and the other keys alone', () => {
      draw()
      svg().focus()
      const shortcuts = [press('+', { ctrlKey: true }), press('0', { metaKey: true }), press('ArrowLeft', { altKey: true }), press('a')]
      expect(shortcuts.some(event => event.defaultPrevented)).toBe(false)
      expect(events).toHaveLength(0)
    })
  })

  describe('limits', () => {
    it('zoom is clamped to 0..18', () => {
      draw()
      for (let step = 0; step < 20; step += 1) {
        click('zoom-in')
      }
      expect(events.at(-1)!.zoom).toBe(18)
      for (let step = 0; step < 25; step += 1) {
        click('zoom-out')
      }
      expect(events.at(-1)!.zoom).toBe(0)
    })

    it('zoom is clamped to at most 3 levels out from the fitted view', () => {
      const fitted = viewOf(draw({ ...EUROPE, center: undefined, zoom: undefined, fit: 'BEL' })).zoom
      expect(fitted).toBeGreaterThan(4)
      for (let step = 0; step < 6; step += 1) {
        click('zoom-out')
      }
      expect(events.at(-1)!.zoom).toBeCloseTo(fitted - 3)
    })

    it('the fitted view does not depend on the zoom the author set', () => {
      const fitted = viewOf(draw({ ...EUROPE, center: undefined, zoom: undefined, fit: 'BEL' })).zoom
      draw({ ...EUROPE, center: undefined, zoom: '10', fit: 'BEL' })
      for (let step = 0; step < 12; step += 1) {
        click('zoom-out')
      }
      expect(events.at(-1)!.zoom).toBeCloseTo(fitted - 3)
    })

    it('a zoom the author set beyond the limits is within reach', () => {
      draw({ ...EUROPE, zoom: '19' })
      click('zoom-out')
      click('zoom-in')
      click('zoom-in')
      expect(events.map(event => Math.round(event.zoom))).toEqual([18, 19])
    })

    it('setReaderView is clamped too', async () => {
      draw()
      setReaderView(container, { center: [2, 48], zoom: 40 })
      expect(getReaderView(container)).toEqual({ center: [2, 48], zoom: 18 })
      await nextFrame()
      expect(viewOf(latest()).zoom).toBeCloseTo(18)
    })

    it.each<[string, Point, number]>([
      ['longitude', [Number.NaN, 48], 5],
      ['latitude', [2, Number.POSITIVE_INFINITY], 5],
      ['zoom', [2, 48], Number.NaN],
    ])('setReaderView ignores a %s that is not finite', async (_, center, zoom) => {
      draw()
      click('zoom-in')
      await nextFrame()
      const view = getReaderView(container)
      setReaderView(container, { center, zoom })
      await nextFrame()
      expect(getReaderView(container)).toEqual(view)
      expect(events).toHaveLength(1)
      expect(regionOutline('FRA')).not.toContain('NaN')
    })
  })

  describe('while the basemap loads', () => {
    beforeEach(() => {
      clearAssets()
      render(container, NO_DATA, EUROPE)
    })

    async function settle(): Promise<void> {
      await settleAssets(container)
      await nextFrame()
    }

    it('setReaderView applies to the first draw, within the limits', async () => {
      setReaderView(container, { center: [2, 48], zoom: 40 })
      await settle()
      expect(getReaderView(container)).toEqual({ center: [2, 48], zoom: 18 })
      expect(viewOf(latest()).zoom).toBeCloseTo(18)
    })

    it('setReaderView can be undone', async () => {
      setReaderView(container, { center: [2, 48], zoom: 7 })
      setReaderView(container, undefined)
      await settle()
      expect(getReaderView(container)).toBeUndefined()
      expect(viewOf(latest()).zoom).toBeCloseTo(4)
    })

    it('setReaderView ignores a view that is not finite', async () => {
      setReaderView(container, { center: [2, 48], zoom: Number.NaN })
      await settle()
      expect(getReaderView(container)).toBeUndefined()
    })
  })

  describe('re-render', () => {
    it('keeps the reader view (resize, theme change)', async () => {
      const definition = astToDefinition(parse('chart map { projection = "mercator" center = "10,48" zoom = 4 interactive = true marker "A" { at = "0,0" } }'))
      renderChart(container, definition)
      click('zoom-in')
      await nextFrame()
      const view = getReaderView(container)
      renderChart(container, definition, { theme: 'dark' })
      expect(getReaderView(container)).toEqual(view)
      expect(viewOf(latest()).zoom).toBeCloseTo(5)
      click('reset')
      expect(viewOf(latest()).zoom).toBeCloseTo(4)
    })

    it('a scene change clears the reader view', async () => {
      const source = 'chart map { projection = "mercator" center = "10,48" zoom = 4 interactive = true marker "A" { at = "0,0" } scene "Same view" { title = "Again" } }'
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      click('zoom-in')
      await nextFrame()
      renderChart(container, definition, { sceneIndex: 0, transition: true })
      expect(getReaderView(container)).toBeUndefined()
      expect(viewOf(latest()).zoom).toBeCloseTo(4)
    })

    it('a scene shown without a transition clears the reader view', async () => {
      const source = 'chart map { projection = "mercator" center = "10,48" zoom = 4 interactive = true scene "One" { title = "One" } scene "Two" { title = "Two" } }'
      const definition = astToDefinition(parse(source))
      renderChart(container, definition)
      for (const sceneIndex of [0, 1]) {
        click('zoom-in')
        await nextFrame()
        expect(getReaderView(container)).toBeDefined()
        renderChart(container, definition, { sceneIndex })
        expect(getReaderView(container)).toBeUndefined()
        expect(viewOf(latest()).zoom).toBeCloseTo(4)
      }
    })

    it('another chart type leaves no reader view behind', async () => {
      draw()
      click('zoom-in')
      await nextFrame()
      renderChart(container, astToDefinition(parse('chart bar-vertical { data { "A" = 1 } }')))
      expect(svg()).toBeNull()
      expect(getReaderView(container)).toBeUndefined()
      const eventCount = events.length
      setReaderView(container, { center: [2, 48], zoom: 7 })
      expect(events).toHaveLength(eventCount)
      draw()
      expect(getReaderView(container)).toBeUndefined()
    })

    it('a change of the authored view clears the reader view', async () => {
      draw()
      click('zoom-in')
      await nextFrame()
      draw({ ...EUROPE, zoom: '7' })
      expect(getReaderView(container)).toBeUndefined()
      expect(viewOf(latest()).zoom).toBeCloseTo(7)
    })

    describe('framed on the data', () => {
      const ON_DATA: ChartOptions = { ...EUROPE, center: undefined, zoom: undefined, crop: 'data', layers: [{ kind: 'regions', props: {} }] }

      beforeEach(async () => {
        draw(ON_DATA, { labels: ['FRA', 'DEU'], values: [1, 2] })
        click('zoom-in')
        await nextFrame()
      })

      it('new regions clear the reader view', () => {
        const { center } = viewOf(draw(ON_DATA, { labels: ['BRA', 'ARG'], values: [1, 2] }))
        expect(getReaderView(container)).toBeUndefined()
        expect(center[1]).toBeLessThan(0)
      })

      it('new values keep the reader view', () => {
        const view = getReaderView(container)
        draw(ON_DATA, { labels: ['DEU', 'FRA'], values: [3, 4] })
        expect(view).toBeDefined()
        expect(getReaderView(container)).toEqual(view)
      })
    })

    it.each(['mercator', 'orthographic'])('stays clipped once the region is out of sight (%s)', async (projection) => {
      draw({ ...EUROPE, projection, clip: 'FRA' })
      setReaderView(container, { center: [150, -30], zoom: 4 })
      await nextFrame()
      const clip = container.querySelector('.bc-map__plane')!.getAttribute('clip-path')!
      const outline = container.querySelector(`clipPath[id="${clip.slice('url(#'.length, -1)}"] path`)!
      expect(outline.getAttribute('d')).toBe('')
      expect(container.querySelector('.bc-map__notice')).toBeNull()
    })

    it('a move still waiting for its frame does not redraw a map rendered since', async () => {
      draw()
      click('zoom-in')
      draw({ ...EUROPE, zoom: '7' })
      const drawCount = contexts.length
      await nextFrame()
      expect(contexts).toHaveLength(drawCount)
    })

    it('a move still waiting for its frame does not stop the transition to the next scene', async () => {
      draw()
      click('zoom-in')
      const transition = getSceneTransition(container)
      transition.run(() => draw({ ...EUROPE, zoom: '7' }, NO_DATA, true), { duration: 5000 })
      expect(transition.state).toBe('animating')
      await nextFrame()
      expect(transition.state).toBe('animating')
      transition.interrupt()
    })

    it('draws once when assets arrive after several moves', async () => {
      let arrive = () => {}
      const arrival = new Promise<void>(resolve => arrive = resolve)
      let isReady = false
      registerMapLayer('test-late', (ctx) => {
        if (!isReady) {
          needAsset(ctx.container, arrival)
        }
      }, 6)
      draw({ ...EUROPE, layers: [{ kind: 'test-late', props: {} }] })
      for (let step = 0; step < 3; step += 1) {
        click('zoom-in')
        await nextFrame()
      }
      const drawCount = contexts.length
      isReady = true
      arrive()
      await settleAssets(container)
      await nextFrame()
      expect(contexts).toHaveLength(drawCount + 1)
    })
  })

  describe('exports', () => {
    const SOURCE = 'chart map { projection = "mercator" center = "10,48" zoom = 4 interactive = true marker "A" { at = "0,0" } }'

    /** Ids are drawn from a counter shared by the page. */
    const withoutIds = (markup: string) => markup.replace(/bc-clip-\d+/g, 'bc-clip')

    it('exports ignore the reader view', async () => {
      const handle = await renderSource(SOURCE)
      const before = await handle.toSvg()
      handle.mount(container)
      click('zoom-in')
      await nextFrame()
      expect(getReaderView(container)).toBeDefined()
      const after = await handle.toSvg()
      expect(withoutIds(after)).toBe(withoutIds(before))
    })

    it('exports have no controls', async () => {
      const handle = await renderSource(SOURCE)
      expect(await handle.toSvg()).not.toContain('bc-map__controls')
      expect(await handle.toHtml()).not.toContain('bc-map__controls')
      expect(await handle.toHtml()).not.toContain('tabindex')
    })

    it('a map drawn as a picture has no controls', () => {
      container.dataset.bcStatic = ''
      renderChart(container, astToDefinition(parse(SOURCE)))
      expect(container.querySelector('.bc-map__controls')).toBeNull()
    })

    it('a live map without a frame keeps its controls, unlike its export', async () => {
      const handle = await renderSource(SOURCE, { frame: false })
      handle.mount(container)
      expect(container.querySelector('.bc-frame')).toBeNull()
      expect(container.querySelector('.bc-map__controls')).not.toBeNull()
      expect(await handle.toSvg()).not.toContain('bc-map__controls')
    })
  })

  describe('without a rotation', () => {
    const FLAT: [string, ChartOptions][] = [
      ['albers-usa', { basemap: 'us-states', projection: 'albers-usa', interactive: true }],
      ['tilted albers-usa', { basemap: 'us-states', projection: 'albers-usa', tilt: '40', interactive: true }],
      ['a planar basemap', { basemap: 'us-states-hex', interactive: true }],
    ]

    /** Where a point of the authored map shows up. */
    function shown(point: Point): Point {
      const transform = container.querySelector('.bc-map__plane')!.getAttribute('transform')!
      const [x, y, scale] = transform.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number)
      return [x + scale * point[0], y + scale * point[1]]
    }

    const AUSTIN: Point = [-97.7, 30.3]
    const MARKER = { kind: 'marker', target: 'Austin', props: { at: AUSTIN.join(',') } }

    const authoredZoom = () => zoomOf(latest().projection)

    function translation(selector: string): Point {
      const transform = container.querySelector(selector)!.getAttribute('transform')!
      const [x, y] = transform.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number)
      return [x, y]
    }

    /** Scale an element is drawn at, from the groups around it. */
    function drawnScale(selector: string): number {
      let scale = 1
      let element = container.querySelector(selector)
      while (element && element !== svg()) {
        const factor = element.getAttribute('transform')?.match(/scale\(([^)]+)\)/)
        scale *= Number(factor?.[1] ?? 1)
        element = element.parentElement
      }
      return scale
    }

    beforeEach(async () => {
      await loadBasemap('us-states')
      await loadBasemap('us-states-hex')
    })

    it.each(FLAT)('zooms %s with a transform and leaves its geometry alone', async (_, options) => {
      const { width, height } = draw(options)
      const outline = regionOutline('48')
      const ground = container.querySelector('.bc-map__plane')!.getAttribute('transform')
      click('zoom-in')
      await nextFrame()
      expect(regionOutline('48')).toBe(outline)
      expect(container.querySelector('.bc-map__overlay')!.hasAttribute('transform')).toBe(false)
      expect(container.querySelector('.bc-map__plane')!.getAttribute('transform')).toMatch(/scale\(2\)/)
      expect(container.querySelector('.bc-map__plane')!.getAttribute('transform')).toContain(ground)
      const [x, y] = shown([width / 2, height / 2])
      expect(x).toBeCloseTo(width / 2)
      expect(y).toBeCloseTo(height / 2)
      expect(events[0].center.every(Number.isFinite)).toBe(true)
    })

    it.each(FLAT)('wheel and drag follow the pointer on %s', async (_, options) => {
      draw(options)
      const ground = container.querySelector('.bc-map__plane')!.getAttribute('transform')
      wheel([180, 130])
      await nextFrame()
      const [x, y] = shown([180, 130])
      expect(x).toBeCloseTo(180)
      expect(y).toBeCloseTo(130)
      await drag([180, 130], [220, 170])
      const [draggedX, draggedY] = shown([180, 130])
      expect(draggedX).toBeCloseTo(220)
      expect(draggedY).toBeCloseTo(170)
      click('reset')
      expect(container.querySelector('.bc-map__plane')!.getAttribute('transform')).toBe(ground)
    })

    it('the clip that keeps the map off the legend stays in place', async () => {
      const options = { ...FLAT[1][1], layers: [{ kind: 'regions', props: {} }] }
      const { width, height } = draw(options, { labels: ['Texas', 'Ohio'], values: [1, 2] })
      click('zoom-in')
      await nextFrame()
      const clipId = container.querySelector('.bc-map__overlay')!.getAttribute('clip-path')!.slice('url(#'.length, -1)
      const rect = container.querySelector(`clipPath[id="${clipId}"] rect`)!
      const read = (name: string) => Number(rect.getAttribute(name))
      expect(['x', 'y', 'width', 'height'].map(read)).toEqual([0, 0, width, height])
    })

    it('an inset does not zoom with the map', async () => {
      draw({ ...FLAT[0][1], layers: [{ kind: 'inset', props: {} }] })
      const frame = container.querySelector('.bc-map__inset__frame')!.outerHTML
      click('zoom-in')
      await nextFrame()
      expect(container.querySelectorAll('.bc-map__inset')).toHaveLength(1)
      expect(container.querySelector('.bc-map__inset__frame')!.outerHTML).toBe(frame)
      expect(drawnScale('.bc-map__inset__frame')).toBe(1)
    })

    it.each(FLAT.slice(0, 2))('a marker and its label keep their size and place on %s', async (_, options) => {
      const start = draw({ ...options, layers: [MARKER] }).project(AUSTIN)!
      for (let step = 0; step < 4; step += 1) {
        wheel(start, { ctrlKey: true, deltaY: -500 })
        await nextFrame()
      }
      expect(drawnScale('.bc-map__plane')).toBeCloseTo(16)
      expect(drawnScale('.bc-map__marker__body')).toBe(1)
      expect(drawnScale('.bc-map__marker-label text')).toBe(1)
      await drag([300, 200], [320, 180])
      const place = translation('.bc-map__marker')
      const [x, y] = shown(start)
      expect(place[0]).toBeCloseTo(x)
      expect(place[1]).toBeCloseTo(y)
      const label = container.querySelector('.bc-map__marker-label text')!
      expect(Math.abs(Number(label.getAttribute('x')) - x)).toBeLessThan(20)
      expect(Math.abs(Number(label.getAttribute('y')) - y)).toBeLessThan(20)
      click('reset')
      const restored = translation('.bc-map__marker')
      expect(restored[0]).toBeCloseTo(start[0])
      expect(restored[1]).toBeCloseTo(start[1])
    })

    it.each(FLAT.slice(0, 2))('the label of a marker takes the ink of the region under it as the map zooms in on %s', async (_, options) => {
      const layers = [{ kind: 'regions', props: {} }, MARKER]
      draw({ ...options, layers }, { labels: ['Texas', 'Ohio'], values: [1, 9] })
      setReaderView(container, { center: AUSTIN, zoom: authoredZoom() + 3 })
      await nextFrame()
      const label = container.querySelector('.bc-map__marker-label text')!
      const texas = container.querySelector('path[data-region-id="48"]')!
      expect(label.getAttribute('stroke')).toBe(texas.getAttribute('fill'))
    })

    it('two fingers zoom around the place between them', async () => {
      useTouchScreen()
      const start = draw({ ...FLAT[0][1], layers: [MARKER] }).project(AUSTIN)!
      const target = svg()
      touch('touchstart', twoFingers(target, start, 20))
      touch('touchmove', twoFingers(target, start, 40))
      await nextFrame()
      touch('touchend', twoFingers(target, start, 40), [])
      expect(drawnScale('.bc-map__plane')).toBeCloseTo(2)
      expect(drawnScale('.bc-map__marker__body')).toBe(1)
      const place = translation('.bc-map__marker')
      expect(place[0]).toBeCloseTo(start[0])
      expect(place[1]).toBeCloseTo(start[1])
    })

    it('symbols keep their size, and part as the map zooms in', async () => {
      const layer = { kind: 'symbols', props: { at: 'lonlat', lon: 'Lon', lat: 'Lat', size: 'Size', cluster: '20' } }
      const data: ChartData = {
        labels: ['Austin', 'San Antonio'],
        values: [],
        series: [{ name: 'Lon', values: [-97.7, -98.5] }, { name: 'Lat', values: [30.3, 29.4] }, { name: 'Size', values: [1, 1] }],
      }
      const symbols = () => container.querySelectorAll('.bc-map__symbol')
      draw({ ...FLAT[0][1], layers: [layer] }, data)
      expect(symbols()).toHaveLength(1)
      setReaderView(container, { center: AUSTIN, zoom: authoredZoom() + 4 })
      await nextFrame()
      expect(symbols()).toHaveLength(2)
      expect(drawnScale('.bc-map__symbol__shape')).toBe(1)
    })

    it('region labels that no longer fit leave their region as the map zooms out', async () => {
      const options = { ...FLAT[0][1], layers: [{ kind: 'regions', props: { labels: 'name' } }] }
      draw(options, { labels: ['Texas', 'Ohio'], values: [1, 2] })
      const labels = () => [...container.querySelectorAll('.bc-map__region-labels text')].map(text => text.textContent)
      const lineCount = () => container.querySelectorAll('.bc-map__region-labels line').length
      expect(labels()).toEqual(expect.arrayContaining(['Texas', 'Montana']))
      expect(lineCount()).toBe(0)
      click('zoom-out')
      click('zoom-out')
      await nextFrame()
      expect(labels()).toEqual(['Texas', 'Ohio'])
      expect(lineCount()).toBe(2)
    })

    it('the lines of region labels follow a drag, and wait for the end of a zoom', async () => {
      const options = { ...FLAT[0][1], layers: [{ kind: 'regions', props: { labels: 'both' } }] }
      draw(options, { labels: ['Texas', 'Ohio'], values: [1, 2] })
      const countOf = (tag: string) => container.querySelectorAll(`.bc-map__region-labels ${tag}`).length
      click('zoom-out')
      click('zoom-out')
      await nextFrame()
      expect(countOf('line')).toBe(2)
      mouse('mousedown', svg(), [200, 150])
      mouse('mousemove', window, [210, 150])
      await nextFrame()
      expect(countOf('line')).toBe(2)
      mouse('mouseup', window, [210, 150])
      expect(countOf('line')).toBe(2)
      wheel([200, 150], { ctrlKey: true, deltaY: 1 })
      await nextFrame()
      expect(countOf('text')).toBe(0)
      await vi.waitFor(() => expect(countOf('line')).toBe(2))
    })

    it('a zoom of a map without such labels ends without another draw', async () => {
      draw()
      wheel([200, 150])
      await nextFrame()
      const drawCount = contexts.length
      await new Promise(resolve => setTimeout(resolve, 300))
      expect(contexts).toHaveLength(drawCount)
    })

    it.each(FLAT.slice(0, 2))('region labels keep off the symbols as the map zooms in on %s', async (_, options) => {
      const layers = [{ kind: 'regions', props: { labels: 'name' } }, { kind: 'symbols', props: { size: 'Pop' } }]
      const data: ChartData = { labels: ['Texas', 'Ohio'], values: [30, 12], series: [{ name: 'Pop', values: [30, 12] }] }
      draw({ ...options, layers }, data)
      setReaderView(container, { center: AUSTIN, zoom: authoredZoom() + 2 })
      await nextFrame()
      const texts = [...container.querySelectorAll('.bc-map__region-labels text')]
      const label = texts.find(({ textContent }) => textContent === 'Texas')!
      const labelX = Number(label.getAttribute('x'))
      const labelY = Number(label.getAttribute('y'))
      const size = labelSize('Texas')
      const [x, y] = translation('.bc-map__symbol')
      const outline = container.querySelector('.bc-map__symbol__shape')!.getAttribute('d')!
      const radius = Number(outline.match(/[\d.]+/)![0])
      const isBeside = Math.abs(labelX - x) >= radius + size.width / 2
      const isAboveOrBelow = Math.abs(labelY - y) >= radius + size.height / 2
      expect(isBeside || isAboveOrBelow).toBe(true)
    })

    it('the code of a tile grows with its tile', async () => {
      draw({ ...FLAT[2][1], layers: [{ kind: 'regions', props: {} }] }, { labels: ['Texas'], values: [1] })
      click('zoom-in')
      await nextFrame()
      expect(drawnScale('.bc-map__tile-label')).toBe(2)
    })

    it('the keyboard reaches the markers in sight only', async () => {
      const boston = { kind: 'marker', target: 'Boston', props: { at: '-71.1,42.4' } }
      draw({ ...FLAT[0][1], layers: [MARKER, boston] })
      setReaderView(container, { center: AUSTIN, zoom: authoredZoom() + 3 })
      await nextFrame()
      const reachable = [...container.querySelectorAll('.bc-map__marker[tabindex]')].map(marker => marker.getAttribute('data-marker-id'))
      expect(reachable).toEqual(['Austin'])
    })
  })

  it('keeps the label of a place off the controls', () => {
    const { projection, width } = draw()
    const [lon, lat] = projection.invert!([width - 60, 30])!
    const marker = { kind: 'marker', target: 'A place with a long name', props: { at: `${lon},${lat}` } }
    draw({ ...EUROPE, layers: [marker] })
    const labels = d3.select(container).selectAll<SVGTextElement, unknown>('.bc-map__overlay text').nodes()
    const label = labels.find(({ textContent }) => textContent === 'A place with a long name')
    const isClear = !label || Number(label.getAttribute('x')) < width - 44 || Number(label.getAttribute('y')) > 110
    expect(isClear).toBe(true)
  })
})
