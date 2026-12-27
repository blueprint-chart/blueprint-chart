import * as d3 from 'd3'
import { measureMaxTextWidth, truncateToWidth } from '../../text-measure'
import type { MapContext } from './context'
import { emphasisMembers } from './emphasis'
import type { NamedPlace } from './named-places'
import type { SymbolExtent } from './symbol-shapes'

export type LabelPosition = 'C' | 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW'

type Point = [number, number]
type LabelSize = Pick<LabelBox, 'width' | 'height'>
type Bounds = Pick<MapContext, 'width' | 'height'>

export interface LabelCandidate {
  id: string
  /** Follows a label from scene to scene. Unique, unlike the id. */
  key?: string
  /** Position in the layers of the map, for a label that names a whole layer. */
  layerIndex?: number
  /** A line break stacks lines. */
  text: string
  anchor: Point
  priority: number
  fontSize?: number
  fontWeight?: number
  /** In order of preference. Only the center by default. */
  positions?: LabelPosition[]
  /** Distance in px between the anchor and the label, unless the position is the center. */
  offset?: number
  /** Room a mark that is not round takes around the anchor. The offset then starts from its edges. */
  extent?: SymbolExtent
  /** The mark as it is drawn. The offset then starts where the label no longer overlaps it. */
  mark?: LabelledMark
  /** The marks to keep clear of, its own aside. Unless its position is the center, a label without a line is nearest to its own mark. */
  marks?: LabelledMark[]
  /** Boxes the label must stay clear of, unless the position is the center. */
  avoid?: LabelBox[]
  /** Box of the labelled mark. A label in the center covers it, even when it is reserved. */
  markBox?: LabelBox
  /** Ids of the rows the labelled mark stands for, when there are several. */
  memberIds?: string[]
  /** False drops the label rather than moving it away from its anchor, linked by a line. */
  callout?: boolean
  /** Moves the label away and links it by a line even when there is room beside the anchor. */
  alwaysCallout?: boolean
  /** Always draws the label inside the map: shortened, at another position, or over others when there is no room left. */
  required?: boolean
  /** What the label names, for the background tiles not to name it again. */
  place?: NamedPlace
  color?: string
  /** Color of an outline that keeps the text readable over a busy ground. */
  halo?: string
  haloWidth?: number
}

export interface PlacedLabel {
  id: string
  text: string
  x: number
  /** Vertical middle of the label. */
  y: number
  textAnchor: 'start' | 'middle' | 'end'
  position: string
  /** From the anchor to the label, when it had to move away. */
  callout?: [Point, Point]
}

export interface LabelBox {
  x: number
  y: number
  width: number
  height: number
}

/** Zero when the box overlaps the mark. */
export type GapTo = (box: LabelBox) => number

/** How far a box moves in a direction before it no longer overlaps the mark. */
export type SlideOff = (box: LabelBox, direction: Point) => number

export interface LabelledMark {
  x: number
  y: number
  /** The farthest the mark goes from its point. */
  reach: number
  gapTo: GapTo
  slideOff: SlideOff
}

export interface Placement {
  candidate: LabelCandidate
  label: PlacedLabel
  box: LabelBox
}

export const LABEL_FONT_PX = 11
const LINE_HEIGHT = 1.2
const DEFAULT_OFFSET = 4
/** Extra distances to try, nearest first, once every position beside the anchor is taken. */
const DISPLACEMENTS = [0, 12, 24, 36, 48]
const CALLOUT_GAP = 2
/** Between two required labels on the same line, for them not to read as one. */
const NEIGHBOR_GAP = 4
const HALO_WIDTH = 5
export const TEXT_FILL = 'var(--bc-text-color, #555)'
/** Color of the ground of the map, opaque even when the chart is transparent. */
export const MAP_BACKGROUND = 'var(--bc-map-halo, #fff)'
/** Look of the labels an author places one by one. Their colors depend on the ground. */
export const AUTHORED_LABEL = { fontSize: 12, fontWeight: 600, haloWidth: 3, required: true }
export const POSITIONS_AROUND: LabelPosition[] = ['E', 'W', 'N', 'S', 'NE', 'NW', 'SE', 'SW']

const DIRECTIONS: Record<LabelPosition, Point> = {
  C: [0, 0],
  N: [0, -1],
  NE: [1, -1],
  E: [1, 0],
  SE: [1, 1],
  S: [0, 1],
  SW: [-1, 1],
  W: [-1, 0],
  NW: [-1, -1],
}

/** The overlay is new on each render, so its obstacles never outlive it. */
const obstaclesByOverlay = new WeakMap<SVGGElement, LabelBox[]>()
const placesByOverlay = new WeakMap<SVGGElement, NamedPlace[]>()

