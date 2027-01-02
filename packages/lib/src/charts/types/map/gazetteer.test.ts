import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadGazetteer, peekGazetteer, type Gazetteer } from './gazetteer'

describe('gazetteer', () => {
  let gazetteer: Gazetteer

  beforeAll(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    gazetteer = await loadGazetteer()
  })

  describe('resolve', () => {
    it('resolves a city to the most populous match', () => {
      expect(gazetteer.resolve('Paris')).toMatchObject({ name: 'Paris', country: 'FR' })
      const { lonLat, population } = gazetteer.resolve('paris')!
      expect(lonLat[0]).toBeCloseTo(2.35, 1)
      expect(lonLat[1]).toBeCloseTo(48.85, 1)
      expect(population).toBeGreaterThan(2_000_000)
    })

    it.each([
      ['Paris, US', 'US'],
      ['Paris, usa', 'US'],
      ['Paris,United States', 'US'],
      ['Cambridge, United Kingdom', 'GB'],
      ['Cambridge, UK', 'GB'],
      ['Cambridge, US', 'US'],
    ])('disambiguates %s with a country name or code', (query, country) => {
      expect(gazetteer.resolve(query)!.country).toBe(country)
    })

    it('ignores accents, case and extra spaces', () => {
      expect(gazetteer.resolve('  MÜNCHEN ')!.name).toBe('Munich')
      expect(gazetteer.resolve('Sao Paulo')).toMatchObject({ country: 'BR' })
      expect(gazetteer.resolve('Lodz')).toMatchObject({ country: 'PL' })
    })

    it.each([
      ['Cologne', 'DE'],
      ['Roma', 'IT'],
      ['Naples', 'IT'],
      ['Wien', 'AT'],
      ['Praha', 'CZ'],
      ['Lisboa', 'PT'],
      ['Genève', 'CH'],
      ['Kiev', 'UA'],
      ['Bombay', 'IN'],
      ['Peking', 'CN'],
    ])('knows the alternate name %s', (query, country) => {
      expect(gazetteer.resolve(query)?.country).toBe(country)
    })

    it('does not give the name of a large city to a larger one that also goes by it', () => {
      expect(gazetteer.resolve('Canton')).toMatchObject({ name: 'Canton', country: 'US' })
    })

    it.each(['Xyzzyville', '', '  ', ', US', 'Paris, Nowhere', 'Xyzzyville, FR'])('returns undefined for "%s", never a guess', (query) => {
      expect(gazetteer.resolve(query)).toBeUndefined()
    })
  })

  describe('search', () => {
    it('lists the places that start with the query, most populous first, each once', () => {
      const places = gazetteer.search('par', 5)
      expect(places).toHaveLength(5)
      expect(new Set(places).size).toBe(5)
      const populations = places.map(({ population }) => population)
      expect(populations).toEqual([...populations].sort((a, b) => b - a))
      expect(gazetteer.search('Munch')[0].name).toBe('Munich')
    })

    it('finds nothing for an empty query', () => {
      expect(gazetteer.search(' ')).toEqual([])
    })
  })

  describe('peekGazetteer', () => {
    afterEach(() => {
      clearAssets()
      setAssetLoader(loadGeoAsset)
    })

    it('is undefined until the file has loaded', async () => {
      clearAssets()
      expect(peekGazetteer()).toBeUndefined()
      const loading = loadGazetteer()
      expect(peekGazetteer()).toBeUndefined()
      const loaded = await loading
      expect(peekGazetteer()).toBe(loaded)
    })

    it('says why the file could not be used', async () => {
      clearAssets()
      setAssetLoader(() => Promise.reject(new Error('404')))
      await expect(loadGazetteer()).rejects.toThrow('Could not load gazetteer.json')
      expect(peekGazetteer()).toEqual({ error: 'Could not load gazetteer.json' })
      clearAssets()
      setAssetLoader(() => Promise.resolve({}))
      await expect(loadGazetteer()).rejects.toThrow('not a gazetteer')
      expect(peekGazetteer()).toEqual({ error: 'Could not load gazetteer.json: not a gazetteer' })
    })
  })
})
