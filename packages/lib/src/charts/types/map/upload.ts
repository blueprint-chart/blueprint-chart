import { geoArea } from 'd3'
import { feature } from 'topojson-client'
import { numberRepeatedLabels } from '../../parse-data'
import type { RegionFeature } from './basemaps'
import { byteSize, encodeWithin } from './simplify'

const DEFAULT_MAX_BYTES = 200_000
const NAME_PROPERTIES = ['name', 'NAME', 'Name', 'nom', 'NOM', 'label', 'shapeName']
const NOT_GEOMETRY = 'This file is not GeoJSON or TopoJSON.'
const HEMISPHERE_AREA = 2 * Math.PI
/** Data that spans the antimeridian may count longitudes from 0 to 360. */
const MAX_LONGITUDE = 360
const MAX_LATITUDE = 90
const MAX_CACHED_GEOMETRIES = 8

const COORDINATE_DEPTH: Record<string, number> = {
  Point: 0,
  MultiPoint: 1,
  LineString: 1,
  MultiLineString: 2,
  Polygon: 2,
  MultiPolygon: 3,
}

export interface ImportedGeometry {
  topojson: string
  featureCount: number
  kind: 'polygons' | 'lines' | 'points' | 'mixed'
  nameProperty?: string
  bytes: number
  warnings: string[]
}

export class GeometryImportError extends Error {
  override name = 'GeometryImportError'
}

type Topology = Parameters<typeof feature>[0]
type SourceFeature = GeoJSON.Feature<GeoJSON.Geometry | null>
type ShapedFeature = GeoJSON.Feature<GeoJSON.Geometry>
type SourceFile = Topology | GeoJSON.FeatureCollection<GeoJSON.Geometry | null> | SourceFeature | GeoJSON.Geometry

/** Oldest first. */
const featuresByTopojson = new Map<string, RegionFeature[]>()

function parseJson(text: string): SourceFile {
  try {
    return JSON.parse(text)
  }
  catch (cause) {
    throw new GeometryImportError('This file is not valid JSON.', { cause })
  }
}

/** Untrusted input can be malformed at any depth: what breaks while reading it is reported as one error. */
function readOrRefuse<T>(read: () => T): T {
  try {
    return read()
  }
  catch (cause) {
    if (cause instanceof GeometryImportError) {
      throw cause
    }
    throw new GeometryImportError(NOT_GEOMETRY, { cause })
  }
}

function positionsAt(coordinates: unknown, depth: number): GeoJSON.Position[] {
  if (!Array.isArray(coordinates)) {
    throw new GeometryImportError(NOT_GEOMETRY)
  }
  if (depth > 0) {
    return coordinates.flatMap(item => positionsAt(item, depth - 1))
  }
  const [longitude, latitude] = coordinates
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    throw new GeometryImportError(NOT_GEOMETRY)
  }
  return [[longitude, latitude]]
}

function positionsOf(geometry: GeoJSON.Geometry): GeoJSON.Position[] {
  if (geometry.type === 'GeometryCollection') {
    return geometry.geometries.flatMap(positionsOf)
  }
  const depth = COORDINATE_DEPTH[geometry.type]
  if (depth === undefined) {
    throw new GeometryImportError(NOT_GEOMETRY)
  }
  return positionsAt(geometry.coordinates, depth)
}

function isOnEarth([longitude, latitude]: GeoJSON.Position): boolean {
  return Math.abs(longitude) <= MAX_LONGITUDE && Math.abs(latitude) <= MAX_LATITUDE
}

function hasShape(source: SourceFeature): source is ShapedFeature {
  const positions = source.geometry ? positionsOf(source.geometry) : []
  if (!positions.every(isOnEarth)) {
    throw new GeometryImportError('Coordinates are not longitude/latitude (WGS 84). Reproject the file first.')
  }
  return positions.length > 0
}

function topologyFeatures(topology: Topology): SourceFeature[] {
  const [layer] = Object.keys(topology.objects)
  if (layer === undefined) {
    return []
  }
  const decoded = feature(topology, layer) as SourceFeature | GeoJSON.FeatureCollection
  return decoded.type === 'FeatureCollection' ? decoded.features : [decoded]
}

function sourceFeatures(source: SourceFile): SourceFeature[] {
  switch (source.type) {
    case 'Topology': return topologyFeatures(source)
    case 'FeatureCollection': return source.features
    case 'Feature': return [source]
    default: return [{ type: 'Feature', properties: {}, geometry: source }]
  }
}

function shapedFeatures(source: SourceFile): ShapedFeature[] {
  const features = sourceFeatures(source).filter(hasShape)
  if (features.length === 0) {
    throw new GeometryImportError('This file has no features.')
  }
  return features
}

