import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
    ['postal codes of states', ['CA', 'TX', 'NY', 'FL'], 'us-states'],
    ['state codes', ['06', '48', '36'], 'us-states'],
    ['countries', ['France', 'Japan', 'Nigeria'], 'world-countries'],
    ['country codes', ['FRA', 'JPN', 'NGA'], 'world-countries'],
    ['countries with short names', ['US', 'UK', 'China', 'France'], 'world-countries'],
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

  it('counts every row of a place that comes back', async () => {
    const suggestion = await suggestBasemap(['France', 'France', 'Japan', 'Japan'])
    expect(suggestion).toMatchObject({ entry: { id: 'world-countries' }, matched: 4 })
  })

  it.each([
    ['no row', []],
    ['no place', ['Apples', 'Bananas', 'Cherries']],
    ['few places', ['France', 'Apples', 'Bananas', 'Cherries']],
    ['yes and no', ['Yes', 'No']],
    ['in and out', ['In', 'Out']],
    ['languages', ['FR', 'EN', 'DE', 'ES']],
    ['degrees', ['BA', 'MA', 'MD', 'PhD']],
    ['units', ['KG', 'LB', 'G']],
    ['means of transport', ['Car', 'Bike']],
    ['months', ['Mar', 'Apr']],
    ['ranks', ['1', '2', '3']],
    ['ranks that are mostly codes of states', Array.from({ length: 50 }, (_, index) => String(index + 1))],
    ['years', ['2013', '2016']],
    ['sources of energy, one of which is also a county', ['Coal', 'Solar']],
    ['first names, one of which is also a country', ['Jordan', 'Alice']],
    ['the same answer on every row', ['No', 'No', 'No']],
    ['a place repeated among other labels', ['Jordan', 'Jordan', 'Jordan', 'Alice', 'Bob']],
  ])('suggests nothing for %s', async (_name, labels) => {
    expect(await suggestBasemap(labels)).toBeUndefined()
  })

  it.each([
    ['there is no row', []],
    ['every row is a rank', ['1', '2', '3']],
  ])('loads no basemap when %s', async (_name, labels) => {
    const loader = vi.fn(loadGeoAsset)
    setAssetLoader(loader)
    await suggestBasemap(labels)
    expect(loader).not.toHaveBeenCalled()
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
