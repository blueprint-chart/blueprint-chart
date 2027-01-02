import * as d3 from 'd3'
import { expect, it } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap, type RegionFeature } from './basemaps'
import { withoutDistantParts } from './distant-parts'
import { UNEVEN_IN_MERCATOR } from './distortion'

function mercatorArea(latitude: number): number {
  const radians = latitude * Math.PI / 180
  return 1 / Math.cos(radians) ** 2
}

/** How many times larger mercator draws the same area at one end of the country than at the other. */
function unevenness(region: RegionFeature): number {
  const [[, south], [, north]] = d3.geoBounds(withoutDistantParts(region))
  const crossesEquator = south < 0 && north > 0
  const areas = [south, north].map(mercatorArea)
  const smallest = crossesEquator ? 1 : Math.min(...areas)
  return Math.max(...areas) / smallest
}

it('lists the countries that mercator inflates more than twice as much at one end', async () => {
  clearAssets()
  setAssetLoader(loadGeoAsset)
  const { features } = await loadBasemap('world-countries')
  const uneven = features.filter(region => unevenness(region) > 2)
  const ids = uneven.map(({ properties }) => properties.id)
  expect([...UNEVEN_IN_MERCATOR].sort()).toEqual(ids.sort())
})
