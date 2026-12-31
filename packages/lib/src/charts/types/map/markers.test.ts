import * as d3 from 'd3'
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
import { render } from './map'
import { listMarkerIcons, MARKER_ICONS } from './marker-icons'
import { markerData } from './markers'
import { goOffline, settleMap, stubTileServer } from './test-helpers'
import { TILE_STYLES } from './tiles/tile-style'
import { importGeometry } from './upload'

type Props = LayerConfig['props']
type Point = [number, number]

const NO_DATA: ChartData = { labels: [], values: [] }
const LABEL_FONT_PX = 12
const LABEL_HEIGHT = LABEL_FONT_PX * 1.2
/** How far a marker goes from its middle, and how far its middle is above its point. */
const ROOM: Record<string, [reach: number, rise: number]> = { dot: [6, 0], pin: [8, 11], icon: [13, 0] }
const TOWNS = [
  'Arcueil', 'Suresnes', 'Montreuil', 'Vincennes', 'Pantin',
  'Bagnolet', 'Clichy', 'Gentilly', 'Ivry', 'Nanterre',
  'Puteaux', 'Colombes', 'Bobigny', 'Drancy', 'Romainville',
  'Sceaux', 'Meudon', 'Issy', 'Vanves', 'Malakoff',
  'Montrouge', 'Cachan', 'Villejuif', 'Alfortville', 'Charenton',
]

let lastContext: MapContext

function marker(target: string, props: Props): LayerConfig {
  return { kind: 'marker', target, props }
}

describe('marker icons', () => {
  it('lists the icons, drawn in a 24 by 24 box', () => {
    const names = listMarkerIcons()
    expect(names).toHaveLength(24)
    expect(names).toEqual(expect.arrayContaining(['map-pin', 'train', 'graduation-cap', 'check']))
    for (const name of names) {
      const [, x, y] = MARKER_ICONS[name].match(/^M([\d.]+) ([\d.]+)/i)!
      expect(Number(x), name).toBeLessThanOrEqual(24)
      expect(Number(y), name).toBeLessThanOrEqual(24)
    }
  })
})

