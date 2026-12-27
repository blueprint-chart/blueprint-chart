import * as d3 from 'd3'
import type { RegionProps } from './basemaps'
import { normalizeName } from './match'

type LonLat = [number, number]

/** What a label names: a region, or a point with the text of the label as its name. */
export type NamedPlace = GeoJSON.Feature<GeoJSON.Geometry, Pick<RegionProps, 'name' | 'iso2'>>

const EARTH_RADIUS_KM = 6371
/** Sources disagree on where the middle of a large city is. */
const SAME_POINT_KM = 20
/** In the tiles. A city may have the name of its region, but is another place. */
const REGION_CLASSES = ['country', 'state', 'province']

/** In every language of the tiles, whose properties are such as `name`, `name:fr` and `name_de`. */
function hasName({ properties }: GeoJSON.Feature, name: string): boolean {
  const entries = Object.entries(properties ?? {})
  const names = entries.filter(([key]) => key.startsWith('name'))
  return names.some(([, value]) => normalizeName(String(value)) === name)
}

function isClose(a: LonLat, b: LonLat): boolean {
  return d3.geoDistance(a, b) * EARTH_RADIUS_KM < SAME_POINT_KM
}

/** The west is greater than the east across the antimeridian. */
function isWithin([[west, south], [east, north]]: [LonLat, LonLat], [lon, lat]: LonLat): boolean {
  const isAcross = west <= east ? lon >= west && lon <= east : lon >= west || lon <= east
  return isAcross && lat >= south && lat <= north
}

/** Tells whether a point of the tiles is the place a label already names. */
export function placeMatcher({ geometry, properties }: NamedPlace): (place: GeoJSON.Feature<GeoJSON.Point>) => boolean {
  const name = normalizeName(properties.name)
  if (geometry.type === 'Point') {
    const point = geometry.coordinates as LonLat
    return place => isClose(point, place.geometry.coordinates as LonLat) && hasName(place, name)
  }
  // The outline is too coarse to hold the point of every country.
  const bounds = d3.geoBounds(geometry)
  return (place) => {
    const { class: placeClass, iso_a2: code } = place.properties ?? {}
    if (!REGION_CLASSES.includes(placeClass) || !isWithin(bounds, place.geometry.coordinates as LonLat)) {
      return false
    }
    const hasCode = code !== undefined && code === properties.iso2
    return hasCode || hasName(place, name)
  }
}
