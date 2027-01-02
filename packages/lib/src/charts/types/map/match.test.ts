import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap, type RegionFeature } from './basemaps'
import { matchRegions, suggestRegions } from './match'

const GEO_DIR = resolve(import.meta.dirname, '../../../../geo')
const COUNTY_MATCH_BUDGET_MS = 3000

async function readGeoFile(path: string): Promise<unknown> {
  const text = await readFile(join(GEO_DIR, path), 'utf8')
  return JSON.parse(text)
}

function region(id: string, name: string, iso2?: string): RegionFeature {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [0, 0] },
    properties: { id, name, iso2, iso3: id },
  }
}

const features = [
  region('FRA', 'France', 'FR'),
  region('USA', 'United States of America', 'US'),
  region('CIV', 'Côte d\'Ivoire', 'CI'),
  region('COD', 'Dem. Rep. Congo', 'CD'),
]

function matchedIds(labels: string[], candidates: RegionFeature[]): (string | undefined)[] {
  const { rows } = matchRegions(labels, candidates, 'name')
  return rows.map(row => row?.properties.id)
}

describe('suggestRegions', () => {
  it('ranks the regions by how close their name is, and stops at the limit', () => {
    const neighbours = [region('SVN', 'Slovenia'), region('SVK', 'Slovakia'), region('FRA', 'France')]
    const slovakia = { id: 'SVK', name: 'Slovakia', value: 'Slovakia' }
    const slovenia = { id: 'SVN', name: 'Slovenia', value: 'Slovenia' }
    expect(suggestRegions('Slovaka', neighbours, 'name')).toEqual([slovakia, slovenia])
    expect(suggestRegions('Slovaka', neighbours, 'name', 1)).toEqual([slovakia])
  })

  it('prefers a long name with a typo to a short alias with as many edits', () => {
    const congoFirst = [region('COD', 'Dem. Rep. Congo'), region('FRA', 'France')]
    expect(suggestRegions('Frnc', congoFirst, 'name')[0].id).toBe('FRA')
  })

  it('gives the code to write when rows match by code, whether the label looks like a code or a name', () => {
    const france = { id: 'FRA', name: 'France', value: 'FRA' }
    expect(suggestRegions('FRX', features, 'iso3')[0]).toEqual(france)
    expect(suggestRegions('france', features, 'iso3')[0]).toEqual(france)
  })

  it('leaves out regions that the value could not match', () => {
    const counties = [region('01', 'Washington'), region('02', 'Washington'), region('03', 'Washingtown')]
    const byName = suggestRegions('Washingtn', counties, 'name')
    expect(byName.map(({ id }) => id)).toEqual(['03'])
    const byMissingCode = suggestRegions('Washingtn', counties, 'fips')
    expect(byMissingCode).toEqual([])
  })
})

