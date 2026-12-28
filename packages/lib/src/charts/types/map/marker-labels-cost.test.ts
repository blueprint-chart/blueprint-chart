import * as d3 from 'd3'
import { beforeEach, expect, it, vi } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import type { LayerConfig } from '../../types'
import { setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { registerMapLayer, type MapContext } from './context'
import { render } from './map'

const COUNT = 150
const COLUMNS = 13
const SPACING = 12

const measured = vi.hoisted(() => ({ count: 0 }))

vi.mock('../../text-measure', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../text-measure')>()
  const measureMaxTextWidth: typeof original.measureMaxTextWidth = (...args) => {
    measured.count += 1
    return original.measureMaxTextWidth(...args)
  }
  return { ...original, measureMaxTextWidth }
})

let lastContext: MapContext

function renderMarkers(layers: LayerConfig[]): HTMLElement {
  const container = document.createElement('div')
  render(container, { labels: [], values: [] }, { basemap: 'world-countries', layers })
  return container
}

function crowdedDots(): LayerConfig[] {
  const [left, top] = lastContext.projection([-20, 30])!
  return d3.range(COUNT).map((index) => {
    const x = left + index % COLUMNS * SPACING
    const y = top + Math.floor(index / COLUMNS) * SPACING
    const at = lastContext.projection.invert!([x, y])!.join(',')
    return { kind: 'marker', target: `Place ${index}`, props: { at } }
  })
}

beforeEach(async () => {
  setAssetLoader(loadGeoAsset)
  await loadBasemap('world-countries')
  registerMapLayer('test-context', (ctx) => {
    lastContext = ctx
  }, 90, true)
})

// Each search for a place starts with a measure of the text.
it('searches a place only a few times for each label of a crowd', () => {
  renderMarkers([])
  const dots = crowdedDots()
  measured.count = 0
  const container = renderMarkers(dots)
  expect(container.querySelectorAll('.bc-map__marker-label text')).toHaveLength(COUNT)
  expect(measured.count / COUNT).toBeLessThan(11)
})
