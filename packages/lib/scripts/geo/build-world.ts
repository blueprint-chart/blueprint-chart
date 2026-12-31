import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { topology } from 'topojson-server'
import { download } from './geo-files'

const SOURCE_FOLDER = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson'
const COARSE_FILE = 'ne_110m_admin_0_countries.geojson'
/** The coarse file leaves out small states. */
const DETAILED_FILE = 'ne_50m_admin_0_countries.geojson'
const HONG_KONG = 'HKG'
const OUTPUT_FILE = resolve(import.meta.dirname, '../../geo/world-countries.json')
const QUANTIZATION = 1e5
const ISO2_CODE = /^[A-Z]{2}$/
const ISO3_CODE = /^[A-Z]{3}$/

type SourceProperties = Record<string, string>
type Country = GeoJSON.Feature<GeoJSON.Geometry, SourceProperties>

function toRegionProperties(source: SourceProperties) {
  const iso2 = [source.ISO_A2, source.ISO_A2_EH].find(code => ISO2_CODE.test(code))
  const iso3 = [source.ISO_A3, source.ADM0_A3].find(code => ISO3_CODE.test(code))
  return { id: iso3, name: source.NAME, iso2, iso3 }
}

function toRegion(country: Country) {
  const properties = toRegionProperties(country.properties)
  return { type: 'Feature', properties, geometry: country.geometry }
}

async function downloadCountries(file: string): Promise<Country[]> {
  const { features } = await download<{ features: Country[] }>(`${SOURCE_FOLDER}/${file}`)
  return features
}

function isState({ properties }: Country): boolean {
  return properties.TYPE === 'Sovereign country' || properties.ADM0_A3 === HONG_KONG
}

const countries = await downloadCountries(COARSE_FILE)
const detailedCountries = await downloadCountries(DETAILED_FILE)
const knownCodes = new Set(countries.map(({ properties }) => properties.ADM0_A3))
const smallStates = detailedCountries.filter(country => isState(country) && !knownCodes.has(country.properties.ADM0_A3))
// Last, to be drawn over the coarse outlines of the countries around them.
const features = [...countries, ...smallStates].map(toRegion)
const regions = { type: 'FeatureCollection', features }
const world = topology({ regions }, QUANTIZATION)
await mkdir(dirname(OUTPUT_FILE), { recursive: true })
await writeFile(OUTPUT_FILE, `${JSON.stringify(world)}\n`)
console.log(`Wrote ${features.length} regions to ${OUTPUT_FILE}`)
