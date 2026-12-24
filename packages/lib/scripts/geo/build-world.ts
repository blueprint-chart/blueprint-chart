import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { topology } from 'topojson-server'

const SOURCE_URL = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_110m_admin_0_countries.geojson'
const OUTPUT_FILE = resolve(import.meta.dirname, '../../geo/world-countries.json')
const QUANTIZATION = 1e5
const ISO2_CODE = /^[A-Z]{2}$/
const ISO3_CODE = /^[A-Z]{3}$/

type SourceProperties = Record<string, string>

function toRegionProperties(source: SourceProperties) {
  const iso2 = [source.ISO_A2, source.ISO_A2_EH].find(code => ISO2_CODE.test(code))
  const iso3 = [source.ISO_A3, source.ADM0_A3].find(code => ISO3_CODE.test(code))
  return { id: iso3, name: source.NAME, iso2, iso3 }
}

function toRegion(country: GeoJSON.Feature<GeoJSON.Geometry, SourceProperties>) {
  const properties = toRegionProperties(country.properties)
  return { type: 'Feature', properties, geometry: country.geometry }
}

const response = await fetch(SOURCE_URL)
if (!response.ok) {
  throw new Error(`Could not download ${SOURCE_URL}: ${response.status}`)
}
const countries = await response.json()
const regions = { type: 'FeatureCollection', features: countries.features.map(toRegion) }
const world = topology({ regions }, QUANTIZATION)
await mkdir(dirname(OUTPUT_FILE), { recursive: true })
await writeFile(OUTPUT_FILE, `${JSON.stringify(world)}\n`)
console.log(`Wrote ${regions.features.length} regions to ${OUTPUT_FILE}`)
