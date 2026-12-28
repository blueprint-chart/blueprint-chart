import * as d3 from 'd3'
import type { RegionFeature } from './basemaps'

interface Part {
  coordinates: GeoJSON.Position[][]
  /** In steradians. */
  area: number
  /** A few points of the outline, which are enough to tell hundreds of kilometers. */
  outline: [number, number][]
  center: [number, number]
  /** From the center to the furthest point of the outline, in radians. */
  radius: number
}

const EARTH_RADIUS_KM = 6371
/** In radians, as d3 measures distances. */
const MIN_REACH = 500 / EARTH_RADIUS_KM
/** Large countries have parts further away, such as Alaska and Hawaii: the reach grows with the side of the main part. */
const REACH_PER_SIDE = 2
/** Beyond this share of the area, the parts are the country itself, as in an archipelago. */
const MAX_DISTANT_SHARE = 0.2
const MAX_OUTLINE_POINTS = 50

/** The regions of a basemap outlive its renders, and a detailed one takes a while to measure. */
const framedRegions = new WeakMap<RegionFeature, RegionFeature>()

function toPart(coordinates: GeoJSON.Position[][]): Part {
  const [ring] = coordinates
  const step = Math.ceil(ring.length / MAX_OUTLINE_POINTS)
  const outline = ring.filter((_, index) => index % step === 0) as [number, number][]
  const area = d3.geoArea({ type: 'Polygon', coordinates })
  const center = d3.geoCentroid({ type: 'MultiPoint', coordinates: outline })
  const radius = d3.max(outline, point => d3.geoDistance(center, point)) ?? 0
  return { coordinates, area, outline, center, radius }
}

function isWithin(reach: number, part: Part, other: Part): boolean {
  // Comparing every point of the hundreds of islands of a detailed basemap would freeze the page.
  const gap = d3.geoDistance(part.center, other.center) - part.radius - other.radius
  if (gap > reach) {
    return false
  }
  return part.outline.some(point => other.outline.some(otherPoint => d3.geoDistance(point, otherPoint) <= reach))
}

/** From the main part, one step after the other, so that a chain of islands stays whole. */
function partsAround(main: Part, parts: Part[]): Part[] {
  const mainSide = Math.sqrt(main.area)
  const reach = Math.max(MIN_REACH, REACH_PER_SIDE * mainSide)
  const near = [main]
  let others = parts.filter(part => part !== main)
  // The loop also visits the parts it adds.
  for (const part of near) {
    const reached = new Set(others.filter(other => isWithin(reach, part, other)))
    near.push(...reached)
    others = others.filter(other => !reached.has(other))
  }
  return near
}

function measureRegion(feature: RegionFeature): RegionFeature {
  const { geometry } = feature
  if (geometry.type !== 'MultiPolygon') {
    return feature
  }
  const parts = geometry.coordinates.map(toPart)
  const main = d3.greatest(parts, ({ area }) => area)
  if (!main) {
    return feature
  }
  const near = partsAround(main, parts)
  const nearArea = d3.sum(near, ({ area }) => area)
  const totalArea = d3.sum(parts, ({ area }) => area)
  const isArchipelago = nearArea < totalArea * (1 - MAX_DISTANT_SHARE)
  if (near.length === parts.length || isArchipelago) {
    return feature
  }
  const coordinates = near.map(part => part.coordinates)
  return { ...feature, geometry: { type: 'MultiPolygon', coordinates } }
}

/** The region without its small parts far from the others, such as French Guiana. The region itself when it has none. */
export function withoutDistantParts(feature: RegionFeature): RegionFeature {
  const framed = framedRegions.get(feature) ?? measureRegion(feature)
  framedRegions.set(feature, framed)
  return framed
}
