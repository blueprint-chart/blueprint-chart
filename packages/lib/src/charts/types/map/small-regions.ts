import * as d3 from 'd3'
import type { RegionFeature } from './basemaps'
import type { MapContext } from './context'
import { regionCentre } from './region-labels'
import { groundRect } from './tilt'

type Point = [number, number]

interface SmallRegion {
  /** On its largest island. */
  lonLat: Point
  /** In steradians. */
  area: number
}

const WORLD_BASEMAP = 'world-countries'
/** In pixels of the screen. Larger dots would hide each other in the Caribbean. */
const DOT_RADIUS = 3
const EARTH_RADIUS_KM = 6371
/** Larger countries keep their shape, even on a phone. */
const MAX_AREA_KM2 = 4000

/** The regions of a basemap outlive its renders. */
const smallRegions = new WeakMap<RegionFeature, SmallRegion | undefined>()

function measureRegion(feature: RegionFeature): SmallRegion | undefined {
  const area = d3.geoArea(feature)
  const isSmall = area * EARTH_RADIUS_KM ** 2 < MAX_AREA_KM2
  const lonLat = isSmall ? regionCentre(feature) : undefined
  return lonLat && { lonLat, area }
}

function smallRegionOf(feature: RegionFeature): SmallRegion | undefined {
  if (!smallRegions.has(feature)) {
    smallRegions.set(feature, measureRegion(feature))
  }
  return smallRegions.get(feature)
}

/** On the plane, whose tilt makes the dot round again. */
function dotHeight({ config }: MapContext): number {
  const { height } = groundRect(config.view.tilt, [DOT_RADIUS, DOT_RADIUS])
  return height
}

/** Where a dot stands for a region too small to be seen on a world map, on the plane. Undefined when its outline is large enough. */
export function regionDot(ctx: MapContext, feature: RegionFeature): Point | undefined {
  const { basemap, projection, path } = ctx
  const region = basemap?.entry.id === WORLD_BASEMAP ? smallRegionOf(feature) : undefined
  if (!region) {
    return undefined
  }
  const drawnArea = region.area * projection.scale() ** 2
  const [x, y] = path.centroid({ type: 'Point', coordinates: region.lonLat })
  const isInSight = Number.isFinite(x) && Number.isFinite(y)
  const dotArea = Math.PI * DOT_RADIUS * dotHeight(ctx)
  return isInSight && drawnArea < dotArea ? [x, y] : undefined
}

/** The outline of a region with data, or its dot. */
export function regionOutline(ctx: MapContext, feature: RegionFeature): string {
  const dot = regionDot(ctx, feature)
  if (!dot) {
    return ctx.path(feature) ?? ''
  }
  const [x, y] = dot
  const left = x - DOT_RADIUS
  const right = x + DOT_RADIUS
  const halfTurn = `A${DOT_RADIUS},${dotHeight(ctx)},0,1,1`
  return `M${right},${y}${halfTurn},${left},${y}${halfTurn},${right},${y}Z`
}
