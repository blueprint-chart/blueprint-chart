import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import type { ChartData, ChartOptions } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { setReaderView } from './interaction'
import { render } from './map'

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
const WIDTH = 900

describe('small regions of the world map', () => {
  let container: HTMLElement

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
    await loadBasemap('world-countries')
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
