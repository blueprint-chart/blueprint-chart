import { merge } from 'topojson-client'
import { topology } from 'topojson-server'
import { download, toRegion, writeBasemap } from './geo-files'

const SOURCE_URL = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_110m_admin_0_countries.geojson'
const QUANTIZATION = 1e5
/** Where Natural Earth files the islands that belong to no continent. */
const OPEN_OCEAN = 'Seven seas (open ocean)'

type Countries = GeoJSON.FeatureCollection<GeoJSON.Geometry, { CONTINENT: string }>
type MergeParameters = Parameters<typeof merge>

const countries = await download<Countries>(SOURCE_URL)
const world = topology({ countries }, QUANTIZATION) as unknown as MergeParameters[0]
const { geometries } = world.objects.countries as unknown as { geometries: { properties: { CONTINENT: string } }[] }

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
