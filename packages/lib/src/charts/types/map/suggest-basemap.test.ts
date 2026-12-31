import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { clearAssets, setAssetLoader } from './asset-store'
import { suggestBasemap } from './suggest-basemap'

const US_STATES = ['California', 'Texas', 'Florida', 'New York', 'Georgia', 'Ohio', 'Illinois', 'Nevada']
const FRENCH_REGIONS = ['Île-de-France', 'Bretagne', 'Normandie', 'Occitanie', 'Grand Est', 'Corse']
const FORMER_FRENCH_REGIONS = ['Île-de-France', 'Bretagne', 'Alsace', 'Lorraine', 'Picardie', 'Corse']

describe('suggestBasemap', () => {
  beforeEach(() => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
  })

  afterEach(() => {
    setAssetLoader(null)
  })

  it.each([
    ['US states', US_STATES, 'us-states'],
    ['county codes', ['06037', '17031', '48201'], 'us-counties'],
    ['county codes without their leading zeros', ['6037', '17031', '1001'], 'us-counties'],
    ['French regions', FRENCH_REGIONS, 'nuts-1'],
    ['former French regions', FORMER_FRENCH_REGIONS, 'nuts-2'],
    ['countries', ['France', 'Japan', 'Nigeria'], 'world-countries'],
    ['European countries, which several basemaps have', ['France', 'Germany', 'Spain'], 'world-countries'],
  ])('finds the basemap of %s', async (_name, labels, id) => {
    const suggestion = await suggestBasemap(labels)
    expect(suggestion?.entry.id).toBe(id)
    expect(suggestion?.matched).toBe(labels.length)
  })

  it('counts the rows that match when some do not', async () => {
    const suggestion = await suggestBasemap([...US_STATES, 'Total'])
    expect(suggestion).toMatchObject({ entry: { id: 'us-states' }, matched: 8 })
  })

  it.each([
    ['no row', []],
    ['no place', ['Apples', 'Bananas', 'Cherries']],
    ['few places', ['France', 'Apples', 'Bananas', 'Cherries']],
  ])('suggests nothing for %s', async (_name, labels) => {
    expect(await suggestBasemap(labels)).toBeUndefined()
  })

  it('loads no other basemap once one matches every row', async () => {
    const files: string[] = []
    setAssetLoader((path) => {
      files.push(path)
      return loadGeoAsset(path)
    })
    await suggestBasemap(['France', 'Japan'])
    expect(files).toEqual(['world-countries.json'])
  })

  it('skips a basemap that cannot be loaded', async () => {
    setAssetLoader(path => path === 'world-countries.json' ? Promise.reject(new Error('404')) : loadGeoAsset(path))
    const suggestion = await suggestBasemap(US_STATES)
    expect(suggestion?.entry.id).toBe('us-states')
  })
})
