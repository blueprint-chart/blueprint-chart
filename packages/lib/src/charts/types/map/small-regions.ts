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

/** The dots of a map, and the view they were placed in. */
interface SpreadDots {
  view: string
  features: RegionFeature[]
  places: Map<RegionFeature, Point>
}

const WORLD_BASEMAP = 'world-countries'
/** In pixels of the screen. */
export const DOT_RADIUS = 3
/** Enough to part the islands of the eastern Caribbean on a phone. */
const MAX_SPREAD_PASSES = 50
/** In pixels. */
const MIN_OVERLAP = 0.05
const EARTH_RADIUS_KM = 6371
/** Larger countries keep their shape, even on a phone. */
const MAX_AREA_KM2 = 4000

/** The regions of a basemap outlive its renders. */
const smallRegions = new WeakMap<RegionFeature, SmallRegion | undefined>()

/** A projection moves with the reader: its dots only hold for one view. */
const dotsByProjection = new WeakMap<d3.GeoProjection, SpreadDots>()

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

/** The area of a dot on the plane. */
function dotArea(ctx: MapContext): number {
  return Math.PI * DOT_RADIUS * dotHeight(ctx)
}

/** Where the region of a dot is, on the plane. Undefined when it is out of sight, or when its outline is large enough. */
function dotPlace(ctx: MapContext, feature: RegionFeature): Point | undefined {
  const { projection, path } = ctx
  const region = smallRegionOf(feature)
  if (!region) {
    return undefined
  }
  const drawnArea = region.area * projection.scale() ** 2
  const [x, y] = path.centroid({ type: 'Point', coordinates: region.lonLat })
  const isInSight = Number.isFinite(x) && Number.isFinite(y)
  return isInSight && drawnArea < dotArea(ctx) ? [x, y] : undefined
}

/** Moves two dots that overlap away from each other, until they touch. */
function partDots(a: Point, b: Point, stretch: number): boolean {
  const gapX = b[0] - a[0]
  const gapY = (b[1] - a[1]) / stretch
  const distance = Math.hypot(gapX, gapY)
  const overlap = 2 * DOT_RADIUS - distance
  if (distance === 0 || overlap < MIN_OVERLAP) {
    return false
  }
  const share = overlap / distance / 2
  const moveX = gapX * share
  const moveY = gapY * share * stretch
  a[0] -= moveX
  a[1] -= moveY
  b[0] += moveX
  b[1] += moveY
  return true
}

/** Dots without data count too, so that the others keep their place from one scene to the next. */
function spreadDots(ctx: MapContext, features: RegionFeature[]): Map<RegionFeature, Point> {
  const places = new Map<RegionFeature, Point>()
  for (const feature of features) {
    const place = dotPlace(ctx, feature)
    if (place) {
      places.set(feature, place)
    }
  }
  const points = [...places.values()]
  const pairs = points.flatMap((a, index) => points.slice(index + 1).map((b): [Point, Point] => [a, b]))
  const stretch = dotHeight(ctx) / DOT_RADIUS
  for (let pass = 0; pass < MAX_SPREAD_PASSES; pass++) {
    const parted = pairs.filter(([a, b]) => partDots(a, b, stretch))
    if (parted.length === 0) {
      break
    }
  }
  return places
}

function dotsInView(ctx: MapContext, features: RegionFeature[]): Map<RegionFeature, Point> {
  const { projection, config } = ctx
  const view = [projection.scale(), projection.translate(), projection.center?.(), projection.rotate?.(), config.view.tilt].join()
  const known = dotsByProjection.get(projection)
  if (known?.view === view && known.features === features) {
    return known.places
  }
  const places = spreadDots(ctx, features)
  dotsByProjection.set(projection, { view, features, places })
  return places
}

/** Where a dot stands for a region too small to be seen on a world map, on the plane. Undefined when its outline is large enough. */
export function regionDot(ctx: MapContext, feature: RegionFeature): Point | undefined {
  const { basemap } = ctx
  return basemap?.entry.id === WORLD_BASEMAP ? dotsInView(ctx, basemap.features).get(feature) : undefined
}

/** Whether a dot could hide the outline of a region. */
export function isSmallerThanDot(ctx: MapContext, feature: RegionFeature): boolean {
  return ctx.path.area(feature) < dotArea(ctx)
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
