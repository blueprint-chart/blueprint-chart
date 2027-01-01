import * as d3 from 'd3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import type { ChartData, ChartOptions } from '../../types'
import { annotationAnchor } from './annotations'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap, type Basemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { setReaderView } from './interaction'
import { render } from './map'
import { regionCentre } from './region-labels'
import { tiltPoint } from './tilt'

const SMALL_STATES = ['Singapore', 'Malta', 'Bahrain', 'Mauritius', 'Maldives', 'Barbados', 'Samoa', 'Hong Kong']
const VALUES = SMALL_STATES.map((_, index) => index + 1)
const DATA: ChartData = {
  labels: [...SMALL_STATES, 'Malaysia', 'Kiribati'],
  values: [...VALUES, 20, 30],
  series: [{ name: 'Rate', values: [...VALUES, 20, 30] }],
}
const CODES = ['SGP', 'MLT', 'BHR', 'MUS', 'MDV', 'BRB', 'WSM', 'HKG', 'KIR']
const REGIONS = { kind: 'regions', props: { value: 'Rate' } }
const DOT = /^M([-\d.]+),([-\d.]+)A([\d.]+),\3,/
const DOT_START = /^M([-\d.]+),([-\d.]+)A/
const WIDTH = 900
const SAMPLES_PER_SIDE = 40
const MIN_VISIBLE_SHARE = 0.3

type Point = [number, number]

interface Shape {
  id: string
  left: number
  right: number
  top: number
  bottom: number
  isDot: boolean
  contains: (point: Point) => boolean
}

function readShape(path: SVGPathElement): Shape {
  const id = path.dataset.regionId!
  const d = path.getAttribute('d')!
  const dot = DOT.exec(d)
  if (dot) {
    const [right, y, radius] = dot.slice(1).map(Number)
    const x = right - radius
    const isInDot = ([px, py]: Point) => Math.hypot(px - x, py - y) < radius
    return { id, left: x - radius, right, top: y - radius, bottom: y + radius, isDot: true, contains: isInDot }
  }
  const rings = d.split('M').slice(1).map(ring => ring.replace('Z', '').split('L').map(point => point.split(',').map(Number) as Point))
  const points = rings.flat()
  const [left = 0, right = 0] = d3.extent(points, ([x]) => x)
  const [top = 0, bottom = 0] = d3.extent(points, ([, y]) => y)
  const isInRings = (point: Point) => rings.filter(ring => d3.polygonContains(ring, point)).length % 2 === 1
  return { id, left, right, top, bottom, isDot: false, contains: isInRings }
}

function overlaps(a: Shape, b: Shape): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

/** The part of a shape that no later shape covers. */
function visibleShare(shape: Shape, above: Shape[]): number {
  const positions = d3.range(0.5, SAMPLES_PER_SIDE).map(index => index / SAMPLES_PER_SIDE)
  const xs = positions.map(d3.interpolateNumber(shape.left, shape.right))
  const ys = positions.map(d3.interpolateNumber(shape.top, shape.bottom))
  const points = d3.cross(xs, ys).filter(shape.contains)
  const visible = points.filter(point => !above.some(other => other.contains(point)))
  return points.length === 0 ? 1 : visible.length / points.length
}

let lastContext: MapContext