export function labelSize(text: string, fontSize = LABEL_FONT_PX, fontWeight?: number): LabelSize {
  const lines = text.split('\n')
  const width = measureMaxTextWidth(lines, fontSize, fontWeight)
  const height = lines.length * fontSize * LINE_HEIGHT
  return { width, height }
}

export function overlaps(a: LabelBox, b: LabelBox): boolean {
  const isAcross = a.x < b.x + b.width && b.x < a.x + a.width
  const isDown = a.y < b.y + b.height && b.y < a.y + a.height
  return isAcross && isDown
}

export function pointToBox([px, py]: Point, { x, y, width, height }: LabelBox): number {
  const across = Math.max(x - px, 0, px - x - width)
  const down = Math.max(y - py, 0, py - y - height)
  return Math.hypot(across, down)
}

function isWithin({ x, y, width, height }: LabelBox, bounds: Bounds): boolean {
  return x >= 0 && y >= 0 && x + width <= bounds.width && y + height <= bounds.height
}

function textAnchorOf(direction: number): PlacedLabel['textAnchor'] {
  if (direction === 0) {
    return 'middle'
  }
  return direction > 0 ? 'start' : 'end'
}

function moveBy([x, y]: Point, [dx, dy]: Point, distance: number): Point {
  const length = Math.hypot(dx, dy) || 1
  return [x + dx / length * distance, y + dy / length * distance]
}

/** The label touches the point by the side or the corner that faces it. */
function boxAt([x, y]: Point, [dx, dy]: Point, { width, height }: LabelSize): LabelBox {
  return {
    x: x + (dx - 1) / 2 * width,
    y: y + (dy - 1) / 2 * height,
    width,
    height,
  }
}

/** Where a label that does not have to move away touches its mark, the gap included. */
function nearestPoint({ anchor, offset = DEFAULT_OFFSET, extent, mark }: LabelCandidate, position: LabelPosition, size: LabelSize): Point {
  const direction = DIRECTIONS[position]
  if (position === 'C') {
    return anchor
  }
  if (mark) {
    const box = boxAt(anchor, direction, size)
    const unit = moveBy([0, 0], direction, 1)
    const distance = mark.slideOff(box, unit)
    return moveBy(anchor, direction, distance + offset)
  }
  if (!extent) {
    return moveBy(anchor, direction, offset)
  }
  const [x, y] = anchor
  const [dx, dy] = direction
  const reach = dy < 0 ? extent.top : extent.bottom
  return [x + dx * (extent.halfWidth + offset), y + dy * (reach + offset)]
}

function placeAt(candidate: LabelCandidate, position: LabelPosition, displacement: number, size: LabelSize, nearest: Point): Placement {
  const { id, text, anchor } = candidate
  const direction = DIRECTIONS[position]
  const [dx] = direction
  const point = moveBy(nearest, direction, displacement)
  const box = boxAt(point, direction, size)
  const label: PlacedLabel = { id, text, x: point[0], y: box.y + size.height / 2, textAnchor: textAnchorOf(dx), position }
  if (displacement > 0) {
    const end = moveBy(nearest, direction, displacement - CALLOUT_GAP)
    label.callout = [anchor, end]
  }
  return { candidate, label, box }
}

function displacementsOf({ callout, alwaysCallout }: LabelCandidate): number[] {
  if (alwaysCallout) {
    return DISPLACEMENTS.slice(1)
  }
  return callout === false ? [0] : DISPLACEMENTS
}

function* placementsOf(candidate: LabelCandidate): Generator<Placement> {
  const { text, fontSize, fontWeight, positions = ['C'] } = candidate
  const size = labelSize(text, fontSize, fontWeight)
  const nearestPoints = new Map<LabelPosition, Point>()
  for (const displacement of displacementsOf(candidate)) {
    for (const position of positions) {
      if (position !== 'C' || displacement === 0) {
        const nearest = nearestPoints.get(position) ?? nearestPoint(candidate, position, size)
        nearestPoints.set(position, nearest)
        yield placeAt(candidate, position, displacement, size, nearest)
      }
    }
  }
}

/** The other marks a label can come too close to, wherever it ends up. */
function marksInReach(candidate: LabelCandidate): LabelledMark[] {
  const { anchor: [x, y], text, fontSize, fontWeight, offset = DEFAULT_OFFSET, mark, marks = [] } = candidate
  const { width, height } = labelSize(text, fontSize, fontWeight)
  const displacements = displacementsOf(candidate)
  const farthestStart = (mark?.reach ?? 0) + offset + Math.max(...displacements)
  const reach = farthestStart + Math.hypot(width, height) + offset
  return marks.filter(other => other !== mark && Math.hypot(other.x - x, other.y - y) <= reach + other.reach)
}

