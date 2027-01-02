import * as d3 from 'd3'
import type { RegionFeature } from './basemaps'
import type { MapContext } from './context'
import { mapInk } from './ink'
import { areCrossing, arrangeInOverlay, crosses, overlaps, POSITIONS_AROUND, type LabelBox, type LabelCandidate, type LabelledMark, type Line, type Placement } from './labels'
import { contains, projectedRings } from './region-labels'
import { tiltPoint } from './tilt'

type Point = [number, number]

export interface LinkedLabel {
  feature: RegionFeature
  text: string
  /** Whether the text holds the name of the region. */
  hasName: boolean
  /** Where the line starts, in the overlay. */
  anchor: Point
}

interface Ring {
  points: Point[]
  /** Much faster to check than the outline of each island. */
  bounds: LabelBox
}

/** A region as it is seen in the overlay. */
interface Outline {
  /** Only traced for the regions near a label. */
  ringsOf: () => Ring[]
  bounds: LabelBox
}

/** With more regions to label than this, the lines would hide the map. */
const MAX_LABELLED_REGIONS = 60
/** With more regions on the map than this, looking for clear lines takes too long. */
const MAX_REGIONS = 1000
/** In px. A longer line is harder to follow than a short text inside the region. */
const MAX_LINE_LENGTH = 60
/** Distance in px between two tries to move a label off its region. */
const SLIDE_STEP = 2

function boundsOf(points: Point[]): LabelBox {
  const [left = 0, right = 0] = d3.extent(points, ([x]) => x)
  const [top = 0, bottom = 0] = d3.extent(points, ([, y]) => y)
  return { x: left, y: top, width: right - left, height: bottom - top }
}

function outlineOf(ctx: MapContext, feature: RegionFeature): Outline {
  const { config, width, height, path, readerTransform } = ctx
  const toScreen = (point: Point): Point => {
    const upright = tiltPoint(point, config.view.tilt, [width, height])
    return readerTransform.apply(upright)
  }
  let rings: Ring[] | undefined
  const trace = (): Ring[] => {
    const outlines = projectedRings(ctx, feature.geometry).map(ring => ring.map(toScreen))
    return outlines.map(points => ({ points, bounds: boundsOf(points) }))
  }
  const ringsOf = () => {
    rings ??= trace()
    return rings
  }
  const corners = path.bounds(feature).map(toScreen)
  return { ringsOf, bounds: boundsOf(corners) }
}

function someEdge({ points }: Ring, test: (edge: Line) => boolean): boolean {
  return points.some((start, index) => {
    const end = points[(index + 1) % points.length]
    return test([start, end])
  })
}

function isUnder({ ringsOf, bounds }: Outline, box: LabelBox): boolean {
  if (!overlaps(bounds, box)) {
    return false
  }
  const near = ringsOf().filter(ring => overlaps(ring.bounds, box))
  const isBorderInside = near.some(ring => someEdge(ring, edge => crosses(edge, box)))
  return isBorderInside || contains(near.map(({ points }) => points), [box.x, box.y])
}

function isOnLine({ ringsOf, bounds }: Outline, line: Line): boolean {
  if (!crosses(line, bounds)) {
    return false
  }
  const near = ringsOf().filter(ring => crosses(line, ring.bounds))
  return near.some(ring => someEdge(ring, edge => areCrossing(line, edge)))
}

function toMark(outline: Outline): LabelledMark {
  const { x, y, width, height } = outline.bounds
  const reach = Math.hypot(width, height) / 2
  return {
    x: x + width / 2,
    y: y + height / 2,
    reach,
    gapTo: box => isUnder(outline, box) ? 0 : Infinity,
    slideOff: (box, [dx, dy]) => {
      const distances = d3.range(0, MAX_LINE_LENGTH, SLIDE_STEP)
      const isOff = (distance: number) => !isUnder(outline, { ...box, x: box.x + dx * distance, y: box.y + dy * distance })
      return distances.find(isOff) ?? MAX_LINE_LENGTH
    },
    isCrossedBy: line => isOnLine(outline, line),
  }
}

/** Writes labels off every region, each linked to its own by a line that crosses no other. Leaves out those without room. */
export function placeRegionCallouts(ctx: MapContext, labels: LinkedLabel[], regions: RegionFeature[], avoid: LabelBox[]): Placement[] {
  const isTooMany = labels.length > MAX_LABELLED_REGIONS || regions.length > MAX_REGIONS
  if (labels.length === 0 || isTooMany) {
    return []
  }
  const marks = new Map(regions.map(feature => [feature, toMark(outlineOf(ctx, feature))]))
  const allMarks = [...marks.values()]
  const ink = mapInk(ctx)
  const candidates = labels.map(({ feature, text, hasName, anchor }): LabelCandidate => ({
    id: feature.properties.id,
    text,
    anchor,
    priority: ctx.path.area(feature),
    place: hasName ? feature : undefined,
    positions: POSITIONS_AROUND,
    alwaysCallout: true,
    maxCallout: MAX_LINE_LENGTH,
    mark: marks.get(feature),
    marks: allMarks,
    avoid,
    color: ink.color,
    halo: ink.halo,
  }))
  return arrangeInOverlay(ctx, candidates)
}