function textOf(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function findNameProperty(features: ShapedFeature[], requested?: string): string | undefined {
  const entries = features.flatMap(({ properties }) => Object.entries(properties ?? {}))
  const filledKeys = new Set(entries.filter(([, value]) => textOf(value)).map(([key]) => key))
  const candidates = requested ? [requested, ...NAME_PROPERTIES] : NAME_PROPERTIES
  const known = candidates.find(key => filledKeys.has(key))
  const firstText = entries.find(([, value]) => typeof value === 'string' && value.trim())
  return known ?? firstText?.[0]
}

/** Ids and names are made unique: regions are joined by id, and rows are matched by name. */
function toRegions(features: ShapedFeature[], nameProperty = ''): RegionFeature[] {
  const sourceIds = features.map(({ id, properties }, i) => textOf(id ?? properties?.id) || `region-${i + 1}`)
  const ids = numberRepeatedLabels(sourceIds)
  const sourceNames = features.map(({ properties }, i) => textOf(properties?.[nameProperty]) || ids[i])
  const names = numberRepeatedLabels(sourceNames)
  return features.map(({ geometry }, i) => ({
    type: 'Feature',
    id: ids[i],
    properties: { id: ids[i], name: names[i] },
    geometry,
  }))
}

export function geometryKinds(geometry: GeoJSON.Geometry): ImportedGeometry['kind'][] {
  if (geometry.type === 'GeometryCollection') {
    return geometry.geometries.flatMap(geometryKinds)
  }
  if (geometry.type.endsWith('Polygon')) {
    return ['polygons']
  }
  return geometry.type.endsWith('Point') ? ['points'] : ['lines']
}

function commonKind(features: ShapedFeature[]): ImportedGeometry['kind'] {
  const kinds = new Set(features.flatMap(({ geometry }) => geometryKinds(geometry)))
  const [kind] = kinds
  return kinds.size === 1 ? kind : 'mixed'
}

function sourceWarnings(source: SourceFile, featureCount: number): string[] {
  const warnings: string[] = []
  const layers = source.type === 'Topology' ? Object.keys(source.objects) : []
  if (layers.length > 1) {
    warnings.push(`This file has several layers. Only "${layers[0]}" was imported.`)
  }
  const emptyCount = sourceFeatures(source).length - featureCount
  if (emptyCount === 1) {
    warnings.push('1 feature without a shape was left out.')
  }
  if (emptyCount > 1) {
    warnings.push(`${emptyCount} features without a shape were left out.`)
  }
  return warnings
}

/** Accepts GeoJSON (FeatureCollection, Feature, Geometry) or TopoJSON text. Simplifies until the output is at most `maxBytes` (default 200_000). */
export function importGeometry(text: string, options: { maxBytes?: number, nameProperty?: string } = {}): ImportedGeometry {
  const { maxBytes = DEFAULT_MAX_BYTES } = options
  const source = parseJson(text)
  const budget = `${maxBytes / 1000} KB`
  return readOrRefuse(() => {
    const features = shapedFeatures(source)
    const nameProperty = findNameProperty(features, options.nameProperty)
    const warnings = sourceWarnings(source, features.length)
    const encoded = encodeWithin(toRegions(features, nameProperty), maxBytes)
    if (!encoded) {
      throw new GeometryImportError(`This file is too large to fit ${budget}, even simplified.`)
    }
    const { topojson, simplified } = encoded
    if (simplified) {
      warnings.push(`Geometry was simplified to fit ${budget}.`)
    }
    return { topojson, featureCount: features.length, kind: commonKind(features), nameProperty, bytes: byteSize(topojson), warnings }
  })
}

/** GeoJSON winds outer rings counterclockwise. d3 reads such a ring as the whole globe minus the region. */
function windRing(ring: GeoJSON.Position[], isHole: boolean): GeoJSON.Position[] {
  const area = geoArea({ type: 'Polygon', coordinates: [ring] })
  const coversGlobe = area > HEMISPHERE_AREA
  return coversGlobe === isHole ? ring : [...ring].reverse()
}

function windPolygon(rings: GeoJSON.Position[][]): GeoJSON.Position[][] {
  return rings.map((ring, i) => windRing(ring, i > 0))
}

function windGeometry(geometry: GeoJSON.Geometry): GeoJSON.Geometry {
  switch (geometry.type) {
    case 'Polygon': return { ...geometry, coordinates: windPolygon(geometry.coordinates) }
    case 'MultiPolygon': return { ...geometry, coordinates: geometry.coordinates.map(windPolygon) }
    case 'GeometryCollection': return { ...geometry, geometries: geometry.geometries.map(windGeometry) }
    default: return geometry
  }
}

function readTopojson(topojson: string): RegionFeature[] {
  const source = parseJson(topojson)
  return readOrRefuse(() => {
    if (source.type !== 'Topology') {
      throw new GeometryImportError(NOT_GEOMETRY)
    }
    const features = shapedFeatures(source)
    const regions = toRegions(features, findNameProperty(features))
    return regions.map(region => ({ ...region, geometry: windGeometry(region.geometry) }))
  })
}

/** Parses a stored topojson string into features with RegionProps. Throws GeometryImportError on bad input. */
export function geometryFeatures(topojson: string): RegionFeature[] {
  const cached = featuresByTopojson.get(topojson)
  if (cached) {
    return cached
  }
  const features = readTopojson(topojson)
  featuresByTopojson.set(topojson, features)
  if (featuresByTopojson.size > MAX_CACHED_GEOMETRIES) {
    const [oldest] = featuresByTopojson.keys()
    featuresByTopojson.delete(oldest)
  }
  return features
}
