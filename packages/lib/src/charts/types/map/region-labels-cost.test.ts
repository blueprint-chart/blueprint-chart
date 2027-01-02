import { beforeEach, expect, it, vi } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { setAssetLoader } from './asset-store'
import { loadBasemap, type RegionFeature } from './basemaps'
import { render } from './map'

const LABELS = ['Jamaica', 'Cyprus', 'Taiwan', 'Ireland', 'Sri Lanka', 'Cuba']
const VALUES = [1, 2, 3, 4, 5, 6]

const counted = vi.hoisted(() => ({ points: 0, measures: 0 }))

vi.mock('./tilt', async (importOriginal) => {
  const original = await importOriginal<typeof import('./tilt')>()
  const tiltPoint: typeof original.tiltPoint = (...args) => {
    counted.points += 1
    return original.tiltPoint(...args)
  }
  return { ...original, tiltPoint }
})

vi.mock('../../text-measure', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../text-measure')>()
  const measureMaxTextWidth: typeof original.measureMaxTextWidth = (...args) => {
    counted.measures += 1
    return original.measureMaxTextWidth(...args)
  }
  return { ...original, measureMaxTextWidth }
})

let features: RegionFeature[]

function renderNames(): HTMLElement {
  const container = document.createElement('div')
  render(container, { labels: LABELS, values: VALUES }, { basemap: 'world-countries', layers: [{ kind: 'regions', props: { labels: 'name' } }] })
  return container
}

function pointCountOf({ geometry }: RegionFeature): number {
  return 'coordinates' in geometry ? geometry.coordinates.flat(3).length / 2 : 0
}

beforeEach(async () => {
  setAssetLoader(loadGeoAsset)
  features = (await loadBasemap('world-countries')).features
  counted.points = 0
  counted.measures = 0
})

// An interactive map is drawn again on each frame while the reader moves it.
it('outlines only the regions near a label linked by a line', () => {
  const pointCount = features.reduce((count, feature) => count + pointCountOf(feature), 0)
  const container = renderNames()
  expect(container.querySelectorAll('.bc-map__region-labels line')).not.toHaveLength(0)
  expect(counted.points / pointCount).toBeLessThan(0.5)
})

it('measures a label only a few times, however many rows of its region it tries', () => {
  renderNames()
  expect(counted.measures / features.length).toBeLessThan(3)
})
