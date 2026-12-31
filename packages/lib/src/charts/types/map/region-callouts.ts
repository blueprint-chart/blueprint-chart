import * as d3 from 'd3'
import type { RegionFeature } from './basemaps'
import type { MapContext } from './context'
import { mapInk } from './ink'
import { arrangeInOverlay, crosses, overlaps, POSITIONS_AROUND, type LabelBox, type LabelCandidate, type LabelledMark, type Line, type Placement } from './labels'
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

/** A region as it is seen in the overlay. */
interface Outline {
  rings: Point[][]
  bounds: LabelBox
}

/** With more regions to label than this, the lines would hide the map. */
const MAX_LABELLED_REGIONS = 60
/** In px. A longer line is harder to follow than a short text inside the region. */
const MAX_LINE_LENGTH = 60
/** Distance in px between two tries to move a label off its region. */
const SLIDE_STEP = 2

function boundsOf(rings: Point[][]): LabelBox {
  const points = rings.flat()
  const [left = 0, right = 0] = d3.extent(points, ([x]) => x)
  const [top = 0, bottom = 0] = d3.extent(points, ([, y]) => y)
  return { x: left, y: top, width: right - left, height: bottom - top }
}

function outlineOf(ctx: MapContext, { geometry }: RegionFeature): Outline {
  const { config, width, height, readerTransform } = ctx
  const toScreen = (point: Point): Point => {
    const upright = tiltPoint(point, config.view.tilt, [width, height])
    return readerTransform.apply(upright)
  }
  const rings = projectedRings(ctx, geometry).map(ring => ring.map(toScreen))
  return { rings, bounds: boundsOf(rings) }
}

function someEdge(rings: Point[][], test: (edge: Line) => boolean): boolean {
  return rings.some(ring => ring.some((start, index) => {
    const end = ring[(index + 1) % ring.length]
    return test([start, end])
  }))
}

function isUnder({ rings, bounds }: Outline, box: LabelBox): boolean {
  if (!overlaps(bounds, box)) {
    return false
  }
  const isBorderInside = someEdge(rings, edge => crosses(edge, box))
  return isBorderInside || contains(rings, [box.x, box.y])
}

/** On which side of a line a point is: positive, negative or zero. */
function sideOf([[x1, y1], [x2, y2]]: Line, [x, y]: Point): number {
  return Math.sign((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1))
}

function areCrossing(a: Line, b: Line): boolean {
  const isAcrossB = sideOf(b, a[0]) !== sideOf(b, a[1])
  const isAcrossA = sideOf(a, b[0]) !== sideOf(a, b[1])
  return isAcrossA && isAcrossB
}

function isOnLine({ rings, bounds }: Outline, line: Line): boolean {
  return crosses(line, bounds) && someEdge(rings, edge => areCrossing(line, edge))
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
  if (labels.length === 0 || labels.length > MAX_LABELLED_REGIONS) {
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