/** The outline is only measured when the mark could reach that close to the box. */
function isFartherThan({ x, y, reach, gapTo }: LabelledMark, box: LabelBox, gap: number): boolean {
  return pointToBox([x, y], box) - reach > gap || gapTo(box) > gap
}

function isClearOfMarks({ candidate, label, box }: Placement, others: LabelledMark[]): boolean {
  const { offset = DEFAULT_OFFSET, mark } = candidate
  if (label.position === 'C') {
    return true
  }
  const ownGap = mark?.gapTo(box) ?? offset
  // A line tells which mark a label belongs to once it had to move away.
  const minGap = label.callout ? offset : ownGap
  return ownGap > 0 && others.every(other => isFartherThan(other, box, minGap))
}

function obstaclesOf({ candidate, label }: Placement, taken: LabelBox[]): LabelBox[] {
  const { avoid = [], markBox } = candidate
  if (label.position === 'C') {
    return taken.filter(box => box !== markBox)
  }
  return [...taken, ...avoid]
}

function shiftWithin(start: number, size: number, limit: number): number {
  const latest = Math.max(0, limit - size)
  const inside = d3.median([0, start, latest])!
  return inside - start
}

/** The same placement, slid along the edges it crosses. The callout follows the label. */
function slideInside({ candidate, label, box }: Placement, bounds: Bounds): Placement {
  const dx = shiftWithin(box.x, box.width, bounds.width)
  const dy = shiftWithin(box.y, box.height, bounds.height)
  const slid: PlacedLabel = { ...label, x: label.x + dx, y: label.y + dy }
  if (label.callout) {
    const [start, [endX, endY]] = label.callout
    slid.callout = [start, [endX + dx, endY + dy]]
  }
  return { candidate, label: slid, box: { ...box, x: box.x + dx, y: box.y + dy } }
}

function overlapArea(a: LabelBox, b: LabelBox): number {
  const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return Math.max(0, across) * Math.max(0, down)
}

/** The position of the author first, then any other. Covers as little as possible when there is no room left. */
function findRequiredPlacement(candidate: LabelCandidate, bounds: Bounds, taken: LabelBox[], isClear: (placement: Placement) => boolean): Placement | undefined {
  const preferred = [...placementsOf(candidate)]
  const others = [...placementsOf({ ...candidate, positions: POSITIONS_AROUND })]
  const slide = (placement: Placement) => slideInside(placement, bounds)
  const slidPreferred = preferred.map(slide)
  const slidOthers = others.map(slide)
  const clear = [...slidPreferred, ...others, ...slidOthers].find(isClear)
  const coveredBy = (placement: Placement) => {
    const obstacles = obstaclesOf(placement, taken)
    return d3.sum(obstacles, other => overlapArea(placement.box, other))
  }
  return clear ?? d3.least([...slidPreferred, ...slidOthers], coveredBy)
}

function findPlacement(candidate: LabelCandidate, bounds: Bounds, taken: LabelBox[]): Placement | undefined {
  const others = marksInReach(candidate)
  const isClear = (placement: Placement) => {
    const { box } = placement
    const obstacles = obstaclesOf(placement, taken)
    const isFree = isWithin(box, bounds) && !obstacles.some(other => overlaps(box, other))
    return isFree && isClearOfMarks(placement, others)
  }
  for (const placement of placementsOf(candidate)) {
    if (isClear(placement)) {
      return placement
    }
  }
  return candidate.required ? findRequiredPlacement(candidate, bounds, taken, isClear) : undefined
}

function withNeighborGap({ x, y, width, height }: LabelBox): LabelBox {
  return { x: x - NEIGHBOR_GAP, y, width: width + NEIGHBOR_GAP * 2, height }
}

function shorten(candidate: LabelCandidate, maxWidth: number): LabelCandidate {
  const { text, fontSize = LABEL_FONT_PX, fontWeight } = candidate
  const lines = text.split('\n').map(line => truncateToWidth(line, maxWidth, fontSize, '…', fontWeight))
  return { ...candidate, text: lines.join('\n') }
}

