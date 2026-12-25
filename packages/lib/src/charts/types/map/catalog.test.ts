import { beforeEach, describe, expect, it } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { clearAssets, setAssetLoader } from './asset-store'
import { findBasemapEntry } from './basemaps'
import { loadCatalog, searchCatalog } from './catalog'

describe('hosted geography catalog', () => {
  beforeEach(() => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
  })

  it.each([
    [0, 190],
    [1, 190],
    // The source publishes this level for 180 countries only.
    [2, 180],
  ])('catalog.json lists ADM%i for at least %i countries', async (level, minimum) => {
    const entries = await loadCatalog()
    const atLevel = entries.filter(entry => entry.level === level)
    const countries = new Set(atLevel.map(entry => entry.iso3))
    expect(countries.size).toBeGreaterThanOrEqual(minimum)
  })

  it('catalog.json has unique ids that are all basemaps', async () => {
    const entries = await loadCatalog()
    const ids = new Set(entries.map(entry => entry.id))
    const unknown = [...ids].filter(id => !findBasemapEntry(id))
    expect(ids.size).toBe(entries.length)
    expect(unknown).toEqual([])
  })

  it.each([
    ['cote ivoire 1', 'gb:CIV-ADM1'],
    ['Côte d’Ivoire level 1', 'gb:CIV-ADM1'],
    ['FRA adm2', 'gb:FRA-ADM2'],
    ['guinea', 'gb:GIN-ADM0'],
  ])('searchCatalog finds "%s"', async (query, id) => {
    const entries = await loadCatalog()
    const [first] = searchCatalog(entries, query)
    expect(first.id).toBe(id)
  })

  it('searchCatalog honours its limit and returns nothing for an unknown place', async () => {
    const entries = await loadCatalog()
    expect(searchCatalog(entries, '', 5)).toHaveLength(5)
    expect(searchCatalog(entries, 'atlantis')).toEqual([])
  })
})
