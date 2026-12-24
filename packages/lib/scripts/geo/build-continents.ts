import { merge } from 'topojson-client'
import { topology } from 'topojson-server'
import { download, toRegion, writeBasemap } from './geo-files'

const SOURCE_URL = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_110m_admin_0_countries.geojson'
const QUANTIZATION = 1e5
/** Where Natural Earth files the islands that belong to no continent. */
const OPEN_OCEAN = 'Seven seas (open ocean)'
/** Between French Guiana and mainland France. */
const MID_ATLANTIC_LONGITUDE = -30

interface CountryProperties {
  ADM0_A3: string
  CONTINENT: string
}

type Country = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, CountryProperties>
type Countries = GeoJSON.FeatureCollection<Country['geometry'], CountryProperties>
type MergeParameters = Parameters<typeof merge>

function isInSouthAmerica([outerRing]: GeoJSON.Position[][]): boolean {
  const [longitude] = outerRing[0]
  return longitude < MID_ATLANTIC_LONGITUDE
}

function toCountry(coordinates: GeoJSON.Position[][][], properties: CountryProperties): Country {
  return { type: 'Feature', properties, geometry: { type: 'MultiPolygon', coordinates } }
}

/** Natural Earth files French Guiana under France, so under Europe. */
function splitFrenchGuiana(country: Country): Country[] {
  const { geometry, properties } = country
  if (properties.ADM0_A3 !== 'FRA' || geometry.type !== 'MultiPolygon') {
    return [country]
  }
  const guiana = geometry.coordinates.filter(isInSouthAmerica)
  const mainland = geometry.coordinates.filter(polygon => !isInSouthAmerica(polygon))
  return [
    toCountry(mainland, properties),
    toCountry(guiana, { ...properties, CONTINENT: 'South America' }),
  ]
}

const source = await download<Countries>(SOURCE_URL)
const countries: Countries = { type: 'FeatureCollection', features: source.features.flatMap(splitFrenchGuiana) }
const world = topology({ countries }, QUANTIZATION) as unknown as MergeParameters[0]
const { geometries } = world.objects.countries as unknown as { geometries: { properties: CountryProperties }[] }

function dissolve(name: string) {
  const members = geometries.filter(({ properties }) => properties.CONTINENT === name)
  const outline = merge(world, members as unknown as MergeParameters[1])
  const id = name.toLowerCase().replaceAll(' ', '-')
  return toRegion(outline, { id, name })
}

const continents = new Set(geometries.map(({ properties }) => properties.CONTINENT))
continents.delete(OPEN_OCEAN)
const regions = [...continents].sort().map(dissolve)
await writeBasemap('continents.json', regions, QUANTIZATION)