describe('matchRegions', () => {
  it('auto-detects the key from the labels', () => {
    expect(matchRegions(['FRA', 'USA'], features).key).toBe('iso3')
    expect(matchRegions(['fr', 'us'], features).key).toBe('iso2')
    expect(matchRegions(['France', 'United States'], features).key).toBe('name')
  })

  it('prefers a code over a name when both match as many labels', () => {
    expect(matchRegions(['USA'], features).key).toBe('iso3')
  })

  it('auto-detects names when no label matches exactly', () => {
    const result = matchRegions(['Frnace'], features)
    expect(result.key).toBe('name')
    expect(result.rows[0]?.properties.id).toBe('FRA')
  })

  it('matches names through case, accents, punctuation and common aliases', () => {
    const r = matchRegions(['france', 'Cote d Ivoire', 'United States', 'USA', 'DR Congo'], features, 'name')
    expect(r.rows.map(f => f?.properties.id)).toEqual(['FRA', 'CIV', 'USA', 'USA', 'COD'])
    expect(r.duplicates).toEqual(['USA'])
    expect(r.rowByRegion.get('USA')).toBe(2)
  })

  it('ignores dots, extra spaces and a leading "the"', () => {
    expect(matchedIds(['U.S.A.', '  The   France ', 'D.R. Congo'], features)).toEqual(['USA', 'FRA', 'COD'])
  })

  it('fuzzy-matches a typo and reports it', () => {
    const r = matchRegions(['Frnace'], features, 'name')
    expect(r.rows[0]?.properties.id).toBe('FRA')
    expect(r.fuzzy).toEqual([{ label: 'Frnace', region: 'France' }])
  })

  it('lets an exact match claim its region before an earlier approximate one', () => {
    const result = matchRegions(['Frnace', 'France'], features, 'name')
    expect(result.rowByRegion.get('FRA')).toBe(1)
    expect(result.fuzzy).toEqual([{ label: 'Frnace', region: 'France' }])
    expect(result.duplicates).toEqual(['Frnace'])
  })

  it('does not choose between two regions that are equally plausible', () => {
    const neighbours = [region('SVK', 'Slovakia'), region('SVN', 'Slovenia')]
    const result = matchRegions(['Slovania'], neighbours, 'name')
    expect(result.unmatched).toEqual(['Slovania'])
    expect(result.fuzzy).toEqual([])
  })

  it('does not choose between two regions that share a name', () => {
    const counties = [region('01', 'Washington'), region('02', 'Washington'), region('03', 'Washingtown')]
    const result = matchRegions(['Washington', 'Washingtown'], counties, 'name')
    expect(result.unmatched).toEqual(['Washington'])
    expect([...result.rowByRegion]).toEqual([['03', 1]])
  })

  it('allows a single edit, even in a long name', () => {
    const candidates = [region('ARG', 'Argentina')]
    expect(matchedIds(['Argentyna', 'Argentyma'], candidates)).toEqual(['ARG', undefined])
  })

  it('fuzzy-matches a label close to several spellings of one region', () => {
    const candidates = [region('BIH', 'Bosnia and Herzegowina')]
    const result = matchRegions(['Bosnia and Herzegoina'], candidates, 'name')
    expect(result.fuzzy).toEqual([{ label: 'Bosnia and Herzegoina', region: 'Bosnia and Herzegowina' }])
  })

  it('lists what it cannot match and never guesses on short labels', () => {
    const r = matchRegions(['Atlantis', 'Fr', ''], features, 'name')
    expect(r.unmatched).toEqual(['Atlantis', 'Fr', ''])
  })

  it('codes are exact, case-insensitive, never fuzzy', () => {
    const alabama = { ...region('US01', 'Alabama'), properties: { id: 'US01', name: 'Alabama', fips: '01' } }
    expect(matchRegions(['FRX'], features, 'iso3').unmatched).toEqual(['FRX'])
    expect(matchRegions([' fra '], features, 'iso3').rows[0]?.properties.id).toBe('FRA')
    expect(matchRegions(['01', '1'], [alabama], 'fips').rows.every(Boolean)).toBe(true)
  })

  it('never matches an empty label to a region without a code', () => {
    const uncoded = [region('SOL', 'Somaliland')]
    expect(matchRegions([''], uncoded, 'iso2').unmatched).toEqual([''])
  })

  describe('with the US and European basemaps', () => {
    async function loadFeatures(id: string): Promise<RegionFeature[]> {
      const basemap = await loadBasemap(id)
      return basemap.features
    }

    beforeAll(() => {
      clearAssets()
      setAssetLoader(readGeoFile)
    })

    it('matches FIPS codes that lost their leading zero', async () => {
      const counties = await loadFeatures('us-counties')
      const { rows } = matchRegions(['6037', '06037'], counties, 'fips')
      expect(rows.map(row => row?.properties.fips)).toEqual(['06037', '06037'])
    })

    it('auto-detects nuts and fips keys', async () => {
      const [counties, regions] = await Promise.all([loadFeatures('us-counties'), loadFeatures('nuts-2')])
      expect(matchRegions(['6037', '36061'], counties).key).toBe('fips')
      expect(matchRegions(['FR10', 'de30'], regions).key).toBe('nuts')
    })

    it('matches NUTS codes whatever their case, but never approximately', async () => {
      const regions = await loadFeatures('nuts-2')
      const { rows, unmatched } = matchRegions(['fr10', 'FR1'], regions, 'nuts')
      expect(rows[0]?.properties.nuts).toBe('FR10')
      expect(unmatched).toEqual(['FR1'])
    })

    it('matches county names that are unique and reports the shared ones', async () => {
      const counties = await loadFeatures('us-counties')
      const { rows, unmatched } = matchRegions(['Los Angeles', 'Washington'], counties, 'name')
      expect(rows[0]?.properties.fips).toBe('06037')
      expect(unmatched).toEqual(['Washington'])
    })

    it.each(['', ' County'])('matches every county name followed by "%s" without freezing', async (suffix) => {
      const counties = await loadFeatures('us-counties')
      const labels = counties.map(({ properties }) => `${properties.name}${suffix}`)
      const start = performance.now()
      matchRegions(labels, counties, 'name')
      const elapsed = performance.now() - start
      expect(elapsed).toBeLessThan(COUNTY_MATCH_BUDGET_MS)
    }, 60_000)

    it('matches US state names and postal codes', async () => {
      const states = await loadFeatures('us-states')
      const byName = matchRegions(['California', 'new york'], states)
      const byCode = matchRegions(['CA', 'ny'], states)
      expect(byName.key).toBe('name')
      expect(byCode.key).toBe('iso2')
      expect(byName.rows.map(row => row?.properties.fips)).toEqual(['06', '36'])
      expect(byCode.rows).toEqual(byName.rows)
    })
  })

  describe.each(['nuts-0', 'eu-countries-tiles'])('with the countries of %s', (id) => {
    let countries: RegionFeature[]

    beforeAll(async () => {
      clearAssets()
      setAssetLoader(readGeoFile)
      const basemap = await loadBasemap(id)
      countries = basemap.features
    })

    it('matches English names and their common variants', () => {
      const labels = ['Germany', 'Spain', 'Italy', 'Greece', 'Belgium', 'Malta', 'North Macedonia', 'Turkey', 'Czech Republic', 'Holland', 'UK']
      const { key, rows, fuzzy } = matchRegions(labels, countries)
      expect(key).toBe('name')
      expect(rows.map(row => row?.properties.nuts)).toEqual(['DE', 'ES', 'IT', 'EL', 'BE', 'MT', 'MK', 'TR', 'CZ', 'NL', 'UK'])
      expect(fuzzy).toEqual([])
    })

    it.each(['name', 'nameEn'] as const)('matches the %s of every country', (property) => {
      const labels = countries.map(({ properties }) => properties[property] ?? '')
      const { rows, fuzzy } = matchRegions(labels, countries, 'name')
      const ids = countries.map(({ properties }) => properties.id)
      expect(rows.map(row => row?.properties.id)).toEqual(ids)
      expect(fuzzy).toEqual([])
    })

    it('suggests a country from its misspelled English name, and nothing for an unknown place', () => {
      expect(suggestRegions('Germny', countries, 'name')[0]?.name).toBe('Deutschland')
      expect(suggestRegions('Atlantis', countries, 'name')).toEqual([])
    })
  })

  describe('with the world basemap', () => {
    let world: RegionFeature[]

    beforeAll(async () => {
      clearAssets()
      setAssetLoader(readGeoFile)
      const basemap = await loadBasemap('world-countries')
      world = basemap.features
    })

    it.each([
      ['UK', 'GBR'],
      ['Great Britain', 'GBR'],
      ['US', 'USA'],
      ['UAE', 'ARE'],
      ['Russia', 'RUS'],
      ['Russian Federation', 'RUS'],
      ['South Korea', 'KOR'],
      ['Korea, Rep.', 'KOR'],
      ['Republic of Korea', 'KOR'],
      ['North Korea', 'PRK'],
      ['Korea, Dem. People\'s Rep.', 'PRK'],
      ['Democratic Republic of the Congo', 'COD'],
      ['Congo, Dem. Rep.', 'COD'],
      ['DRC', 'COD'],
      ['Republic of the Congo', 'COG'],
      ['Congo, Rep.', 'COG'],
      ['Ivory Coast', 'CIV'],
      ['Czech Republic', 'CZE'],
      ['Turkey', 'TUR'],
      ['Türkiye', 'TUR'],
      ['Swaziland', 'SWZ'],
      ['Burma', 'MMR'],
      ['Viet Nam', 'VNM'],
      ['East Timor', 'TLS'],
      ['Macedonia', 'MKD'],
      ['Holland', 'NLD'],
      ['Gambia, The', 'GMB'],
      ['Bahamas, The', 'BHS'],
      ['Iran (Islamic Republic of)', 'IRN'],
      ['Iran, Islamic Rep.', 'IRN'],
      ['Syrian Arab Republic', 'SYR'],
      ['Egypt, Arab Rep.', 'EGY'],
      ['Yemen, Rep.', 'YEM'],
      ['Venezuela, RB', 'VEN'],
      ['Venezuela (Bolivarian Republic of)', 'VEN'],
      ['Bolivia (Plurinational State of)', 'BOL'],
      ['United Republic of Tanzania', 'TZA'],
      ['Republic of Moldova', 'MDA'],
      ['Lao PDR', 'LAO'],
      ['Lao People\'s Democratic Republic', 'LAO'],
      ['Kyrgyz Republic', 'KGZ'],
      ['Slovak Republic', 'SVK'],
      ['Brunei Darussalam', 'BRN'],
      ['State of Palestine', 'PSE'],
      ['South Sudan', 'SSD'],
      ['Western Sahara', 'ESH'],
      ['Dominican Republic', 'DOM'],
      ['Central African Republic', 'CAF'],
      ['Equatorial Guinea', 'GNQ'],
      ['Bosnia and Herzegovina', 'BIH'],
      ['Bosnia & Herzegovina', 'BIH'],
      ['Solomon Islands', 'SLB'],
      ['Falkland Islands', 'FLK'],
      ['Northern Cyprus', 'CYN'],
      ['Hong Kong SAR, China', 'HKG'],
      ['China, Hong Kong SAR', 'HKG'],
      ['Micronesia, Fed. Sts.', 'FSM'],
      ['Micronesia (Federated States of)', 'FSM'],
      ['Federated States of Micronesia', 'FSM'],
      ['Marshall Islands', 'MHL'],
      ['St. Kitts and Nevis', 'KNA'],
      ['Saint Kitts and Nevis', 'KNA'],
      ['St. Lucia', 'LCA'],
      ['St. Vincent and the Grenadines', 'VCT'],
      ['Saint Vincent and the Grenadines', 'VCT'],
      ['Antigua and Barbuda', 'ATG'],
      ['Cape Verde', 'CPV'],
      ['Sao Tome and Principe', 'STP'],
      ['Holy See', 'VAT'],
      ['Vatican City', 'VAT'],
    ])('matches %s to %s without guessing', (label, id) => {
      const result = matchRegions([label], world, 'name')
      expect(result.rows[0]?.properties.id).toBe(id)
      expect(result.fuzzy).toEqual([])
    })

    it.each([
      'Aruba',
      'Tokyo',
      'Omaha',
      'Indiana',
      'Republic of Togo',
      'North Sudan',
      'Southern Cyprus',
      'West Timor',
      'North Africa',
      'South America',
      'New Guinea',
      'Alemania',
      'Lettonia',
      'Griekenland',
    ])('does not mistake %s for a country', (label) => {
      expect(matchRegions([label], world, 'name').unmatched).toEqual([label])
    })

    it.each(['Atlantis', 'Mordor'])('suggests nothing for %s', (label) => {
      expect(suggestRegions(label, world, 'name')).toEqual([])
    })

    it.each([
      ['Frnc', 'FRA'],
      ['Argentyma', 'ARG'],
    ])('suggests the closest name first for %s', (label, id) => {
      expect(suggestRegions(label, world, 'name')[0]?.id).toBe(id)
    })

    it('does not mistake a part of a continent for a country', () => {
      const parts = ['North', 'South', 'East', 'West', 'Central', 'Northern', 'Southern', 'Eastern', 'Western', 'Middle']
      const continents = ['Africa', 'America', 'Asia', 'Europe']
      const labels = parts.flatMap(part => continents.map(continent => `${part} ${continent}`))
      const { rows } = matchRegions(labels, world, 'name')
      const matched = labels.filter((_, row) => rows[row])
      expect(matched).toEqual(['South Africa'])
    })

    it('draws South Africa from its own row, not from a North Africa subtotal', () => {
      const result = matchRegions(['North Africa', 'Nigeria', 'South Africa'], world, 'name')
      expect(result.rowByRegion.get('ZAF')).toBe(2)
      expect(result.unmatched).toEqual(['North Africa'])
      expect(result.duplicates).toEqual([])
    })

    it.each([
      ['Untied States', 'USA'],
      ['Ivory Cost', 'CIV'],
      ['Czech Republik', 'CZE'],
      ['Russian Federaton', 'RUS'],
    ])('fuzzy-matches %s through an alias', (label, id) => {
      const result = matchRegions([label], world, 'name')
      expect(result.rows[0]?.properties.id).toBe(id)
      expect(result.fuzzy).toHaveLength(1)
    })
  })
})