function arrangeLabels(candidates: LabelCandidate[], bounds: Bounds, obstacles: LabelBox[]): Placement[] {
  const placements: Placement[] = []
  const taken = [...obstacles]
  const byPriority = d3.sort(candidates, candidate => -candidate.priority)
  for (const candidate of byPriority) {
    const fitted = candidate.required ? shorten(candidate, bounds.width) : candidate
    const placement = findPlacement(fitted, bounds, taken)
    if (placement) {
      placements.push(placement)
      const room = candidate.required ? withNeighborGap(placement.box) : placement.box
      taken.push(room)
    }
  }
  return placements
}

/** Greedy placement, highest priority first. A label that fits nowhere is dropped. `obstacles` are boxes labels must avoid. */
export function placeLabels(candidates: LabelCandidate[], bounds: Bounds, obstacles: LabelBox[] = []): PlacedLabel[] {
  const placements = arrangeLabels(candidates, bounds, obstacles)
  return placements.map(({ label }) => label)
}

function drawCallout(group: SVGGElement, { id, callout }: PlacedLabel, { memberIds }: LabelCandidate, color: string): void {
  if (!callout) {
    return
  }
  const [[x1, y1], [x2, y2]] = callout
  d3.select(group)
    .append('line')
    .attr('class', 'bc-map__callout')
    .attr('data-label-id', id)
    .attr('data-emphasis-id', id)
    .attr('data-emphasis-members', emphasisMembers(memberIds))
    .attr('x1', x1)
    .attr('y1', y1)
    .attr('x2', x2)
    .attr('y2', y2)
    .attr('stroke', color)
}

function drawText(group: SVGGElement, { id, text, x, y, textAnchor }: PlacedLabel, { fontSize, fontWeight, halo, haloWidth, memberIds }: LabelCandidate, color: string): void {
  const lines = text.split('\n')
  const firstLineShift = 0.35 - (lines.length - 1) / 2 * LINE_HEIGHT
  const element = d3.select(group)
    .append('text')
    .attr('class', 'bc-map__label')
    .attr('data-label-id', id)
    .attr('data-emphasis-id', id)
    .attr('data-emphasis-members', emphasisMembers(memberIds))
    .attr('x', x)
    .attr('y', y)
    .attr('text-anchor', textAnchor)
    .attr('font-size', `${fontSize ?? LABEL_FONT_PX}px`)
    .attr('font-weight', fontWeight ?? null)
    .attr('fill', color)
  if (halo) {
    element
      .attr('stroke', halo)
      .attr('stroke-width', haloWidth ?? HALO_WIDTH)
      .attr('stroke-linejoin', 'round')
      .attr('paint-order', 'stroke')
  }
  element.selectAll('tspan')
    .data(lines)
    .join('tspan')
    .attr('x', x)
    .attr('dy', (_, index) => `${index === 0 ? firstLineShift : LINE_HEIGHT}em`)
    .text(line => line)
}

/** Keeps the labels drawn from now on off these boxes. */
export function reserveBoxes({ overlay }: Pick<MapContext, 'overlay'>, boxes: LabelBox[]): void {
  const obstacles = obstaclesByOverlay.get(overlay) ?? []
  obstaclesByOverlay.set(overlay, [...obstacles, ...boxes])
}

/** What the labels drawn so far name. */
export function namedPlaces({ overlay }: Pick<MapContext, 'overlay'>): NamedPlace[] {
  return placesByOverlay.get(overlay) ?? []
}

/** Places the labels that fit into the overlay. The layers of one render share their obstacles, so their labels never overlap. */
export function arrangeInOverlay(ctx: MapContext, candidates: LabelCandidate[]): Placement[] {
  const { overlay, width, height } = ctx
  const obstacles = obstaclesByOverlay.get(overlay) ?? []
  const placements = arrangeLabels(candidates, { width, height }, obstacles)
  const boxes = placements.map(({ box }) => box)
  reserveBoxes(ctx, boxes)
  const places = placements.map(({ candidate }) => candidate.place)
  const named = places.filter(place => place !== undefined)
  placesByOverlay.set(overlay, [...namedPlaces(ctx), ...named])
  return placements
}

export function drawPlacement(group: SVGGElement, { candidate, label }: Placement): void {
  const color = candidate.color ?? TEXT_FILL
  drawCallout(group, label, candidate, color)
  drawText(group, label, candidate, color)
}

export function drawLabels(ctx: MapContext, layerClass: string, candidates: LabelCandidate[]): PlacedLabel[] {
  if (ctx.flight) {
    return []
  }
  const placements = arrangeInOverlay(ctx, candidates)
  const group = d3.select(ctx.overlay)
    .append('g')
    .attr('class', layerClass)
    .attr('pointer-events', 'none')
    .node()!
  placements.forEach(placement => drawPlacement(group, placement))
  return placements.map(({ label }) => label)
}
