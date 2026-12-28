import * as d3 from 'd3'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { AnnotationKind, AnnotationLineStyle } from '../../../enums'
import { settleAssets } from '../../../render/assets'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { render as renderSource } from '../../../render/public-render'
import type { AnnotationConfig, ChartData, ChartOptions, LayerConfig, PointAnnotationConfig } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { viewExtent } from './inset'
import { setReaderView } from './interaction'
import { render } from './map'
import { zoomOf } from './projection'
import { importGeometry } from './upload'

type Props = LayerConfig['props']
type Point = [number, number]

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

const NO_DATA: ChartData = { labels: [], values: [] }
const MARGIN = 12
const PARIS: Point = [2.35, 48.85]
const BRASILIA: Point = [-47.9, -15.8]
const SYDNEY: Point = [151.2, -33.9]
const CLOSE_VIEW = { projection: 'mercator', center: PARIS.join(','), zoom: '5' }
const NOT_FINITE = /NaN|Infinity/

let lastContext: MapContext

describe('inset map', () => {
  let container: HTMLElement

  const q = (selector: string) => container.querySelector(selector)!
  const inset = () => container.querySelector('.bc-map__overlay g.bc-map__inset')
  const frame = () => q('.bc-map__inset rect.bc-map__inset__frame')
  const land = () => q('.bc-map__inset path.bc-map__inset__land')
  const extent = () => q('.bc-map__inset path.bc-map__inset__extent')
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''

  function setSize(width: number, height: number): void {
    const rect = { width, height } as DOMRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect)
  }

  function renderInset(props: Props = {}, options: ChartOptions = {}, others: LayerConfig[] = []): void {
    const layers = [{ kind: 'inset', props }, ...others]
    render(container, NO_DATA, { basemap: 'world-countries', frame: null, layers, ...options })
  }

  function frameBox(): Box {
    const [x, y, width, height] = ['x', 'y', 'width', 'height'].map(name => Number(frame().getAttribute(name)))
    return { left: x, right: x + width, top: y, bottom: y + height }
  }

  function pathBox(path: Element): Box {
    const pairs = path.getAttribute('d')!.match(/-?[\d.]+(?:e-?\d+)?,-?[\d.]+(?:e-?\d+)?/g)!
    const points = pairs.map(pair => pair.split(',').map(Number))
    const [shiftX, shiftY] = path.parentElement!.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
    const [left, right] = d3.extent(points, ([x]) => x + shiftX) as Point
    const [top, bottom] = d3.extent(points, ([, y]) => y + shiftY) as Point
    return { left, right, top, bottom }
  }

  const widthOf = ({ left, right }: Box) => right - left
  const heightOf = ({ top, bottom }: Box) => bottom - top

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    registerMapLayer('test-context', (ctx) => {
      lastContext = ctx
    }, 90, true)
    container = document.createElement('div')
    document.body.replaceChildren(container)
    setSize(800, 500)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ['bottom-right', 'right', 'bottom'],
    ['bottom-left', 'left', 'bottom'],
    ['top-right', 'right', 'top'],
    ['top-left', 'left', 'top'],
  ])('draws the inset in the requested corner at the requested size: %s', (position, side, edge) => {
    renderInset({ position, size: 25 })
    const box = frameBox()
    expect(widthOf(box)).toBe(200)
    expect(side === 'right' ? 800 - box.right : box.left).toBeCloseTo(MARGIN)
    expect(edge === 'bottom' ? 500 - box.bottom : box.top).toBeCloseTo(MARGIN)
  })

  it('defaults: world-countries, bottom-right, 25%, equal-earth', () => {
    renderInset()
    const markup = inset()!.outerHTML
    renderInset({ basemap: 'world-countries', position: 'bottom-right', size: 25, projection: 'equal-earth' })
    const withoutIds = (text: string) => text.replaceAll(/bc-clip-\d+/g, '')
    expect(withoutIds(inset()!.outerHTML)).toBe(withoutIds(markup))
    renderInset({ projection: 'mercator' })
    expect(withoutIds(inset()!.outerHTML)).not.toBe(withoutIds(markup))
  })

  it.each<Props>([{ position: 'middle' }, { size: 'huge' }, { size: -10 }, { size: 0 }, { projection: 'flat' }])('ignores the unusable value %o', (props) => {
    renderInset()
    const box = frameBox()
    const outline = land().getAttribute('d')
    renderInset(props)
    expect(frameBox()).toEqual(box)
    expect(land().getAttribute('d')).toBe(outline)
  })

  it('uses the surface color, a muted land and the first color of the chart', () => {
    renderInset({}, { ...CLOSE_VIEW, colors: ['#123456'] })
    expect(frame().getAttribute('fill')).toContain('--bc-map-halo')
    expect(frame().getAttribute('stroke-width')).toBe('1')
    expect(land().getAttribute('fill')).toContain('--bc-map-land')
    expect(extent().getAttribute('stroke')).toBe('#123456')
  })

  it('only draws the first visible inset', () => {
    renderInset({ visible: 'false' }, {}, [{ kind: 'inset', props: { size: 50 } }, { kind: 'inset', props: {} }])
    expect(container.querySelectorAll('.bc-map__inset')).toHaveLength(1)
    expect(widthOf(frameBox())).toBe(400)
  })

  it('stands above the other layers and is clipped to its frame', () => {
    renderInset({}, {}, [{ kind: 'marker', target: 'A', props: { at: '0,0' } }])
    expect(q('.bc-map__overlay').lastElementChild).toBe(inset())
    const clipId = land().closest('[clip-path]')!.getAttribute('clip-path')!.slice('url('.length, -1)
    const clipWidth = Number(q(`${clipId} rect`).getAttribute('width'))
    expect(clipWidth).toBeLessThanOrEqual(200)
  })

  it('leaves out the regions the emphasis and the tooltips look for', () => {
    renderInset()
    expect(inset()!.querySelector('.bc-map__region, [data-emphasis-id]')).toBeNull()
  })

  it('the extent rectangle covers the main view', () => {
    renderInset({}, CLOSE_VIEW)
    const closeBox = pathBox(extent())
    renderInset({}, { fit: 'FRA' })
    const { left, right, top, bottom } = pathBox(extent())
    const { left: landLeft, right: landRight, top: landTop, bottom: landBottom } = pathBox(land())
    expect(widthOf(closeBox)).toBeLessThan(right - left)
    // Where the same projection, framing the same land, puts both countries.
    const overview = d3.geoEqualEarth()
    const world = lastContext.basemap!.features
    const collection = { type: 'FeatureCollection' as const, features: world }
    overview.fitExtent([[landLeft, landTop], [landRight, landBottom]], collection)
    const [parisX, parisY] = overview(d3.geoCentroid(world.find(({ properties }) => properties.id === 'FRA')!))!
    const [, brazilY] = overview(d3.geoCentroid(world.find(({ properties }) => properties.id === 'BRA')!))!
    expect(parisX).toBeGreaterThan(left)
    expect(parisX).toBeLessThan(right)
    expect(parisY).toBeGreaterThan(top)
    expect(parisY).toBeLessThan(bottom)
    expect(brazilY).toBeGreaterThan(bottom)
  })

  it.each(['0', '40'])('the extent follows the reader on a map that cannot be turned (tilt %s)', async (tilt) => {
    vi.stubGlobal('requestAnimationFrame', (draw: () => void) => draw())
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    await loadBasemap('us-states')
    const view: ChartOptions = { basemap: 'us-states', projection: 'albers-usa', interactive: true, tilt }
    renderInset({ fit: 'USA', projection: 'mercator' }, view)
    const whole = pathBox(extent())
    const zoom = zoomOf(lastContext.projection)
    setReaderView(container, { center: [-82, 28], zoom: zoom + 2 })
    const close = pathBox(extent())
    expect(widthOf(close)).toBeLessThan(widthOf(whole) / 3)
    expect(widthOf(close)).toBeGreaterThan(widthOf(whole) / 6)
    const middleX = (close.left + close.right) / 2
    const middleY = (close.top + close.bottom) / 2
    expect(middleX).toBeGreaterThan((whole.left + whole.right) / 2)
    expect(middleY).toBeGreaterThan((whole.top + whole.bottom) / 2)
    setReaderView(container, { center: [-82, 28], zoom: zoom + 10 })
    const tiny = pathBox(extent())
    expect(widthOf(tiny)).toBeCloseTo(6)
    expect(Math.abs((tiny.left + tiny.right) / 2 - middleX)).toBeLessThan(3)
  })

  it('a very small extent is drawn as a 6 px marker so it stays visible', () => {
    for (const zoom of ['10', '20']) {
      renderInset({}, { ...CLOSE_VIEW, zoom })
      const box = pathBox(extent())
      expect(widthOf(box), zoom).toBeCloseTo(6)
      expect(heightOf(box), zoom).toBeCloseTo(6)
    }
  })

  it('a very small extent on the antimeridian is one marker too', () => {
    renderInset({}, { ...CLOSE_VIEW, center: '180,-17', zoom: '10' })
    expect(widthOf(pathBox(extent()))).toBeCloseTo(6)
  })

  it('uses its own basemap and projection, loaded on demand', async () => {
    await loadBasemap('nuts-2')
    renderInset({ basemap: 'continents', projection: 'natural-earth' }, { basemap: 'nuts-2' })
    expect(inset()).toBeNull()
    expect(container.querySelectorAll('.bc-map__region').length).toBeGreaterThan(200)
    expect(await settleAssets(container)).toBe(true)
    renderInset({ basemap: 'continents', projection: 'natural-earth' }, { basemap: 'nuts-2' })
    expect(inset()).not.toBeNull()
    expect(await settleAssets(container)).toBe(false)
  })

  it('draws a geometry uploaded with the chart', () => {
    const square = { type: 'Polygon', coordinates: [[[0, 40], [0, 50], [10, 50], [10, 40], [0, 40]]] }
    const { topojson } = importGeometry(JSON.stringify({ type: 'Feature', properties: { name: 'Zone' }, geometry: square }))
    const geometry = { kind: 'geometry', target: 'zone', props: { topojson } }
    renderInset({ basemap: 'geometry:zone' }, CLOSE_VIEW, [geometry])
    expect(land().getAttribute('d')).toMatch(/^M/)
    expect(notice()).toBe('')
  })

  it('orthographic insets rotate to the main centre', () => {
    renderInset({ projection: 'orthographic' }, { ...CLOSE_VIEW, center: SYDNEY.join(','), zoom: '4' })
    const { left, right, top, bottom } = frameBox()
    const box = pathBox(extent())
    expect((box.left + box.right) / 2).toBeCloseTo((left + right) / 2, 0)
    expect(Math.abs((box.top + box.bottom) / 2 - (top + bottom) / 2)).toBeLessThan(6)
    // The globe fits in the frame, whichever side it shows.
    const globe = pathBox(land())
    expect(globe.left).toBeGreaterThanOrEqual(left)
    expect(globe.right).toBeLessThanOrEqual(right)
  })

  it('fit frames the inset on a region', () => {
    renderInset({}, CLOSE_VIEW)
    const onWorld = pathBox(extent())
    renderInset({ fit: 'Germany' }, CLOSE_VIEW)
    const onGermany = pathBox(extent())
    expect(widthOf(onGermany)).toBeGreaterThan(widthOf(onWorld) * 4)
    expect(widthOf(frameBox())).toBe(200)
    expect(notice()).toBe('')
  })

  it('names an unknown fit region and shows the whole basemap', () => {
    renderInset()
    const outline = land().getAttribute('d')
    renderInset({ fit: 'Atlantis' })
    expect(notice()).toBe('Region "Atlantis" not found')
    expect(land().getAttribute('d')).toBe(outline)
  })

  it('falls back to its default projection when the requested one cannot draw the basemap', () => {
    renderInset({ fit: 'FRA' })
    const outline = land().getAttribute('d')
    renderInset({ fit: 'FRA', projection: 'albers-usa' })
    expect(land().getAttribute('d')).toBe(outline)
  })

  it('a failed inset basemap leaves the main map intact, with a notice', async () => {
    setAssetLoader(() => Promise.reject(new Error('404')))
    renderInset({ basemap: 'continents' })
    await settleAssets(container)
    renderInset({ basemap: 'continents' })
    expect(inset()).toBeNull()
    expect(container.querySelectorAll('.bc-map__region').length).toBeGreaterThan(170)
    expect(notice()).toBe('Could not load continents.json: 404')
    expect(await settleAssets(container)).toBe(false)
  })

  it('labels and markers avoid the inset', () => {
    renderInset()
    const { left, top, bottom } = frameBox()
    const beside = lastContext.projection.invert!([left - 12, (top + bottom) / 2])!
    const marker = { kind: 'marker', target: 'Beside', props: { at: beside.join(',') } }
    const label = () => q('.bc-map__marker-labels text[data-label-id="Beside"]')
    render(container, NO_DATA, { basemap: 'world-countries', frame: null, layers: [marker] })
    expect(label().getAttribute('text-anchor')).toBe('start')
    renderInset({}, {}, [marker])
    expect(label().getAttribute('text-anchor')).toBe('end')
    expect(Number(label().getAttribute('x'))).toBeLessThan(left)
  })

  describe('what it would cover', () => {
    const CORNERS = ['bottom-right', 'top-left', 'top-right', 'bottom-left']
    const VALUES: ChartData = { labels: ['FRA', 'DEU', 'ESP'], values: [1, 2, 3] }

    const numbersOf = (transform: string | null) => transform?.match(/-?[\d.]+/g)?.map(Number) ?? []
    const markerLabel = (name: string) => container.querySelector(`.bc-map__marker-labels text[data-label-id="${name}"]`)
    const marker = (name: string) => q(`.bc-map__marker[data-marker-id="${name}"]`)
    const markerPlace = (name: string) => marker(name).getAttribute('transform')
    const isHidden = (name: string) => marker(name).getAttribute('visibility') === 'hidden'
    const lonLatAt = (point: Point) => lastContext.projection.invert!(point)!.join(',')
    const annotationTexts = () => [...container.querySelectorAll('.bc-annotation-text')].map(text => text.textContent)

    function reachableMarkers(): (string | null)[] {
      const reachable = [...container.querySelectorAll('.bc-map__marker[tabindex]')]
      return reachable.map(marker => marker.getAttribute('data-marker-id'))
    }

    function legendBox(): Box {
      const background = q('.bc-map__legend__background')
      const [x, y, width, height] = ['x', 'y', 'width', 'height'].map(name => Number(background.getAttribute(name)))
      const [, shift = 0] = numbersOf(q('.bc-map__legend').getAttribute('transform'))
      return { left: x, right: x + width, top: y + shift, bottom: y + height + shift }
    }

    function intersect(a: Box, b: Box): boolean {
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    }

    function cornerOf({ left, top }: Box): string {
      const edge = top < 250 ? 'top' : 'bottom'
      const side = left < 400 ? 'left' : 'right'
      return `${edge}-${side}`
    }

    /** Coordinates of the middle of the inset, for each corner it may be in. */
    function placesUnderInsets(view: ChartOptions = CLOSE_VIEW): string[] {
      return CORNERS.map((position) => {
        renderInset({ position }, view)
        const { left, right, top, bottom } = frameBox()
        const middle: Point = [(left + right) / 2, (top + bottom) / 2]
        return lastContext.projection.invert!(middle)!.join(',')
      })
    }

    function annotate(target: string, props: Partial<PointAnnotationConfig> = {}): AnnotationConfig {
      return { kind: AnnotationKind.Point, target, text: `At ${target}`, ...props }
    }

    function mark(name: string, at: string): LayerConfig {
      return { kind: 'marker', target: name, props: { at } }
    }

    function renderWithLegend(position: string, layers: LayerConfig[], view: ChartOptions = {}): void {
      const legendPosition = position as ChartOptions['legendPosition']
      const regions = { kind: 'regions', props: {} }
      render(container, VALUES, { basemap: 'world-countries', frame: null, ...view, legendPosition, layers: [regions, ...layers] })
    }

    it.each(CORNERS)('leaves a corner to its legend: %s', (position) => {
      const inset = { kind: 'inset', props: { position } }
      renderWithLegend(position, [inset])
      expect(intersect(frameBox(), legendBox())).toBe(false)
      renderWithLegend(position, [inset, mark('Stray', 'nowhere')])
      expect(notice()).not.toBe('')
      expect(intersect(frameBox(), legendBox())).toBe(false)
    })

    it('goes to another corner rather than over a marker, which stays in place', () => {
      const pin = { kind: 'marker', target: 'Marseille', props: { at: '5.37,43.3', style: 'pin' } }
      const view = { projection: 'mercator', center: '0,46', zoom: '6' }
      render(container, NO_DATA, { basemap: 'world-countries', frame: null, ...view, layers: [pin] })
      const place = markerPlace('Marseille')
      const [x, y] = numbersOf(place)
      const pinBox = { left: x - 8, right: x + 8, top: y - 22, bottom: y }
      renderInset({ size: 45 }, view)
      expect(intersect(frameBox(), pinBox)).toBe(true)
      renderInset({ size: 45 }, view, [pin])
      expect(intersect(frameBox(), pinBox)).toBe(false)
      expect(markerPlace('Marseille')).toBe(place)
      expect(markerLabel('Marseille')).not.toBeNull()
    })

    it('goes to another corner rather than over an annotation or its text alone', () => {
      const [place] = placesUnderInsets()
      const [x, y] = lastContext.projection(place.split(',').map(Number) as Point)!
      const away = lastContext.projection.invert!([x - 200, y - 200])!.join(',')
      const annotations = [annotate(place), annotate(away, { textOffsetX: 200, textOffsetY: 200 })]
      for (const annotation of annotations) {
        renderInset({}, { ...CLOSE_VIEW, annotations: [annotation] })
        expect(cornerOf(frameBox())).not.toBe('bottom-right')
        expect(annotationTexts()).toHaveLength(1)
      }
    })

    it('goes to another corner rather than over the line of an annotation', () => {
      renderInset({}, CLOSE_VIEW)
      const { left, top } = frameBox()
      const crossing = annotate(lonLatAt([left + 110, top - 50]), { text: 'A', showArrow: true, textOffsetX: -150, textOffsetY: 130 })
      renderInset({}, { ...CLOSE_VIEW, annotations: [crossing] })
      expect(cornerOf(frameBox())).not.toBe('bottom-right')
      expect(annotationTexts()).toEqual(['A'])
    })

    it('goes to another corner rather than over the edge of a curved line', () => {
      renderInset({}, CLOSE_VIEW)
      const { left, top } = frameBox()
      const target = lonLatAt([left + 130, top - 176])
      const curve = { showArrow: true, lineStyle: AnnotationLineStyle.CurveLeft }
      const curved = annotate(target, { ...curve, text: 'A', textOffsetX: -200, textOffsetY: 200 })
      renderInset({}, { ...CLOSE_VIEW, annotations: [curved] })
      expect(cornerOf(frameBox())).not.toBe('bottom-right')
      expect(annotationTexts()).toEqual(['A'])
    })

    it('stays in its corner when a line only passes by', () => {
      renderInset({}, CLOSE_VIEW)
      const { left, top } = frameBox()
      const target = lonLatAt([left + 110, top - 80])
      const passing = annotate(target, { text: 'A', showArrow: true, textOffsetX: -160, textOffsetY: 90 })
      renderInset({}, { ...CLOSE_VIEW, annotations: [passing] })
      expect(cornerOf(frameBox())).toBe('bottom-right')
    })

    it('goes over a line rather than over a marker', () => {
      const [place] = placesUnderInsets()
      const { right, top } = frameBox()
      const line = { text: 'A', showArrow: true }
      const annotations = [
        annotate(lonLatAt([right + 28, 500 - top - 27]), { ...line, textOffsetX: -90, textOffsetY: 50 }),
        annotate(lonLatAt([800 - right - 28, 500 - top - 27]), { ...line, textOffsetX: 90, textOffsetY: 50 }),
        annotate(lonLatAt([right + 28, top + 27]), { ...line, textOffsetX: -90, textOffsetY: -50 }),
      ]
      renderInset({}, { ...CLOSE_VIEW, annotations }, [mark('M', place)])
      expect(cornerOf(frameBox())).not.toBe('bottom-right')
      expect(annotationTexts()).toHaveLength(3)
      expect(markerLabel('M')).not.toBeNull()
    })

    it('hides a marker with its name, and shows both once its middle is clear', () => {
      const [, ...others] = placesUnderInsets()
      renderInset({}, CLOSE_VIEW)
      const { left, top } = frameBox()
      const taken = others.map((at, index) => mark(`M${index}`, at))
      const edge = (x: number): LayerConfig => ({ kind: 'marker', target: 'Edge', props: { at: lonLatAt([x, top + 50]), style: 'pin' } })
      const [mostlyCovered, mostlyClear] = [edge(left + 2), edge(left - 2)]
      renderInset({}, CLOSE_VIEW, [...taken, mostlyCovered])
      expect(cornerOf(frameBox())).toBe('bottom-right')
      expect(isHidden('Edge')).toBe(true)
      expect(markerLabel('Edge')).toBeNull()
      renderInset({}, CLOSE_VIEW, [...taken, mostlyClear])
      expect(cornerOf(frameBox())).toBe('bottom-right')
      expect(isHidden('Edge')).toBe(false)
      expect(markerLabel('Edge')).not.toBeNull()
    })

    it.each(CORNERS)('a legend hides a marker with its name too: %s', (position) => {
      renderWithLegend(position, [], CLOSE_VIEW)
      const { left, right, top, bottom } = legendBox()
      const under = mark('Under', lonLatAt([(left + right) / 2, (top + bottom) / 2]))
      const clear = mark('Clear', lonLatAt([400, 250]))
      renderWithLegend(position, [under, clear], { ...CLOSE_VIEW, frame: {} })
      expect([isHidden('Under'), isHidden('Clear')]).toEqual([true, false])
      expect(markerLabel('Under')).toBeNull()
      expect(markerLabel('Clear')).not.toBeNull()
      expect(reachableMarkers()).toEqual(['Clear'])
    })

    it('a legend leaves out an annotation whose text or place is under it', () => {
      renderWithLegend('bottom-right', [], CLOSE_VIEW)
      const { left, top } = legendBox()
      const [under, away, middle] = [[left + 20, top + 20], [left - 80, top - 80], [400, 250]].map(point => lonLatAt(point as Point))
      const annotations = [
        annotate(under, { text: 'Place', textOffsetX: -100, textOffsetY: -100 }),
        annotate(away, { text: 'Text', showArrow: true, textOffsetX: 100, textOffsetY: 110 }),
        annotate(middle, { text: 'Clear' }),
      ]
      renderWithLegend('bottom-right', [], { ...CLOSE_VIEW, annotations })
      expect(annotationTexts()).toEqual(['Clear'])
    })

    it('stays in its corner when every other one is taken too, and leaves out what it covers', () => {
      const places = placesUnderInsets()
      const markers = places.map((at, index) => mark(`M${index}`, at))
      renderInset({}, CLOSE_VIEW, markers)
      expect(cornerOf(frameBox())).toBe('bottom-right')
      const isNamed = markers.map(({ target }) => markerLabel(target!) !== null)
      expect(isNamed).toEqual([false, true, true, true])
      renderInset({}, { ...CLOSE_VIEW, annotations: places.map(place => annotate(place)) })
      expect(cornerOf(frameBox())).toBe('bottom-right')
      expect(annotationTexts()).toHaveLength(3)
      expect(annotationTexts()).not.toContain(`At ${places[0]}`)
    })

    it('goes to another corner rather than over a free note, or leaves it out when there is none', () => {
      const places = [['86%', '86%'], ['14%', '14%'], ['86%', '14%'], ['14%', '86%']]
      const notes = places.map(([x, y], index): AnnotationConfig => ({ kind: AnnotationKind.Free, text: `Note ${index}`, x, y }))
      renderInset({}, { ...CLOSE_VIEW, annotations: notes.slice(0, 1) })
      expect(cornerOf(frameBox())).not.toBe('bottom-right')
      expect(annotationTexts()).toEqual(['Note 0'])
      renderInset({}, { ...CLOSE_VIEW, annotations: notes })
      expect(cornerOf(frameBox())).toBe('bottom-right')
      expect(annotationTexts()).toEqual(['Note 1', 'Note 2', 'Note 3'])
    })

    it('measures all the annotations at once', () => {
      const places = placesUnderInsets()
      const annotations = places.map(place => annotate(place))
      const setAttribute = vi.spyOn(Element.prototype, 'setAttribute')
      const drawings = [1, 4].map((count) => {
        setAttribute.mockClear()
        renderInset({}, { ...CLOSE_VIEW, annotations: annotations.slice(0, count) })
        return setAttribute.mock.calls.filter(([name]) => name === 'data-ctx-width').length
      })
      expect(drawings[1]).toBe(drawings[0])
    })

    it('a marker it covers is out of reach of the keyboard', () => {
      const markers = placesUnderInsets().map((at, index) => mark(`M${index}`, at))
      renderInset({}, { ...CLOSE_VIEW, frame: {} }, markers)
      expect(reachableMarkers()).toEqual(['M1', 'M2', 'M3'])
    })

    it('follows the reader on a map that cannot be turned: a marker is only left out while covered', async () => {
      vi.stubGlobal('requestAnimationFrame', (draw: () => void) => draw())
      await loadBasemap('us-states')
      const view: ChartOptions = { basemap: 'us-states', projection: 'albers-usa', interactive: true }
      const places = placesUnderInsets(view)
      const middle = lastContext.projection.invert!([400, 250])!.join(',')
      const markers = [...places.map((at, index) => mark(`M${index}`, at)), mark('Middle', middle)]
      renderInset({}, view, markers)
      expect(reachableMarkers()).toEqual(['M1', 'M2', 'M3', 'Middle'])
      const zoom = zoomOf(lastContext.projection)
      const [bottomRight, topLeft] = places.map(place => place.split(',').map(Number) as Point)
      setReaderView(container, { center: bottomRight, zoom })
      expect(reachableMarkers()).toEqual(['M0', 'Middle'])
      expect(markerLabel('M0')).not.toBeNull()
      setReaderView(container, { center: topLeft, zoom })
      vi.unstubAllGlobals()
      expect(reachableMarkers()).toEqual(['M1'])
      expect(markerLabel('Middle')).toBeNull()
    })

    it('never goes over the legend to make room for a marker', () => {
      const markers = placesUnderInsets().map((at, index) => mark(`M${index}`, at))
      renderWithLegend('bottom-right', [{ kind: 'inset', props: {} }, ...markers], CLOSE_VIEW)
      expect(intersect(frameBox(), legendBox())).toBe(false)
    })

    it('keeps its corner while the reader moves the map', () => {
      vi.stubGlobal('requestAnimationFrame', (draw: () => void) => draw())
      const [place] = placesUnderInsets()
      const options = { ...CLOSE_VIEW, interactive: true, annotations: [annotate(PARIS.join(','))] }
      renderInset({}, options)
      const box = frameBox()
      expect(annotationTexts()).toHaveLength(1)
      const [lon, lat] = place.split(',').map(Number)
      setReaderView(container, { center: [2 * PARIS[0] - lon, 2 * PARIS[1] - lat], zoom: 5 })
      vi.unstubAllGlobals()
      expect(frameBox()).toEqual(box)
      expect(annotationTexts()).toHaveLength(0)
    })

    it('the scale bar and the controls make room for it in its new corner', () => {
      const [bottomRightPlace, topLeftPlace] = placesUnderInsets()
      const markers = [mark('A', bottomRightPlace), mark('B', topLeftPlace)]
      renderInset({}, { ...CLOSE_VIEW, scaleBar: true, interactive: true }, markers)
      const box = frameBox()
      expect(cornerOf(box)).toBe('top-right')
      for (const name of ['scale-bar', 'controls']) {
        const [x, y] = numbersOf(q(`.bc-map__${name}`).getAttribute('transform'))
        expect(intersect(box, { left: x, right: x + 32, top: y, bottom: y + 20 }), name).toBe(false)
      }
    })
  })

  it('region labels leave the room of the inset', () => {
    const data = { labels: ['AUS'], values: [1] }
    const regions = { kind: 'regions', props: { labels: 'name' } }
    const view = { basemap: 'world-countries', frame: null, center: '110,0', zoom: '3', projection: 'mercator' }
    render(container, data, { ...view, layers: [regions] })
    expect(container.querySelector('.bc-map__region-labels [data-label-id="AUS"]')).not.toBeNull()
    render(container, data, { ...view, layers: [regions, { kind: 'inset', props: { size: 60 } }] })
    expect(container.querySelector('.bc-map__region-labels [data-label-id="AUS"]')).toBeNull()
  })

  it.each([[479, 25, 119.75], [320, 25, 96], [90, 25, 66]])('on a container %i px wide the inset shrinks to at least 96 px and stays', (width, size, expected) => {
    setSize(width, 400)
    renderInset({ size })
    expect(widthOf(frameBox())).toBeCloseTo(expected)
  })

  it('stays within a short plot', () => {
    setSize(800, 100)
    renderInset({ projection: 'orthographic', size: 50 })
    expect(frameBox().top).toBeGreaterThanOrEqual(MARGIN)
    expect(frameBox().bottom).toBeLessThanOrEqual(100 - MARGIN)
  })

  it.each([
    ['one message', 500, 'bottom-left', ['A']],
    ['two messages', 500, 'bottom-left', ['A', 'B']],
    ['a message on a short plot', 130, 'bottom-left', ['A']],
    ['messages up to a top corner', 130, 'top-left', ['A', 'B']],
  ])('stands above the notice: %s', (_, height, position, names) => {
    setSize(800, height)
    const strays = names.map(name => ({ kind: 'marker', target: name, props: { at: 'nowhere' } }))
    renderInset({ position, size: 50, projection: 'orthographic' }, {}, strays)
    expect(container.querySelectorAll('.bc-map__notice tspan')).toHaveLength(names.length)
    const noticeTop = Number(q('.bc-map__notice').getAttribute('y')) - 11
    expect(frameBox().bottom).toBeLessThanOrEqual(noticeTop)
    expect(frameBox().top).toBeGreaterThanOrEqual(MARGIN)
  })

  it('is not drawn on planar basemaps', async () => {
    await loadBasemap('us-states-hex')
    renderInset({}, { basemap: 'us-states-hex' })
    expect(inset()).toBeNull()
    expect(notice()).toBe('Insets need a geographic basemap')
    renderInset({ basemap: 'us-states-hex' })
    expect(inset()).toBeNull()
    expect(notice()).toBe('Insets need a geographic basemap')
  })

  it.each(['equal-earth', 'natural-earth', 'mercator', 'albers-usa', 'conic-conformal', 'orthographic'])('never writes NaN into the DOM (%s)', (projection) => {
    for (const view of [{}, { center: '180,-17', zoom: '3' }, { center: '0,90', zoom: '2' }, { zoom: '20' }]) {
      renderInset({}, { projection, ...view })
      expect(NOT_FINITE.test(container.innerHTML)).toBe(false)
      renderInset({ projection }, view)
      expect(NOT_FINITE.test(container.innerHTML)).toBe(false)
    }
  })

  it('is drawn in an SVG export, once its own basemap is loaded', async () => {
    const handle = await renderSource('chart map { inset { basemap = "continents" } marker "A" { at = "0,0" } }')
    const svg = await handle.toSvg()
    expect(svg).toContain('bc-map__inset__land')
    expect(svg).toContain('bc-map__inset__extent')
  })
})