describe('small regions of the world map', () => {
  let container: HTMLElement
  let basemap: Basemap

  const region = (id: string) => container.querySelector<SVGPathElement>(`path.bc-map__region[data-region-id="${id}"]`)!
  const outline = (id: string) => region(id).getAttribute('d')!
  const drawnIds = () => [...container.querySelectorAll<SVGElement>('path.bc-map__region')].map(({ dataset }) => dataset.regionId!)

  function radius(id: string): number {
    const [, , , length] = DOT.exec(outline(id)) ?? []
    return Number(length)
  }

  function renderMap(options: ChartOptions = {}, data = DATA): void {
    render(container, data, { basemap: 'world-countries', frame: null, layers: [REGIONS], ...options })
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    basemap = await loadBasemap('world-countries')
    registerMapLayer('test-context', (ctx) => {
      lastContext = ctx
    }, 99, true)
    container = document.createElement('div')
    document.body.replaceChildren(container)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, WIDTH, 500))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each(CODES)('draws %s as a dot at 900 px', (id) => {
    renderMap()
    expect(radius(id)).toBe(3)
  })

  it('keeps the dot round on a tilted map', () => {
    renderMap({ projection: 'mercator', tilt: 60 })
    const [, width, height] = /A([\d.]+),([\d.]+),/.exec(outline('SGP')) ?? []
    const squash = Math.cos(Math.PI / 3)
    expect(Number(width)).toBe(3)
    expect(Number(height) * squash).toBeCloseTo(3)
  })

  it('puts the dot of an archipelago on its largest island, not between its islands', () => {
    renderMap({ projection: 'natural-earth' })
    const [, x] = DOT.exec(outline('KIR'))!
    expect(Number(x)).toBeLessThan(WIDTH * 0.1)
  })

  it('keeps the outline of small states without data, and of larger countries', () => {
    renderMap()
    expect(outline('LUX')).not.toMatch(DOT)
    expect(outline('MYS')).not.toMatch(DOT)
    renderMap({ layers: [] })
    expect(outline('SGP')).not.toMatch(DOT)
  })

  it('draws the dots above the countries around them, even highlighted ones', () => {
    renderMap({ highlights: [{ target: 'Malaysia' }] })
    const ids = drawnIds()
    expect(ids.indexOf('SGP')).toBeGreaterThan(ids.indexOf('MYS'))
  })

  describe.each([375, 628, 900])('with data everywhere, at %i px', (width) => {
    const shares = new Map<string, number>()

    beforeEach(() => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, 500))
      const labels = basemap.features.map(({ properties }) => properties.id)
      const values = labels.map((_, index) => index)
      renderMap({}, { labels, values, series: [{ name: 'Rate', values }] })
      const paths = [...container.querySelectorAll<SVGPathElement>('path.bc-map__region')]
      const shapes = paths.filter(path => path.getAttribute('d')).map(readShape)
      const dots = shapes.filter(({ isDot }) => isDot)
      const crowded = shapes.filter(shape => dots.some(dot => dot !== shape && overlaps(dot, shape)))
      shares.clear()
      for (const shape of crowded) {
        const above = shapes.slice(shapes.indexOf(shape) + 1).filter(other => overlaps(shape, other))
        shares.set(shape.id, visibleShare(shape, above))
      }
    })

    it('hides no place behind the dots', () => {
      const hidden = [...shares].filter(([, share]) => share < MIN_VISIBLE_SHARE)
      expect(hidden).toEqual([])
    })
  })

  it.each([0, 50])('points annotations at the dot of a small state, with a tilt of %i', (tilt) => {
    const labels = ['Saint Lucia', 'Barbados']
    const data = { labels, values: [1, 2], series: [{ name: 'Rate', values: [1, 2] }] }
    renderMap({ projection: 'mercator', tilt }, data)
    const [right, y] = DOT_START.exec(outline('LCA'))!.slice(1).map(Number)
    const expected = tiltPoint([right - 3, y], tilt, [lastContext.width, lastContext.height])
    const [anchorX, anchorY] = annotationAnchor(lastContext, 'Saint Lucia')!
    expect(anchorX).toBeCloseTo(expected[0], 3)
    expect(anchorY).toBeCloseTo(expected[1], 3)
  })

  it('points annotations at the real place of a small state without data', () => {
    renderMap()
    const { features } = basemap
    const feature = features.find(({ properties }) => properties.id === 'LCA')!
    const place = lastContext.project(regionCentre(feature)!)
    expect(annotationAnchor(lastContext, 'Saint Lucia')).toEqual(place)
  })

  it('tells the value of a dot', () => {
    renderMap({ tooltips: true })
    region('SGP').dispatchEvent(new MouseEvent('mouseenter'))
    expect(document.querySelector('.bc-tooltip')?.textContent).toBe('Singapore: 1')
  })

  it('covers the whole dot with the pattern of the region', () => {
    renderMap({ layers: [REGIONS, { kind: 'pattern', target: 'Malta', props: {} }] })
    const pattern = container.querySelector('path.bc-map__region-pattern')!
    expect(pattern.getAttribute('d')).toBe(outline('MLT'))
  })

  it('draws the real outline once it is larger than the dot', () => {
    renderMap({ projection: 'mercator', center: '103.8,1.35', zoom: '10' })
    expect(outline('SGP')).not.toMatch(DOT)
  })

  it('keeps the size of the dots until the reader zooms enough to see the shape', async () => {
    renderMap({ interactive: true })
    const before = outline('SGP')
    const zoomTo = async (zoom: number) => {
      setReaderView(container, { center: [103.8, 1.35], zoom })
      await new Promise(requestAnimationFrame)
    }
    await zoomTo(4)
    expect(outline('SGP')).not.toBe(before)
    expect(radius('SGP')).toBe(3)
    await zoomTo(10)
    expect(outline('SGP')).not.toMatch(DOT)
  })

  it('leaves the small regions of other basemaps alone', async () => {
    await loadBasemap('us-counties')
    const data = { labels: ['36061'], values: [1], series: [{ name: 'Rate', values: [1] }] }
    renderMap({ basemap: 'us-counties' }, data)
    expect(outline('36061')).not.toMatch(DOT)
  })
})
