import * as d3 from 'd3'
import { beforeEach, expect, it, vi } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import type { ChartData } from '../../types'
import { setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import type { GapTo } from './labels'
import { render } from './map'

const COUNT = 400

const measured = vi.hoisted(() => ({ count: 0 }))

vi.mock('./symbol-gap', async (importOriginal) => {
  const original = await importOriginal<typeof import('./symbol-gap')>()
  const symbolGap: typeof original.symbolGap = (symbol) => {
    const gapTo = original.symbolGap(symbol)
    const countedGapTo: GapTo = (box) => {
      measured.count += 1
      return gapTo(box)
    }
    return countedGapTo
  }
  return { ...original, symbolGap }
})

function manyArrows(): ChartData {
  const random = d3.randomLcg(0.42)
  const indexes = d3.range(COUNT)
  const column = (name: string, min: number, max: number) => ({ name, values: indexes.map(() => min + random() * (max - min)) })
  return {
    labels: indexes.map(index => `Place ${index}`),
    values: indexes,
    series: [column('Lon', -170, 170), column('Lat', -55, 75), column('Size', 1, 10), column('Swing', 0, 360)],
  }
}

beforeEach(async () => {
  setAssetLoader(loadGeoAsset)
  await loadBasemap('world-countries')
  measured.count = 0
})

it.each(['false', 'true'])('measures each label against the few symbols near it, not all of them (callouts = %s)', (callouts) => {
  const container = document.createElement('div')
  const props = { at: 'lonlat', lon: 'Lon', lat: 'Lat', size: 'Size', angle: 'Swing', shape: 'arrow', maxSize: 8, labels: 'name', callouts }
  render(container, manyArrows(), { basemap: 'world-countries', layers: [{ kind: 'symbols', props }] })
  expect(container.querySelectorAll('.bc-map__symbol-labels text').length).toBeGreaterThan(0)
  expect(measured.count / COUNT).toBeLessThan(100)
})