describe('viewExtent', () => {
  const SIZE: Point = [800, 450]
  const WHOLE_WORLD = { type: 'Sphere' } as const

  function contains(projection: d3.GeoProjection, point: Point): boolean {
    return d3.geoContains(viewExtent(projection, SIZE), point)
  }

  it('is a closed ring that follows the edges of the plot', () => {
    const projection = d3.geoMercator().center(PARIS).scale(2000).translate([400, 225])
    const { coordinates: [ring] } = viewExtent(projection, SIZE)
    expect(ring.at(-1)).toEqual(ring[0])
    for (const point of ring) {
      const [x, y] = projection(point as Point)!
      const edgeDistance = Math.min(Math.abs(x), Math.abs(x - 800), Math.abs(y), Math.abs(y - 450))
      expect(edgeDistance).toBeLessThan(0.01)
    }
    expect(contains(projection, PARIS)).toBe(true)
    expect(contains(projection, BRASILIA)).toBe(false)
  })

  it('reaches farther north when the map is tilted', () => {
    const projection = d3.geoMercator().center(PARIS).scale(2000).translate([400, 225])
    const north = projection.invert!([400, -200])!
    const tilted = viewExtent(projection, SIZE, 60)
    expect(contains(projection, north)).toBe(false)
    expect(d3.geoContains(tilted, north)).toBe(true)
  })

  it.each([
    ['equal-earth', d3.geoEqualEarth()],
    ['natural-earth', d3.geoNaturalEarth1()],
    ['mercator', d3.geoMercator()],
  ])('is the whole world when all of it is in sight (%s)', (_, projection) => {
    projection.fitSize(SIZE, WHOLE_WORLD)
    for (const point of [PARIS, BRASILIA, SYDNEY]) {
      expect(contains(projection, point)).toBe(true)
    }
  })

  it('stops at the edge of the globe', () => {
    const projection = d3.geoOrthographic().rotate([0, -20]).fitSize(SIZE, WHOLE_WORLD)
    expect(contains(projection, PARIS)).toBe(true)
    expect(contains(projection, SYDNEY)).toBe(false)
  })

  it('surrounds the mainland on the composite US projection', () => {
    const projection = d3.geoAlbersUsa().scale(900).translate([400, 225])
    expect(contains(projection, [-98, 39])).toBe(true)
    expect(contains(projection, [-157, 21])).toBe(false)
    expect(contains(projection, PARIS)).toBe(false)
  })
})