describe('markers layer', () => {
  let container: HTMLElement

  const q = (selector: string) => container.querySelector(selector)!
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const markers = () => all('.bc-map__overlay g.bc-map__marker')
  const markerNamed = (name: string) => q(`g.bc-map__marker[data-marker-id="${name}"]`)
  const labels = () => all('.bc-map__marker-label text')
  const label = (name: string) => q(`.bc-map__marker-label text[data-label-id="${name}"]`)
  const callouts = () => all('.bc-map__marker-label line.bc-map__callout')
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''

  function positionOf(element: Element): Point {
    const [x, y] = element.getAttribute('transform')!.match(/-?[\d.]+/g)!
    return [Number(x), Number(y)]
  }

  function labelBox(text: Element) {
    const width = measureTextWidth(text.textContent!, LABEL_FONT_PX, 600)
    const x = Number(text.getAttribute('x'))
    const y = Number(text.getAttribute('y'))
    const shift = { start: 0, middle: width / 2, end: width }[text.getAttribute('text-anchor')!]!
    return { left: x - shift, right: x - shift + width, top: y - LABEL_HEIGHT / 2, bottom: y + LABEL_HEIGHT / 2 }
  }

  function intersect(a: Element, b: Element): boolean {
    const [boxA, boxB] = [labelBox(a), labelBox(b)]
    return boxA.left < boxB.right && boxB.left < boxA.right && boxA.top < boxB.bottom && boxB.top < boxA.bottom
  }

  function markerBox(element: Element, reach: number, rise = 0) {
    const [x, y] = positionOf(element)
    const middle = y - rise
    return { left: x - reach, right: x + reach, top: middle - reach, bottom: middle + reach }
  }

  /** From the outer edge of the ring drawn around a dot. */
  function gapToRing(labelName: string, dotName: string): number {
    const { left, right, top, bottom } = labelBox(label(labelName))
    const [x, y] = positionOf(markerNamed(dotName))
    const circle = markerNamed(dotName).querySelector('circle')!
    const [scale] = circle.parentElement!.getAttribute('transform')!.match(/[\d.]+/)!
    const reach = Number(circle.getAttribute('r')) + Number(circle.getAttribute('stroke-width')) / 2
    const across = Math.max(left - x, 0, x - right)
    const down = Math.max(top - y, 0, y - bottom)
    return Math.hypot(across, down) - reach * Number(scale)
  }

  function covers({ left, right, top, bottom }: ReturnType<typeof markerBox>, [x, y]: Point): boolean {
    return x > left && x < right && y > top && y < bottom
  }

  function pointsAlong(line: Element): Point[] {
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(name => Number(line.getAttribute(name)))
    return Array.from({ length: 101 }, (_, index) => {
      const ratio = index / 100
      return [x1 + (x2 - x1) * ratio, y1 + (y2 - y1) * ratio]
    })
  }

  /** The labels and the markers each line runs over, those already around its start aside. */
  function crossings(markerReach: number, rise = 0): string[] {
    const texts = labels().map(text => ({ name: text.textContent, box: labelBox(text) }))
    const marks = markers().map(mark => ({ name: `marker ${mark.getAttribute('data-marker-id')}`, box: markerBox(mark, markerReach, rise) }))
    return callouts().flatMap((line) => {
      const points = pointsAlong(line)
      const crossedTexts = texts.filter(({ box }) => points.some(point => covers(box, point)))
      const otherMarks = marks.filter(({ box }) => !covers(box, points[0]))
      const crossedMarks = otherMarks.filter(({ box }) => points.some(point => covers(box, point)))
      const crossed = [...crossedTexts, ...crossedMarks]
      return crossed.map(({ name }) => `${line.getAttribute('data-label-id')} crosses ${name}`)
    })
  }

  function renderMarkers(layers: LayerConfig[], options: ChartOptions = {}, data = NO_DATA): void {
    render(container, data, { basemap: 'world-countries', layers, ...options })
  }

  /** Coordinates of a point a few pixels away from another. */
  function lonLatBeside(lonLat: Point, dx: number, dy = 0): string {
    const [x, y] = lastContext.projection(lonLat)!
    return lastContext.projection.invert!([x + dx, y + dy])!.join(',')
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

  describe('shapes', () => {
    it('draws a dot, a pin, an icon and a text-only marker at their coordinates', () => {
      const places: Record<string, Point> = { dot: [2, 48], pin: [30, 10], icon: [-60, -10], text: [100, 60] }
      const layers = Object.entries(places).map(([style, at]) => marker(style, { style, at: at.join(','), icon: 'train' }))
      renderMarkers(layers)
      for (const [style, at] of Object.entries(places)) {
        const [x, y] = lastContext.project(at)!
        const [markerX, markerY] = positionOf(markerNamed(style))
        expect(markerX, style).toBeCloseTo(x, 3)
        expect(markerY, style).toBeCloseTo(y, 3)
        expect(markerNamed(style).getAttribute('data-emphasis-id')).toBe(style)
      }
      expect(markerNamed('dot').querySelector('circle')!.getAttribute('r')).toBe('6')
      // The outline starts at the tip, on the point itself.
      expect(markerNamed('pin').querySelector('path')!.getAttribute('d')).toMatch(/^M0,0/)
      expect(markerNamed('icon').querySelector('circle')!.getAttribute('r')).toBe('13')
      expect(markerNamed('icon').querySelector('path')!.getAttribute('d')).toBe(MARKER_ICONS.train)
      expect(markerNamed('text').querySelector('circle, path')).toBeNull()
      expect(label('text').textContent).toBe('text')
    })

    it('is a dot of the first chart color by default', () => {
      renderMarkers([marker('A', { at: '0,0' }), marker('B', { at: '40,0', color: '#c0392b', size: 12 })], { colors: ['#123456'] })
      const { markers: data } = markerData(lastContext)
      expect(data[0]).toMatchObject({ id: 'A', label: 'A', lonLat: [0, 0], style: 'dot', color: '#123456', size: 6 })
      expect(data[1]).toMatchObject({ id: 'B', color: '#c0392b', size: 12 })
      expect(markerNamed('A').querySelector('circle')!.getAttribute('fill')).toBe('#123456')
      expect(markerNamed('B').querySelector('.bc-map__marker__body')!.getAttribute('transform')).toBe('scale(2)')
    })

    it.each([0, -4, 'huge'])('ignores the unusable size %s', (size) => {
      renderMarkers([marker('A', { at: '0,0', size })])
      const { markers: data } = markerData(lastContext)
      expect(data[0].size).toBe(6)
    })

    it('a marker and its label tell their layer, past those that are hidden or have no position', () => {
      const regions: LayerConfig = { kind: 'regions', props: {} }
      const hidden = marker('A', { at: '0,0', visible: 'false' })
      const misplaced = marker('A', { at: 'nowhere' })
      renderMarkers([regions, hidden, misplaced, marker('A', { at: '0,0' }), marker('A', { at: '60,0' })])
      const layerIndexes = (selector: string) => all(selector).map(element => element.getAttribute('data-layer-index'))
      expect(layerIndexes('g.bc-map__marker')).toEqual(['3', '4'])
      expect(layerIndexes('g.bc-map__marker-label')).toEqual(['3', '4'])
    })

    it('an unknown icon falls back to map-pin', () => {
      renderMarkers([marker('A', { at: '0,0', style: 'icon', icon: 'unicorn' })])
      expect(markerNamed('A').querySelector('path')!.getAttribute('d')).toBe(MARKER_ICONS['map-pin'])
    })

    it('stands above the symbols', () => {
      const symbols = { kind: 'symbols', props: {} }
      renderMarkers([marker('A', { at: '0,0' }), symbols], {}, { labels: ['FRA'], values: [1] })
      const groups = all('.bc-map__overlay > g').map(group => group.getAttribute('class'))
      expect(groups.indexOf('bc-map__markers')).toBeGreaterThan(groups.indexOf('bc-map__symbols'))
      expect(groups.indexOf('bc-map__marker-labels')).toBeGreaterThan(groups.indexOf('bc-map__symbols'))
    })
  })

  describe('tooltips', () => {
    const PARIS = marker('Paris', { at: '2.35,48.85' })
    const pointerEventsOf = (selector: string) => q(selector).closest('[pointer-events]')!.getAttribute('pointer-events')

    it('a marker takes the mouse to show its name', () => {
      renderMarkers([PARIS], { tooltips: true })
      expect(pointerEventsOf('g.bc-map__marker')).toBe('auto')
      expect(pointerEventsOf('g.bc-map__marker-label')).toBe('none')
      markerNamed('Paris').dispatchEvent(new MouseEvent('mouseenter'))
      expect(document.querySelector('.bc-tooltip')!.textContent).toBe('Paris')
    })

    it('a marker lets the mouse through once a scene turns the tooltips off', () => {
      const options = { basemap: 'world-countries', layers: [PARIS] }
      render(container, NO_DATA, { ...options, tooltips: true })
      const carried = markerNamed('Paris')
      render(container, NO_DATA, { ...options, tooltips: false }, true)
      expect(markerNamed('Paris')).toBe(carried)
      expect(pointerEventsOf('g.bc-map__marker')).toBe('none')
    })
  })

  describe('on a touch screen', () => {
    const area = (name: string) => markerNamed(name).querySelector('.bc-map__touch-area')
    const read = (name: string, attribute: string) => Number(area(name)!.getAttribute(attribute))
    const reach = (name: string) => read(name, 'width') / 2

    it.each([['dot', 0], ['pin', 11], ['icon', 0]])('a %s has an invisible area of 44 px around its middle', (style, rise) => {
      renderMarkers([marker('A', { at: '0,0', style })])
      expect(area('A')!.getAttribute('fill')).toBe('transparent')
      expect(area('A')!.getAttribute('display')).toBe('none')
      expect([read('A', 'width'), read('A', 'height')]).toEqual([44, 44])
      expect(read('A', 'rx')).toBe(22)
      expect([read('A', 'x'), read('A', 'y')]).toEqual([-22, -22 - rise])
      expect(area('A')!.nextElementSibling).toBe(markerNamed('A').querySelector('.bc-map__marker__body'))
    })

    it('markers next to each other share the room between them', () => {
      renderMarkers([marker('A', { at: '0,0' })])
      const beside = lonLatBeside([0, 0], 30)
      renderMarkers([marker('A', { at: '0,0' }), marker('B', { at: beside })])
      expect(reach('A')).toBeCloseTo(15)
      expect(reach('B')).toBeCloseTo(15)
      renderMarkers([marker('A', { at: '0,0', size: 18 }), marker('B', { at: beside })])
      expect(reach('B')).toBeGreaterThan(6)
      expect(reach('B')).toBeLessThan(30 - 18)
    })

    it('markers on the same place keep an area of their own size', () => {
      renderMarkers([marker('A', { at: '0,0' }), marker('B', { at: '0,0' })])
      expect(reach('A')).toBeCloseTo(6)
      expect(reach('B')).toBeCloseTo(6)
    })

    it('follows the style and the size a scene gives to a marker', () => {
      const options = { basemap: 'world-countries' }
      render(container, NO_DATA, { ...options, layers: [marker('A', { at: '0,0' })] })
      render(container, NO_DATA, { ...options, layers: [marker('A', { at: '0,0', style: 'pin' })] })
      expect(read('A', 'y')).toBe(-33)
    })

    it('a marker made of text has none, nor has a picture', () => {
      renderMarkers([marker('A', { at: '0,0', style: 'text' })])
      expect(area('A')).toBeNull()
      container.dataset.bcStatic = ''
      renderMarkers([marker('A', { at: '0,0' })])
      expect(area('A')).toBeNull()
    })

    it('the tooltip stays as close to the marker', async () => {
      const measured: Element[] = []
      const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        measured.push(this)
        return new DOMRect(0, 0, 10, 10)
      })
      onTestFinished(() => measure.mockRestore())
      renderMarkers([marker('A', { at: '0,0' })], { tooltips: true })
      measured.length = 0
      markerNamed('A').dispatchEvent(new MouseEvent('mouseenter'))
      await vi.waitFor(() => expect(measured).toContain(q('.bc-map__marker__body')))
      expect(measured).not.toContain(markerNamed('A'))
    })
  })

  describe('position', () => {
    it('skips a marker with a missing or invalid `at` and says which', () => {
      renderMarkers([marker('X', {}), marker('Y', { at: '200,0' }), marker('Z', { at: '0,0' })])
      expect(markers()).toHaveLength(1)
      expect(markerData(lastContext).skipped).toEqual(['X', 'Y'])
      expect(notice()).toContain('Marker "X" has no valid position')
      expect(notice()).toContain('Marker "Y" has no valid position')
    })

    it('says which marker the projection cannot show, but not which one is out of sight', () => {
      renderMarkers([marker('Paris', { at: '2.35,48.85' })], { projection: 'albers-usa' })
      expect(markers()).toHaveLength(0)
      expect(notice()).toBe('Marker "Paris" is outside this view')
      renderMarkers([marker('Paris', { at: '2.35,48.85' })], { projection: 'orthographic', center: '-170,0' })
      expect(markers()).toHaveLength(0)
      expect(notice()).toBe('')
    })

    it('a markers-only map with no data block renders', () => {
      renderChart(container, astToDefinition(parse('chart map { marker "A" { at = "0,0" } }')))
      expect(markers()).toHaveLength(1)
      expect(notice()).toBe('')
    })

    it('leaves nothing behind on a map without markers', () => {
      renderMarkers([])
      expect(q('.bc-map__markers')).toBeNull()
      expect(q('.bc-map__marker-labels')).toBeNull()
    })
  })

  describe('labels', () => {
    it('labels every marker with its target, or the label prop, without overlaps', () => {
      renderMarkers([])
      const beside = lonLatBeside([2, 48], 3)
      renderMarkers([marker('Notre-Dame', { at: '2,48' }), marker('Station', { at: beside, label: 'Gare du Nord' })])
      expect(labels().map(text => text.textContent)).toEqual(['Notre-Dame', 'Gare du Nord'])
      const [first, second] = labels()
      expect(intersect(first, second)).toBe(false)
    })

    function renderCloseMarkers(style: string, zoom: string, styles: Record<string, string> = {}): void {
      const places = { Alpha: '2.35,48.85', Beta: '2.50,48.85', Gamma: '2.35,48.70', Delta: '2.50,48.70', Epsilon: '2.42,48.78' }
      const crowd = Object.entries(places).map(([name, at]) => marker(`${name} town`, { at, style: styles[name] ?? style }))
      renderMarkers(crowd, { center: '3,48', zoom })
    }

    describe('of a pin and an icon among dots that overlap', () => {
      const names = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'].map(name => `${name} town`)

      function centerOf(name: string): Point {
        const [x, y] = positionOf(markerNamed(name))
        return name === 'Gamma town' ? [x, y - 11] : [x, y]
      }

      function distanceBetween([x1, y1]: Point, [x2, y2]: Point): number {
        return Math.hypot(x2 - x1, y2 - y1)
      }

      function linesThroughCenters(): string[] {
        return callouts().flatMap((line) => {
          const own = line.getAttribute('data-label-id')!
          const points = pointsAlong(line)
          const others = names.filter(name => name !== own)
          const crossed = others.filter(name => points.some(point => distanceBetween(point, centerOf(name)) < 2))
          return crossed.map(name => `${own} runs through ${name}`)
        })
      }

      function distanceToLabel(text: Element, name: string): number {
        const { left, right, top, bottom } = labelBox(text)
        const [x, y] = centerOf(name)
        const across = Math.max(left - x, 0, x - right)
        const down = Math.max(top - y, 0, y - bottom)
        return Math.hypot(across, down)
      }

      // The most lines each map had before the labels kept off the other markers.
      it.each([['5.5', 2], ['6', 1], ['6.5', 1], ['7', 1], ['7.5', 1]])('draws few lines, and none through another marker (zoom %s)', (zoom, mostLines) => {
        renderCloseMarkers('dot', zoom, { Gamma: 'pin', Delta: 'icon' })
        expect(labels()).toHaveLength(5)
        expect(linesThroughCenters()).toEqual([])
        expect(callouts().length).toBeLessThanOrEqual(mostLines)
      })

      it('writes a label without a line nearest to the middle of its own marker', () => {
        renderCloseMarkers('dot', '6', { Gamma: 'pin', Delta: 'icon' })
        const linked = callouts().map(line => line.getAttribute('data-label-id'))
        const unlinked = labels().filter(text => !linked.includes(text.textContent))
        const astray = unlinked.filter((text) => {
          const own = distanceToLabel(text, text.textContent!)
          return names.some(name => distanceToLabel(text, name) < own - 1)
        })
        expect(unlinked).not.toHaveLength(0)
        expect(astray.map(text => text.textContent)).toEqual([])
      })
    })

    it('keeps the lines of icons on top of each other off the labels', () => {
      renderCloseMarkers('icon', '7')
      expect(labels()).toHaveLength(5)
      expect(callouts()).not.toHaveLength(0)
      expect(crossings(13)).toEqual([])
    })

    it('keeps the lines of five markers a few pixels apart off the other labels', () => {
      renderCloseMarkers('dot', '5')
      const texts = labels()
      const overlapping = texts.filter((text, index) => texts.slice(index + 1).some(other => intersect(text, other)))
      expect(texts).toHaveLength(5)
      expect(overlapping).toEqual([])
      expect(crossings(6)).toEqual([])
    })

    it('keeps the lines of three labels pinned to the same side off each other', () => {
      renderMarkers([])
      const names = ['Alpha', 'Beta', 'Gamma']
      const row = names.map((name, index) => marker(name, { at: lonLatBeside([2, 48], index), labelPosition: 'S' }))
      renderMarkers(row)
      expect(labels()).toHaveLength(3)
      expect(crossings(6)).toEqual([])
    })

    describe('of markers on the same place', () => {
      const names = ['Alpha', 'Beta', 'Gamma']

      it.each([
        ['dot', 2, 0], ['dot', 3, 0], ['dot', 3, 0.5], ['dot', 2, 2],
        ['pin', 2, 0], ['pin', 3, 0], ['pin', 2, 2],
        ['icon', 2, 0], ['icon', 3, 0], ['icon', 2, 2],
      ])('writes them right beside it, without a line (%s, %i markers, %d px apart)', (style, count, gap) => {
        renderMarkers([])
        const [x] = lastContext.projection([2, 48])!
        const crowd = names.slice(0, count).map((name, index) => marker(name, { at: lonLatBeside([2, 48], index * gap), style }))
        renderMarkers(crowd)
        const distances = labels().map(text => Math.abs(Number(text.getAttribute('x')) - x))
        expect(labels()).toHaveLength(count)
        expect(callouts()).toEqual([])
        expect(Math.max(...distances)).toBeLessThan(20)
      })
    })

    it('gives a label its side back once the label that took it has moved', () => {
      renderMarkers([])
      const pair = ['Alpha', 'Beta'].map((name, index) => marker(name, { at: lonLatBeside([2, 48], index * 20), labelPosition: 'E' }))
      renderMarkers(pair)
      const [betaX, betaY] = positionOf(markerNamed('Beta'))
      expect(callouts()).toEqual([])
      expect(label('Alpha').getAttribute('text-anchor')).toBe('end')
      expect(label('Beta').getAttribute('text-anchor')).toBe('start')
      expect(Number(label('Beta').getAttribute('x'))).toBeGreaterThan(betaX)
      expect(Number(label('Beta').getAttribute('y'))).toBeCloseTo(betaY, 3)
    })

    describe('of three dots in a row', () => {
      function renderRow(gap: number, props: Props = {}): void {
        const names = ['Saint-Denis', 'Montreuil-sous-Bois', 'Vincennes']
        renderMarkers([])
        const row = names.map((name, index) => marker(name, { at: lonLatBeside([2, 48], index * gap), ...props }))
        renderMarkers(row)
      }

      it.each([14, 20, 30, 40])('writes the middle one right above or below its dot, without a line (%i px apart)', (gap) => {
        renderRow(gap)
        const [dotX, dotY] = positionOf(markerNamed('Montreuil-sous-Bois'))
        const middle = label('Montreuil-sous-Bois')
        const distance = Math.abs(Number(middle.getAttribute('y')) - dotY)
        const linked = callouts().map(line => line.getAttribute('data-label-id'))
        expect(labels()).toHaveLength(3)
        expect(linked).not.toContain('Montreuil-sous-Bois')
        expect(Number(middle.getAttribute('x'))).toBeCloseTo(dotX, 3)
        expect(distance).toBeLessThan(20)
      })

      it('keeps the lines off the labels when they are pinned to the north', () => {
        renderRow(20, { labelPosition: 'N' })
        expect(labels()).toHaveLength(3)
        expect(callouts()).toEqual([])
        expect(crossings(6)).toEqual([])
      })
    })

    describe('of two rows of icons 47 px apart, pinned to the south', () => {
      function gapToMarker(text: Element, name: string): number {
        const label = labelBox(text)
        const icon = markerBox(markerNamed(name), 13)
        const across = Math.max(label.left - icon.right, 0, icon.left - label.right)
        const down = Math.max(label.top - icon.bottom, 0, icon.top - label.bottom)
        return Math.hypot(across, down)
      }

      it.each([30, 40, 47])('ties each one to its icon, with no line over another (rows %i px apart)', (rowHeight) => {
        const names = ['house', 'buildings', 'hospital', 'factory', 'tree', 'airplane', 'train', 'car']
        renderMarkers([])
        const icons = names.map((icon, index) => {
          const at = lonLatBeside([-20, 20], index % 4 * 47, Math.floor(index / 4) * rowHeight)
          return marker(icon, { at, style: 'icon', icon, labelPosition: 'S' })
        })
        renderMarkers(icons)
        const linked = callouts().map(line => line.getAttribute('data-label-id'))
        const unlinked = labels().filter(text => !linked.includes(text.textContent))
        const astray = unlinked.filter((text) => {
          const nearest = d3.least(names, name => gapToMarker(text, name))
          return nearest !== text.textContent
        })
        expect(labels()).toHaveLength(8)
        expect(crossings(13)).toEqual([])
        expect(astray.map(text => text.textContent)).toEqual([])
      })
    })

    describe('of a grid of towns', () => {
      function renderTownGrid(style: string, side: number, gap: number, first: string): void {
        renderMarkers([])
        const start = TOWNS.indexOf(first)
        const names = [...TOWNS.slice(start), ...TOWNS.slice(0, start)]
        const towns = names.slice(0, side * side).map((name, index) => {
          const at = lonLatBeside([2, 48], index % side * gap, Math.floor(index / side) * gap)
          return marker(name, { at, style })
        })
        renderMarkers(towns)
      }

      it.each([
        ['dot', 5, 36, 'Arcueil', 3],
        ['dot', 4, 36, 'Arcueil', 3],
        ['dot', 5, 44, 'Vanves', 8],
        ['pin', 4, 44, 'Arcueil', 3],
        ['dot', 3, 28, 'Arcueil', 0],
        ['pin', 4, 38, 'Arcueil', 0],
        ['icon', 4, 42, 'Arcueil', 0],
      ])('draws few lines, and none over another marker or label (%s, %i by row, %i px apart, from %s)', (style, side, gap, first, mostLines) => {
        renderTownGrid(style, side, gap, first)
        expect(labels()).toHaveLength(side * side)
        expect(crossings(...ROOM[style])).toEqual([])
        expect(callouts().length).toBeLessThanOrEqual(mostLines)
      })

      // How many crossings each map had before the labels kept off the other markers.
      describe.each([
        ['dot', 4, 'Arcueil', [5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
        ['dot', 4, 'Vanves', [5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
        ['dot', 5, 'Arcueil', [16, 13, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0]],
        ['dot', 5, 'Vanves', [18, 18, 1, 5, 2, 2, 2, 2, 1, 0, 0, 0, 0]],
        ['pin', 4, 'Arcueil', [5, 5, 5, 6, 6, 5, 5, 0, 0, 0, 0, 0, 0]],
        ['pin', 4, 'Vanves', [5, 5, 5, 6, 6, 5, 5, 0, 0, 0, 0, 0, 0]],
        ['pin', 5, 'Arcueil', [17, 18, 15, 14, 14, 15, 11, 1, 1, 1, 1, 0, 0]],
        ['pin', 5, 'Vanves', [15, 20, 20, 15, 15, 11, 12, 1, 2, 2, 2, 0, 0]],
        ['icon', 4, 'Arcueil', [9, 5, 4, 6, 6, 5, 5, 5, 4, 0, 0, 0, 0]],
        ['icon', 4, 'Vanves', [10, 5, 5, 6, 6, 5, 5, 5, 5, 0, 0, 0, 0]],
        ['icon', 5, 'Arcueil', [37, 17, 15, 17, 11, 12, 12, 10, 9, 2, 1, 0, 0]],
        ['icon', 5, 'Vanves', [38, 17, 17, 15, 14, 15, 11, 10, 12, 2, 2, 0, 0]],
      ])('never has more crossings than it had (%s, %i by row, from %s)', (style, side, first, before) => {
        const countsByGap = before.map((count, index) => [24 + index * 2, count])

        it.each(countsByGap)('%i px apart', (gap, count) => {
          renderTownGrid(style, side, gap, first)
          expect(crossings(...ROOM[style]).length).toBeLessThanOrEqual(count)
        })
      })
    })

    // How many crossings each row had before the labels kept off the other markers.
    it.each([[3, 8], [4, 8], [5, 1], [6, 1], [8, 2]])('never has more crossings than it had on a row of ten dots (%i px apart)', (gap, before) => {
      renderMarkers([])
      const row = TOWNS.slice(0, 10).map((name, index) => marker(name, { at: lonLatBeside([2, 48], index * gap) }))
      renderMarkers(row)
      expect(labels()).toHaveLength(10)
      expect(crossings(...ROOM.dot).length).toBeLessThanOrEqual(before)
    })

    describe('of a grid of 25 icons', () => {
      function renderIconGrid(width: number): void {
        const names = [
          'map-pin', 'star', 'flag', 'warning', 'fire',
          'airplane', 'train', 'car', 'boat', 'house',
          'buildings', 'hospital', 'graduation-cap', 'factory', 'lightning',
          'drop', 'tree', 'mountains', 'camera', 'info',
          'circle', 'square', 'x', 'check', 'nonsense',
        ]
        const grid = names.map((name, index) => {
          const lon = -140 + (index % 5) * 70
          const lat = 65 - Math.floor(index / 5) * 28
          return marker(name, { at: `${lon},${lat}`, style: 'icon' })
        })
        const size = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        size.mockReturnValue({ width, height: 400 } as DOMRect)
        renderMarkers(grid)
        size.mockRestore()
      }

      it.each([424, 410, 400, 390, 375])('keeps their lines off the other markers and labels (%i px)', (width) => {
        renderIconGrid(width)
        expect(labels()).toHaveLength(25)
        expect(crossings(13)).toEqual([])
      })

      it('keeps every label, without overlaps, on a narrower map (360 px)', () => {
        renderIconGrid(360)
        const texts = labels()
        const overlapping = texts.filter((text, index) => texts.slice(index + 1).some(other => intersect(text, other)))
        expect(texts).toHaveLength(25)
        expect(overlapping).toEqual([])
      })
    })

    it('writes them semibold with a halo', () => {
      renderMarkers([marker('A', { at: '0,0' })])
      expect(label('A').getAttribute('font-size')).toBe('12px')
      expect(label('A').getAttribute('font-weight')).toBe('600')
      expect(label('A').getAttribute('stroke-width')).toBe('3')
      expect(label('A').getAttribute('paint-order')).toBe('stroke')
    })

    describe('over tiles', () => {
      const CLOSE_VIEW: ChartOptions = { center: '10,48', zoom: '5' }
      const PAGE_COLORS = ['var(--bc-text-color, #555)', 'var(--bc-map-halo, #fff)']
      const colorsOf = (name: string) => ['fill', 'stroke'].map(attribute => label(name).getAttribute(attribute))

      beforeEach(() => {
        stubTileServer()
        onTestFinished(() => {
          vi.unstubAllGlobals()
        })
      })

      it.each(['light', 'dark'] as const)('takes the colors of the %s tiles', async (tiles) => {
        renderMarkers([marker('Bern', { at: '7.45,46.95' })], { ...CLOSE_VIEW, tiles })
        await settleMap(container)
        const { labelColor, background } = TILE_STYLES[tiles]
        expect(colorsOf('Bern')).toEqual([labelColor, background])
      })

      it('keeps the color of a text marker', async () => {
        renderMarkers([marker('Bern', { at: '7.45,46.95', style: 'text', color: '#c00' })], { ...CLOSE_VIEW, tiles: 'dark' })
        await settleMap(container)
        expect(colorsOf('Bern')).toEqual(['#c00', TILE_STYLES.dark.background])
      })

      it.each<[string, ChartOptions]>([
        ['without tiles', CLOSE_VIEW],
        ['too far away for the tiles to be drawn', { tiles: 'dark' }],
      ])('keeps the colors of the page %s', async (_, options) => {
        renderMarkers([marker('Bern', { at: '7.45,46.95' })], options)
        await settleMap(container)
        expect(colorsOf('Bern')).toEqual(PAGE_COLORS)
      })

      it('keeps the colors of the page when the tile server is out of reach', async () => {
        goOffline()
        renderMarkers([marker('Bern', { at: '7.45,46.95' })], { ...CLOSE_VIEW, tiles: 'dark' })
        await settleMap(container)
        expect(notice()).toBe('Detailed basemap unavailable')
        expect(colorsOf('Bern')).toEqual(PAGE_COLORS)
      })

      describe('and colored regions', () => {
        const SAHEL: ChartData = { labels: ['NER', 'TCD'], values: [1, 9] }
        const SAHEL_VIEW: ChartOptions = { center: '9,14', zoom: '4', tiles: 'dark' }
        const ZONE: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[0, 10], [0, 15], [5, 15], [5, 10], [0, 10]]] }
        const fillOf = (id: string) => q(`path.bc-map__region[data-region-id="${id}"]`).getAttribute('fill')!

        async function renderOnSahel(layer: LayerConfig, regionProps: Props = {}, options: ChartOptions = {}, others: LayerConfig[] = []): Promise<void> {
          const layers = [{ kind: 'regions', props: regionProps }, layer, ...others]
          renderMarkers(layers, { ...SAHEL_VIEW, ...options }, SAHEL)
          await settleMap(container)
        }

        it.each([['NER', '7.99,16.97'], ['TCD', '17,15']])('takes the ink of the region under it (%s)', async (id, at) => {
          await renderOnSahel(marker('A', { at }))
          const fill = fillOf(id)
          expect(colorsOf('A')).toEqual([contrastTextColor(fill), fill])
        })

        it('goes by the place of the label, not of the marker', async () => {
          await renderOnSahel(marker('A long name', { at: '14.5,17', labelPosition: 'E' }))
          const fill = fillOf('TCD')
          expect(colorsOf('A long name')).toEqual([contrastTextColor(fill), fill])
        })

        it('takes the ink of a region without data', async () => {
          await renderOnSahel(marker('A', { at: '3,22' }))
          expect(colorsOf('A')).toEqual(['var(--bc-map-tile-label, #333)', fillOf('DZA')])
        })

        it.each<[string, string, Props]>([
          ['off the regions', '-2,3', {}],
          ['through a region without a fill', '3,22', { noDataColor: 'none' }],
        ])('keeps the colors of the tiles %s', async (_, at, regionProps) => {
          const { labelColor, background } = TILE_STYLES.dark
          await renderOnSahel(marker('A', { at }), regionProps)
          expect(colorsOf('A')).toEqual([labelColor, background])
        })

        it.each<[string, string, string[]]>([
          ['light', 'rgba(0,0,0,0.15)', ['#333', '#d1d0ce']],
          ['dark', 'rgba(255,255,255,0.15)', ['#fff', '#414245']],
        ])('suits a translucent region mixed with the %s tiles under it', async (tiles, noDataColor, colors) => {
          await renderOnSahel(marker('A', { at: '3,22' }), { noDataColor }, { tiles })
          expect(colorsOf('A')).toEqual(colors)
        })

        it.each<[string, string, string[]]>([
          ['of the page over a faint region', 'rgba(0,0,0,0.15)', PAGE_COLORS],
          ['that suit a region that hardly lets the page through', 'rgba(0,0,0,0.9)', ['#fff', 'rgba(0,0,0,0.9)']],
        ])('takes the colors %s without tiles', async (_, noDataColor, colors) => {
          await renderOnSahel(marker('A', { at: '3,22' }), { noDataColor }, { tiles: 'none' })
          expect(colorsOf('A')).toEqual(colors)
        })

        it.each<[string, string[]]>([
          ['a region', ['Niger']],
          ['only a marker', ['A']],
          ['only an area', ['zone']],
        ])('takes the colors of the tiles over a region faded by the highlight of %s', async (_, targets) => {
          const highlights = targets.map(target => ({ target }))
          const { topojson } = importGeometry(JSON.stringify(ZONE))
          const geometry = { kind: 'geometry', target: 'zone', props: { topojson } }
          const area = { kind: 'area', props: { geometry: 'zone' } }
          await renderOnSahel(marker('A', { at: '17,15' }), {}, { highlights }, [geometry, area])
          expect(colorsOf('A')).toEqual([TILE_STYLES.dark.labelColor, TILE_STYLES.dark.background])
        })

        it.each<[string, string[]]>([
          ['a highlighted region', ['Chad', 'A']],
          ['a region that the highlight of nothing on the map does not fade', ['Atlantis']],
        ])('takes the ink of %s', async (_, targets) => {
          const highlights = targets.map(target => ({ target }))
          await renderOnSahel(marker('A', { at: '17,15' }), {}, { highlights })
          const fill = fillOf('TCD')
          expect(colorsOf('A')).toEqual([contrastTextColor(fill), fill])
        })
      })
    })

    it.each([['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]])('labelPosition = "%s" pins the side', (labelPosition, dx, dy) => {
      renderMarkers([marker('A', { at: '0,0', labelPosition })])
      const [x, y] = positionOf(markerNamed('A'))
      const { left, right, top, bottom } = labelBox(label('A'))
      expect(Math.sign(Math.round((left + right) / 2 - x))).toBe(dx)
      expect(Math.sign(Math.round((top + bottom) / 2 - y))).toBe(dy)
      expect(callouts()).toHaveLength(0)
    })

    it.each([
      ['E', 40], ['W', 40], ['N', 40], ['S', 40],
      ['E', 60], ['W', 60], ['N', 60], ['S', 60],
    ])('on the side %s of a dot of size %i, starts after its ring', (labelPosition, size) => {
      renderMarkers([marker('Lyon', { at: '0,0', labelPosition, size })])
      expect(gapToRing('Lyon', 'Lyon')).toBeGreaterThan(0)
    })

    it.each<Props>([
      { style: 'dot', size: 40 },
      { style: 'icon' },
      { style: 'pin' },
      { style: 'text' },
    ])('labelPosition = "C" centers the label on the marker %o', (props) => {
      renderMarkers([marker('Paris', { at: '0,0', labelPosition: 'C', ...props })])
      const [x, y] = positionOf(markerNamed('Paris'))
      const { left, right, top, bottom } = labelBox(label('Paris'))
      const middle = props.style === 'pin' ? y - 11 : y
      expect((left + right) / 2).toBeCloseTo(x, 1)
      expect((top + bottom) / 2).toBeCloseTo(middle, 1)
    })

    describe('centered on its marker', () => {
      const PAGE_COLORS = ['var(--bc-text-color, #555)', 'var(--bc-map-halo, #fff)']
      const colorsOf = (name: string) => ['fill', 'stroke'].map(attribute => label(name).getAttribute(attribute))
      const isAbove = (upper: Element, lower: Element) => Boolean(lower.compareDocumentPosition(upper) & Node.DOCUMENT_POSITION_FOLLOWING)

      it.each<Props>([
        { style: 'dot', size: 40 },
        { style: 'icon' },
        { style: 'pin' },
      ])('is drawn above the marker %o', (props) => {
        renderMarkers([marker('Paris', { at: '0,0', labelPosition: 'C', ...props })])
        expect(isAbove(label('Paris'), markerNamed('Paris'))).toBe(true)
      })

      it.each(['#123456', '#f5d76e'])('reads on a marker of color %s', (color) => {
        renderMarkers([marker('Paris', { at: '0,0', labelPosition: 'C', size: 40, color })])
        expect(colorsOf('Paris')).toEqual([contrastTextColor(color), color])
      })

      it.each<[string, Props]>([
        ['over the drawing of an icon', { style: 'icon', size: 40 }],
        ['over the hole of a pin', { style: 'pin', size: 40 }],
      ])('keeps the colors of the page %s', (_, props) => {
        renderMarkers([marker('Paris', { at: '0,0', labelPosition: 'C', color: '#123456', ...props })])
        expect(colorsOf('Paris')).toEqual(PAGE_COLORS)
      })

      it.each([6, 12])('goes beside a dot too small to hold it (size %i)', (size) => {
        renderMarkers([marker('Paris', { at: '0,0', labelPosition: 'C', color: '#123456', size })])
        expect(gapToRing('Paris', 'Paris')).toBeGreaterThan(0)
        expect(callouts()).toHaveLength(0)
        expect(colorsOf('Paris')).toEqual(PAGE_COLORS)
      })

      describe('on a dot of size 50 next to another', () => {
        function centeredLabels(gap: number): string[] {
          renderMarkers([])
          const at = lonLatBeside([0, 0], gap)
          const props = { labelPosition: 'C', size: 50 }
          renderMarkers([marker('Red', { at: '0,0', ...props }), marker('Grey', { at, ...props })])
          return ['Red', 'Grey'].filter((name) => {
            const [x] = positionOf(markerNamed(name))
            const { left, right } = labelBox(label(name))
            return Math.abs((left + right) / 2 - x) < 1 && gapToRing(name, name) < 0
          })
        }

        it('goes beside the dot that the other covers in part', () => {
          expect(centeredLabels(90)).toEqual(['Grey'])
          expect(gapToRing('Red', 'Red')).toBeGreaterThan(0)
          expect(gapToRing('Red', 'Grey')).toBeGreaterThan(0)
        })

        it('stays on dots that only touch', () => {
          expect(centeredLabels(101)).toEqual(['Red', 'Grey'])
        })
      })

      it('keeps the look of a label beside its marker when it had to move there', () => {
        renderMarkers(['A', 'B'].map(name => marker(name, { at: '0,0', labelPosition: 'C', size: 40 })))
        expect(colorsOf('B')).toEqual(PAGE_COLORS)
        expect(isAbove(markerNamed('A'), label('B'))).toBe(true)
      })

      it('unlike a label beside its marker, whose line stays below', () => {
        renderMarkers([marker('Paris', { at: '0,0', size: 40, callout: 'true' })])
        expect(callouts()).toHaveLength(1)
        expect(isAbove(markerNamed('Paris'), label('Paris'))).toBe(true)
        expect(colorsOf('Paris')).toEqual(PAGE_COLORS)
      })
    })

    it('keeps two labels centered on the same place apart', () => {
      renderMarkers(['A', 'B'].map(name => marker(name, { at: '0,0', labelPosition: 'C' })))
      const [first, second] = labels()
      expect(intersect(first, second)).toBe(false)
    })

    it('callout = true forces the line, callout = false forbids it', () => {
      renderMarkers([marker('A', { at: '0,0', callout: 'true' })])
      expect(callouts()).toHaveLength(1)
      const at = '0,0'
      const crowd = ['A', 'B'].map(name => marker(name, { at, labelPosition: 'E', callout: 'false' }))
      renderMarkers(crowd)
      expect(labels()).toHaveLength(2)
      expect(callouts()).toHaveLength(0)
    })

    it('keeps the label of a marker at the edge, but not of one outside the plot', () => {
      renderMarkers([marker('Far away on the edge', { at: '0,0', labelPosition: 'E' })], { center: '-20,0', zoom: '3' })
      const { width } = lastContext
      const edge = lastContext.projection.invert!([width - 2, 50])!.join(',')
      const outside = lastContext.projection.invert!([width + 20, 50])!.join(',')
      renderMarkers([
        marker('Edge', { at: edge, labelPosition: 'E' }),
        marker('Outside', { at: outside }),
      ], { center: '-20,0', zoom: '3' })
      expect(labels().map(text => text.textContent)).toEqual(['Edge'])
    })

    it('keeps the whole label of a marker near the right edge inside the plot', () => {
      const view = { center: '-20,0', zoom: '3' }
      renderMarkers([], view)
      const { width } = lastContext
      const at = lastContext.projection.invert!([width - 20, 50])!.join(',')
      renderMarkers([marker('Gare du Nord', { at, labelPosition: 'E' })], view)
      expect(label('Gare du Nord').textContent).toBe('Gare du Nord')
      expect(labelBox(label('Gare du Nord')).right).toBeLessThanOrEqual(width)
    })

    it('keeps two labels pinned to the same side apart', () => {
      renderMarkers([])
      const beside = lonLatBeside([2, 48], 2)
      renderMarkers([
        marker('Pinned to the east', { at: '2,48', labelPosition: 'E' }),
        marker('Pinned to the east too', { at: beside, labelPosition: 'E' }),
      ])
      const [first, second] = labels()
      const [x] = positionOf(markerNamed('Pinned to the east'))
      expect(intersect(first, second)).toBe(false)
      expect(labelBox(first).left).toBeGreaterThan(x)
    })

    it('keeps the labels of a row of close icons apart', () => {
      const names = ['house', 'buildings', 'hospital', 'factory', 'tree', 'airplane', 'train', 'graduation-cap']
      renderMarkers([])
      const icons = names.map((icon, index) => {
        const at = lonLatBeside([-60, 10], index * 47)
        return marker(icon, { at, style: 'icon', icon, labelPosition: 'S' })
      })
      renderMarkers(icons)
      const overlapping = d3.cross(labels(), labels()).filter(([a, b]) => a !== b && intersect(a, b))
      expect(labels().map(text => text.textContent)).toEqual(names)
      expect(overlapping).toEqual([])
    })

    it('takes priority over the labels of regions and symbols', () => {
      const data = { labels: ['FRA'], values: [1] }
      const regions = { kind: 'regions', props: { labels: 'name' } }
      const view = { center: '2.5,46.5', zoom: '5' }
      renderMarkers([regions], view, data)
      const france = q('.bc-map__region-labels text[data-label-id="FRA"]')
      expect(france).not.toBeNull()
      const under = lastContext.projection.invert!([Number(france.getAttribute('x')), Number(france.getAttribute('y'))])!
      renderMarkers([regions, marker('Here', { at: under.join(','), style: 'text' })], view, data)
      expect(label('Here').textContent).toBe('Here')
      expect(Number(label('Here').getAttribute('x'))).toBeCloseTo(Number(france.getAttribute('x')), 0)
      expect(q('.bc-map__region-labels text[data-label-id="FRA"]')).toBeNull()
    })

    it('moves the count of a cluster off its label', () => {
      const data = {
        labels: ['Paris', 'Meaux'],
        values: [2.35, 2.35],
        series: [
          { name: 'Lon', values: [2.35, 2.35] },
          { name: 'Lat', values: [48.85, 48.85] },
          { name: 'Size', values: [60, 30] },
        ],
      }
      const symbols = { kind: 'symbols', props: { at: 'lonlat', lon: 'Lon', lat: 'Lat', size: 'Size', cluster: 20 } }
      const count = () => q('.bc-map__cluster-labels text')
      renderMarkers([symbols], {}, data)
      expect(count().textContent).toBe('2')
      const [x, y] = [count().getAttribute('x'), count().getAttribute('y')]
      renderMarkers([symbols, marker('Here', { at: '2.35,48.85', style: 'text' })], {}, data)
      expect(count().textContent).toBe('2')
      expect([count().getAttribute('x'), count().getAttribute('y')]).not.toEqual([x, y])
      expect(intersect(count(), label('Here'))).toBe(false)
    })
  })

  it('markers respond to highlight', () => {
    const source = 'chart map { marker "A" { at = "0,0" } marker "B" { at = "40,0" } highlight "A" }'
    renderChart(container, astToDefinition(parse(source)))
    expect(markerNamed('A').classList.contains('bc-map--dimmed')).toBe(false)
    expect(markerNamed('B').classList.contains('bc-map--dimmed')).toBe(true)
    expect(label('A').classList.contains('bc-map--dimmed')).toBe(false)
    expect(label('B').classList.contains('bc-map--dimmed')).toBe(true)
  })

  describe('between scenes', () => {
    const settleTween = () => new Promise(resolve => setTimeout(resolve, 800))
    const opacityOf = (name: string) => Number(markerNamed(name).querySelector('.bc-map__marker__body')!.getAttribute('opacity'))

    const labelOpacity = (name: string) => Number(label(name).parentElement!.getAttribute('opacity') ?? 1)

    function goToScene(body: string, scene: string): void {
      const definition = astToDefinition(parse(`chart map { ${body} scene "next" { ${scene} } }`))
      renderChart(container, definition)
      renderChart(container, definition, { sceneIndex: 0, transition: true })
    }

    it('markers enter with a fade', async () => {
      goToScene('', 'marker "A" { at = "0,0" }')
      expect(opacityOf('A')).toBe(0)
      await settleTween()
      expect(opacityOf('A')).toBe(1)
    })

    it('markers exit with a fade, and the ones that stay keep their element', async () => {
      const definition = astToDefinition(parse(`chart map {
        marker "A" { at = "0,0" }
        marker "B" { at = "40,0" }
        scene "next" { marker "A" { visible = false } marker "B" { at = "50,0" style = "pin" } }
      }`))
      renderChart(container, definition)
      const staying = markerNamed('B')
      renderChart(container, definition, { sceneIndex: 0, transition: true })
      expect(markerNamed('A')).not.toBeNull()
      expect(markerNamed('B')).toBe(staying)
      await settleTween()
      expect(markerNamed('A')).toBeNull()
      expect(markerNamed('B').querySelector('circle, path')!.tagName).toBe('path')
      const [x] = lastContext.project([50, 0])!
      expect(positionOf(markerNamed('B'))[0]).toBeCloseTo(x, 3)
    })

    it('removes the last marker', async () => {
      goToScene('marker "A" { at = "0,0" }', 'marker "A" { visible = false }')
      await settleTween()
      expect(markers()).toHaveLength(0)
      expect(labels()).toHaveLength(0)
    })

    it.each(['dot', 'text'])('the label of a %s marker fades in', async (style) => {
      goToScene('', `marker "A" { at = "0,0" style = "${style}" }`)
      expect(labelOpacity('A')).toBe(0)
      await settleTween()
      expect(labelOpacity('A')).toBe(1)
    })

    it.each(['dot', 'text'])('the label of a %s marker fades out', async (style) => {
      goToScene(`marker "A" { at = "0,0" style = "${style}" }`, 'marker "A" { visible = false }')
      expect(label('A')).not.toBeNull()
      await settleTween()
      expect(label('A')).toBeNull()
    })

    it.each([['E', 'C'], ['C', 'E']])('a label that goes from %s to %s leaves no copy behind', async (from, to) => {
      goToScene(`marker "A" { at = "0,0" size = 40 labelPosition = "${from}" }`, `marker "A" { labelPosition = "${to}" }`)
      await settleTween()
      expect(labels()).toHaveLength(1)
      expect(labelOpacity('A')).toBe(1)
    })

    it('a fading label can be dimmed by a highlight', async () => {
      goToScene('', 'marker "A" { at = "0,0" style = "text" } marker "B" { at = "40,0" } highlight "B"')
      expect(label('A').getAttribute('opacity')).toBe('0.25')
      expect(labelOpacity('A')).toBe(0)
      await settleTween()
      expect(label('A').getAttribute('opacity')).toBe('0.25')
      expect(labelOpacity('A')).toBe(1)
    })
  })
})
