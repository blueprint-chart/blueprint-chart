import { beforeEach, describe, expect, it } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { clearAssets, setAssetLoader } from './asset-store'
import { findBasemapEntry } from './basemaps'
import { loadCatalog, searchCatalog } from './catalog'

const MIN_COUNTRIES = 190

describe('hosted geography catalog', () => {
  beforeEach(() => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
  })

  it('catalog.json lists ADM0-2 for at least 190 countries', async () => {
    const entries = await loadCatalog()
    const countries = new Set(entries.map(entry => entry.iso3))
    const levels = new Set(entries.map(entry => entry.level))
    expect(countries.size).toBeGreaterThanOrEqual(MIN_COUNTRIES)
    expect([...levels].sort()).toEqual([0, 1, 2])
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
