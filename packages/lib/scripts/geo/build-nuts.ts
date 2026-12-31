import { downloadFeatures, readBasemap, toRegion, writeBasemap } from './geo-files'
import type { RegionProps } from '../../src/charts/types/map/basemaps'

const SOURCE_BASE = 'https://raw.githubusercontent.com/eurostat/Nuts2json/master/pub/v2/2021/4326/20M'
const LEVELS = [0, 1, 2]
/** The grid of the source: a finer one adds bytes, not detail. */
const QUANTIZATION = 2e4
/** NUTS follows ISO 3166 but for these two countries. */
const ISO2_BY_NUTS: Record<string, string> = { EL: 'GR', UK: 'GB' }
/** Missing from the world countries basemap, which has the other codes and English names. */
const MICROSTATES: RegionProps[] = [
  { id: 'LIE', name: 'Liechtenstein', iso2: 'LI', iso3: 'LIE' },
  { id: 'MLT', name: 'Malta', iso2: 'MT', iso3: 'MLT' },
]

const worldCountries = await readBasemap('world-countries.json')
const countries = [...worldCountries, ...MICROSTATES]
const countriesByIso2 = new Map(countries.map(country => [country.iso2, country]))

function countryProps(nuts: string): Pick<RegionProps, 'nameEn' | 'iso2' | 'iso3'> {
  const iso2 = ISO2_BY_NUTS[nuts] ?? nuts
  const country = countriesByIso2.get(iso2)
  if (!country) {
    throw new Error(`No country "${iso2}" in the world countries basemap`)
  }
  return { nameEn: country.name, iso2, iso3: country.iso3 }
}

async function buildLevel(level: number): Promise<void> {
  const features = await downloadFeatures(`${SOURCE_BASE}/${level}.json`, 'nutsrg')
  const regions = features.map(({ geometry, properties }) => {
    const { id: nuts, na: name } = properties
    const country = level === 0 ? countryProps(nuts) : {}
    return toRegion(geometry, { id: nuts, name, ...country, nuts })
  })
  await writeBasemap(`nuts-${level}.json`, regions, QUANTIZATION)
}

await Promise.all(LEVELS.map(buildLevel))
