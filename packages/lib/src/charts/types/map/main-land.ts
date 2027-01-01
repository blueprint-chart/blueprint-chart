import * as d3 from 'd3'
import type { ChartOptions } from '../../types'
import type { Basemap, LonLatBox, RegionFeature } from './basemaps'
import { layersOf, parseLonLat, type MapConfig } from './config'
import { findRegion } from './match'
import { pointArea } from './projection'

type LonLat = [number, number]

export interface DataExtent {
  regionIds: string[]
  points: LonLat[]
}

const ANTARCTICA_IDS = ['ATA', 'antarctica']
/** South of every other land. */
const ANTARCTICA_NORTH = -60

function isInside([[west, south], [east, north]]: LonLatBox, [lon, lat]: LonLat): boolean {
  return lon >= west && lon <= east && lat >= south && lat <= north
}

function middleOf([outline]: GeoJSON.Position[][]): LonLat {
  const [west, east] = d3.extent(outline, ([lon]) => lon)
  const [south, north] = d3.extent(outline, ([, lat]) => lat)
  return [(west! + east!) / 2, (south! + north!) / 2]
}

function partsOf({ geometry }: RegionFeature): GeoJSON.Position[][][] {
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates]
  }
  return geometry.type === 'MultiPolygon' ? geometry.coordinates : []
}

/** The parts of a region in the box. Undefined when its largest part is outside. */
function trimRegion(region: RegionFeature, box: LonLatBox): RegionFeature | undefined {
  const parts = partsOf(region)
  const inside = parts.filter(part => isInside(box, middleOf(part)))
  if (inside.length === parts.length) {
    return region
  }
  const largest = d3.greatest(parts, coordinates => d3.geoArea({ type: 'Polygon', coordinates }))
  if (!largest || !inside.includes(largest)) {
    return undefined
  }
  return { ...region, geometry: { type: 'MultiPolygon', coordinates: inside } }
}

/** The places a map says something about, besides its data rows. */
export function namedPlaces(config: MapConfig, { highlights = [], annotations = [] }: ChartOptions, { features }: Basemap): DataExtent {
  const annotated = annotations.flatMap(annotation => annotation.kind === 'point' ? [annotation.target] : [])
  const highlighted = highlights.map(({ target }) => target)
  const layered = config.layers.flatMap(({ target }) => target ? [target] : [])
  const names = [...annotated, ...highlighted, ...layered]
  const regions = names.map(name => findRegion(name, features))
  const regionIds = regions.flatMap(region => region ? [region.properties.id] : [])
  const markers = layersOf(config, 'marker').map(({ props }) => props.at)
  const points = [...annotated, ...markers].map(parseLonLat).filter(lonLat => lonLat !== undefined)
  return { regionIds, points }
}

/** What a map without a view frames: far from the main land, only the places it says something about. */
export function mainLand({ entry, features }: Basemap, { regionIds, points }: DataExtent): GeoJSON.FeatureCollection {
  const mainBox = entry.mainBox!
  const regions = features.flatMap((region) => {
    const isNamed = regionIds.includes(region.properties.id)
    const framed = trimRegion(region, mainBox) ?? (isNamed ? region : undefined)
    return framed ? [framed] : []
  })
  const distantPoints = points.filter(point => !isInside(mainBox, point))
  return { type: 'FeatureCollection', features: [...regions, ...distantPoints.map(pointArea)] }
}

/** Antarctica would show in the room left under a map framed without it. */
export function withoutAntarctica(basemap: Basemap, { regionIds, points }: DataExtent): Basemap {
  const isNamed = ANTARCTICA_IDS.some(id => regionIds.includes(id))
  const hasPoint = points.some(([, lat]) => lat < ANTARCTICA_NORTH)
  if (isNamed || hasPoint) {
    return basemap
  }
  const features = basemap.features.filter(({ properties }) => !ANTARCTICA_IDS.includes(properties.id))
  return { ...basemap, features, whole: basemap }
}
