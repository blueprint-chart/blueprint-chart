import { beforeEach, describe, expect, it } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import type { ChartData, ChartOptions } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { setReaderView } from './interaction'
import { mapLonLatAt, render } from './map'

type Point = [number, number]

const NO_DATA: ChartData = { labels: [], values: [] }
const PARIS: Point = [2.35, 48.85]
const DENVER: Point = [-104.99, 39.74]
const EUROPE: ChartOptions = { projection: 'mercator', center: '10,48', zoom: '4' }

describe('mapLonLatAt', () => {
  let container: HTMLElement
  let contexts: MapContext[]

  /** Where a place is drawn, which is also its client position: the page of the tests has no layout. */
  function clientPoint(place: Point): Point {
    const chartArea = contexts.at(-1)!.overlay.parentElement!
    const [left, top] = chartArea.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
    const overlayTransform = contexts.at(-1)!.overlay.getAttribute('transform') ?? 'translate(0,0) scale(1)'
    const [moveX, moveY, scale] = overlayTransform.match(/-?[\d.]+/g)!.map(Number)
    const [x, y] = contexts.at(-1)!.project(place)!
    return [left + moveX + x * scale, top + moveY + y * scale]
  }

  function expectFound(place: Point): void {
    const [x, y] = clientPoint(place)
    const [lon, lat] = mapLonLatAt(container, x, y)!
    expect(lon).toBeCloseTo(place[0], 4)
    expect(lat).toBeCloseTo(place[1], 4)
  }

  async function nextFrame(): Promise<void> {
    await new Promise(resolve => requestAnimationFrame(resolve))
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await Promise.all([loadBasemap('world-countries'), loadBasemap('us-states')])
    container = document.createElement('div')
    document.body.replaceChildren(container)
    contexts = []
    registerMapLayer('test-lon-lat', ctx => contexts.push(ctx), 5, true)
  })

  it.each(['equal-earth', 'natural-earth', 'mercator', 'conic-conformal', 'orthographic'])('inverts the projection: %s', (projection) => {
    render(container, NO_DATA, { ...EUROPE, projection })
    expectFound(PARIS)
  })

  it('takes the tilt into account', () => {
    render(container, NO_DATA, { ...EUROPE, tilt: '50' })
    expectFound(PARIS)
  })

  it('takes the room of the legend into account', () => {
    const data: ChartData = { labels: ['France', 'Spain'], values: [1, 2] }
    render(container, data, { ...EUROPE, layers: [{ kind: 'regions', props: {} }] })
    expect(container.querySelector('.bc-map__legend')!.childElementCount).toBeGreaterThan(0)
    expectFound(PARIS)
  })

  it('follows the view of the reader, tilted or not', async () => {
    for (const tilt of ['0', '40']) {
      render(container, NO_DATA, { ...EUROPE, tilt, interactive: true })
      setReaderView(container, { center: [4, 47], zoom: 5 })
      await nextFrame()
      expectFound(PARIS)
    }
  })

  it('follows the view of the reader on a projection that cannot move', async () => {
    render(container, NO_DATA, { basemap: 'us-states', interactive: true })
    expectFound(DENVER)
    setReaderView(container, { center: [-100, 40], zoom: 5 })
    await nextFrame()
    expect(contexts.at(-1)!.overlay.getAttribute('transform')).toContain('scale')
    expectFound(DENVER)
  })

  it('is undefined out of the plot and out of the globe', () => {
    render(container, NO_DATA, { projection: 'orthographic' })
    expect(mapLonLatAt(container, -5, 10)).toBeUndefined()
    expect(mapLonLatAt(container, 1, 1)).toBeUndefined()
    expect(mapLonLatAt(container, 10, 100_000)).toBeUndefined()
  })

  it.each<ChartOptions>([EUROPE, { basemap: 'us-states', interactive: true }])('is undefined over an inset, which shows other places: %o', async (options) => {
    const inset = { kind: 'inset', props: { position: 'bottom-left', basemap: 'world-countries' } }
    render(container, NO_DATA, { ...options, layers: [inset] })
    setReaderView(container, { center: [-100, 40], zoom: 5 })
    await nextFrame()
    const frame = container.querySelector('.bc-map__inset__frame')!
    const [x, y, width] = ['x', 'y', 'width'].map(name => Number(frame.getAttribute(name)))
    const chartArea = contexts.at(-1)!.overlay.parentElement!
    const [left, top] = chartArea.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
    expect(mapLonLatAt(container, left + x + 2, top + y + 2)).toBeUndefined()
    expect(mapLonLatAt(container, left + x + width + 5, top + y + 2)).toBeDefined()
  })

  it('is undefined without a geographic map', async () => {
    expect(mapLonLatAt(container, 100, 100)).toBeUndefined()
    render(container, NO_DATA, EUROPE)
    const [x, y] = clientPoint(PARIS)
    container.replaceChildren()
    expect(mapLonLatAt(container, x, y)).toBeUndefined()

    await loadBasemap('us-states-hex')
    render(container, NO_DATA, { basemap: 'us-states-hex' })
    expect(mapLonLatAt(container, x, y)).toBeUndefined()
  })
})
