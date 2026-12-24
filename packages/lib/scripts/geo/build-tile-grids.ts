import { readBasemap, toRegion, writeBasemap } from './geo-files'
import { EU_COUNTRIES, US_STATES, WORLD_COUNTRIES, type TileCell } from './tile-grids'
import type { RegionFeature, RegionProps } from '../../src/charts/types/map/basemaps'

/** Fine enough for every tile to keep the same area once rounded. */
const QUANTIZATION = 1e6
const SQUARE_GAP = 0.06
const HEXAGON_RADIUS = 1 / Math.sqrt(3)
const HEXAGON_ROW_HEIGHT = 1.5 * HEXAGON_RADIUS
/** Missing from the world countries basemap, which has the other codes. */
const ISO3_OF_MICROSTATES: Record<string, string> = { LI: 'LIE', MT: 'MLT' }

type Ring = [number, number][]
type TileShape = (cell: TileCell) => Ring

function squareRing({ col, row }: TileCell): Ring {
  const left = col + SQUARE_GAP / 2
  const top = row + SQUARE_GAP / 2
  const right = col + 1 - SQUARE_GAP / 2
  const bottom = row + 1 - SQUARE_GAP / 2
  return [[left, top], [right, top], [right, bottom], [left, bottom], [left, top]]
}

/** Pointy-top hexagon, one unit wide. */
function hexagonRing({ col, row }: TileCell): Ring {
  const x = col + (row % 2) / 2
  const y = row * HEXAGON_ROW_HEIGHT
  const shoulder = HEXAGON_RADIUS / 2
  return [
    [x, y - HEXAGON_RADIUS],
    [x + 0.5, y - shoulder],
    [x + 0.5, y + shoulder],
    [x, y + HEXAGON_RADIUS],
    [x - 0.5, y + shoulder],
    [x - 0.5, y - shoulder],
    [x, y - HEXAGON_RADIUS],
  ]
}

function toTiles(cells: TileCell[], shape: TileShape, regions: Map<string, RegionProps>): RegionFeature[] {
  return cells.map((cell) => {
    const properties = regions.get(cell.id)
    if (!properties) {
      throw new Error(`No region "${cell.id}" in the geographic basemap`)
    }
    return toRegion({ type: 'Polygon', coordinates: [shape(cell)] }, properties)
  })
}

const states = await readBasemap('us-states.json')
const europe = await readBasemap('nuts-0.json')
const countries = await readBasemap('world-countries.json')

const statesByPostalCode = new Map(states.map(state => [state.iso2!, state]))
const countriesById = new Map(countries.map(country => [country.id, country]))
const iso3ByIso2 = new Map(countries.map(({ iso2, iso3 }) => [iso2, iso3]))
const europeById = new Map(europe.map((country) => {
  const iso3 = iso3ByIso2.get(country.iso2) ?? ISO3_OF_MICROSTATES[country.id]
  return [country.id, { ...country, iso3 }]
}))

const hexagons = toTiles(US_STATES, hexagonRing, statesByPostalCode)
const europeTiles = toTiles(EU_COUNTRIES, squareRing, europeById)
const worldTiles = toTiles(WORLD_COUNTRIES, squareRing, countriesById)
await writeBasemap('us-states-hex.json', hexagons, QUANTIZATION)
await writeBasemap('eu-countries-tiles.json', europeTiles, QUANTIZATION)
await writeBasemap('world-countries-tiles.json', worldTiles, QUANTIZATION)
