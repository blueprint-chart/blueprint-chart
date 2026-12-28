import * as d3 from 'd3'
import type { Ink } from '../../plugins/annotations'
import { measureMaxTextWidth, truncateToWidth } from '../../text-measure'
import type { MapContext } from './context'
import { emphasisMembers } from './emphasis'
import type { NamedPlace } from './named-places'
import type { SymbolExtent } from './symbol-shapes'

export type LabelPosition = 'C' | 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW'

type Point = [number, number]
export type Line = [Point, Point]
type LabelSize = Pick<LabelBox, 'width' | 'height'>
type Bounds = Pick<MapContext, 'width' | 'height'>
type InkAt = (point: Point) => Ink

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
  /** The marks to keep clear of, its own aside. Unless its position is the center, a label without a line is clearly nearest to its own mark. */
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
  /** Look of the label in the center, on its own mark. */
  inside?: Pick<LabelCandidate, 'color' | 'halo' | 'haloWidth'>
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
  callout?: Line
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

/** What the next labels and their lines keep off. */
interface Obstacles {
  /** What a line may not cross. */
  boxes: LabelBox[]
  /** What a label may not cover: the same boxes, with a gap beside the required labels. */
  rooms: LabelBox[]
  /** Callouts already placed. */
  lines: Line[]
}

export const LABEL_FONT_PX = 11
export const LABEL_LINE_HEIGHT = 1.2
const DEFAULT_OFFSET = 4
/** Extra distances to try, nearest first, once every position beside the anchor is taken. */
const DISPLACEMENTS = [0, 12, 24, 36, 48]
/** A label may also come a little nearer to its mark rather than let a line cross a box. */
const TIGHT_DISPLACEMENTS = [0, -2, 12, 24, 36, 48]
const CALLOUT_GAP = 2
/** How much nearer to its own mark than to any other a label without a line is, for nobody to confuse them. */
const OWN_MARK_MARGIN = 3
/** Between two required labels on the same line, for them not to read as one. */
const NEIGHBOR_GAP = 4
const NO_OBSTACLES: Obstacles = { boxes: [], rooms: [], lines: [] }
export const HALO_WIDTH = 5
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
const obstaclesByOverlay = new WeakMap<SVGGElement, Obstacles>()
const placesByOverlay = new WeakMap<SVGGElement, NamedPlace[]>()

function obstaclesOf({ overlay }: Pick<MapContext, 'overlay'>): Obstacles {
  return obstaclesByOverlay.get(overlay) ?? NO_OBSTACLES
}

export function labelSize(text: string, fontSize = LABEL_FONT_PX, fontWeight?: number): LabelSize {
  const lines = text.split('\n')
  const width = measureMaxTextWidth(lines, fontSize, fontWeight)
  const height = lines.length * fontSize * LABEL_LINE_HEIGHT
  return { width, height }
}

export function overlaps(a: LabelBox, b: LabelBox): boolean {
  const isAcross = a.x < b.x + b.width && b.x < a.x + a.width
  const isDown = a.y < b.y + b.height && b.y < a.y + a.height
  return isAcross && isDown
}

function contains({ x, y, width, height }: LabelBox, [px, py]: Point): boolean {
  return px > x && px < x + width && py > y && py < y + height
}

/** The part of the way from `start` to `end` that lies between `low` and `high`, as ratios. */
function ratiosBetween(start: number, end: number, low: number, high: number): [number, number] {
  const length = end - start
  if (length === 0) {
    const isInside = start > low && start < high
    return isInside ? [0, 1] : [1, 0]
  }
  const first = (low - start) / length
  const second = (high - start) / length
  return first < second ? [first, second] : [second, first]
}

export function crosses([[x1, y1], [x2, y2]]: Line, { x, y, width, height }: LabelBox): boolean {
  const [left, right] = ratiosBetween(x1, x2, x, x + width)
  const [top, bottom] = ratiosBetween(y1, y2, y, y + height)
  return Math.max(left, top, 0) < Math.min(right, bottom, 1)
}

function calloutsOf(placements: Placement[]): Line[] {
  const callouts = placements.map(({ label }) => label.callout)
  return callouts.filter(callout => callout !== undefined)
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

function displacementsOf({ callout, alwaysCallout }: LabelCandidate, displacements: number[]): number[] {
  if (alwaysCallout) {
    return displacements.filter(displacement => displacement > 0)
  }
  return callout === false ? [0] : displacements
}

function* placementsOf(candidate: LabelCandidate, displacements = DISPLACEMENTS): Generator<Placement> {
  const { text, fontSize, fontWeight, positions = ['C'] } = candidate
  const size = labelSize(text, fontSize, fontWeight)
  const nearestPoints = new Map<LabelPosition, Point>()
  for (const displacement of displacementsOf(candidate, displacements)) {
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
  const displacements = displacementsOf(candidate, DISPLACEMENTS)
  const farthestStart = (mark?.reach ?? 0) + offset + Math.max(...displacements)
  const reach = farthestStart + Math.hypot(width, height) + offset + OWN_MARK_MARGIN
  return marks.filter(other => other !== mark && Math.hypot(other.x - x, other.y - y) <= reach + other.reach)
}

/** The outline is only measured when the mark could reach that close to the box. */
function isFartherThan({ x, y, reach, gapTo }: LabelledMark, box: LabelBox, gap: number): boolean {
  return pointToBox([x, y], box) - reach > gap || gapTo(box) > gap
}

function isClearOfMarks({ candidate, label, box }: Placement): boolean {
  const { offset = DEFAULT_OFFSET, mark, marks = [] } = candidate
  if (label.position === 'C') {
    return true
  }
  const ownGap = mark?.gapTo(box) ?? offset
  // A line tells which mark a label belongs to once it had to move away.
  const minGap = label.callout ? offset : ownGap + OWN_MARK_MARGIN
  return ownGap > 0 && marks.every(other => isFartherThan(other, box, minGap))
}

function roomsToAvoid({ candidate, label }: Placement, { rooms }: Obstacles): LabelBox[] {
  const { avoid = [], markBox } = candidate
  if (label.position === 'C') {
    return rooms.filter(room => room !== markBox)
  }
  return [...rooms, ...avoid]
}

function isClearOfLines({ label, box }: Placement, { boxes, lines }: Obstacles): boolean {
  if (lines.some(line => crosses(line, box))) {
    return false
  }
  const { callout } = label
  if (!callout) {
    return true
  }
  const [anchor] = callout
  // The line has to leave the boxes that surround its anchor.
  return !boxes.some(other => !contains(other, anchor) && crosses(callout, other))
}

function isClearOfRooms(placement: Placement, obstacles: Obstacles): boolean {
  const rooms = roomsToAvoid(placement, obstacles)
  return !rooms.some(room => overlaps(placement.box, room))
}

function hasRoom(placement: Placement, bounds: Bounds, obstacles: Obstacles): boolean {
  return isWithin(placement.box, bounds) && isClearOfRooms(placement, obstacles) && isClearOfMarks(placement)
}

function isClear(placement: Placement, bounds: Bounds, obstacles: Obstacles): boolean {
  return isClearOfLines(placement, obstacles) && hasRoom(placement, bounds, obstacles)
}

/** The first place with room where no line crosses a box. Otherwise the first place with room, as `crossing`. */
function findPlacement(candidate: LabelCandidate, bounds: Bounds, obstacles: Obstacles, displacements = DISPLACEMENTS): { clear?: Placement, crossing?: Placement } {
  let crossing: Placement | undefined
  for (const placement of placementsOf(candidate, displacements)) {
    const isUncrossed = isClearOfLines(placement, obstacles)
    const isUseful = isUncrossed || !crossing
    if (!isUseful || !hasRoom(placement, bounds, obstacles)) {
      continue
    }
    if (isUncrossed) {
      return { clear: placement }
    }
    crossing = placement
  }
  return { crossing }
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
function findRequiredPlacement(candidate: LabelCandidate, bounds: Bounds, obstacles: Obstacles): Placement | undefined {
  const preferred = [...placementsOf(candidate)]
  const others = [...placementsOf({ ...candidate, positions: POSITIONS_AROUND })]
  const slide = (placement: Placement) => slideInside(placement, bounds)
  const slidPreferred = preferred.map(slide)
  const slidOthers = others.map(slide)
  const roomy = [...slidPreferred, ...others, ...slidOthers].filter(placement => hasRoom(placement, bounds, obstacles))
  const clear = roomy.find(placement => isClearOfLines(placement, obstacles))
  const coveredBy = (placement: Placement) => {
    const rooms = roomsToAvoid(placement, obstacles)
    return d3.sum(rooms, room => overlapArea(placement.box, room))
  }
  return clear ?? roomy[0] ?? d3.least([...slidPreferred, ...slidOthers], coveredBy)
}

function withNeighborGap({ x, y, width, height }: LabelBox): LabelBox {
  return { x: x - NEIGHBOR_GAP, y, width: width + NEIGHBOR_GAP * 2, height }
}

function roomOf({ candidate, box }: Placement): LabelBox {
  return candidate.required ? withNeighborGap(box) : box
}

function shorten(candidate: LabelCandidate, maxWidth: number): LabelCandidate {
  const { text, fontSize = LABEL_FONT_PX, fontWeight } = candidate
  const lines = text.split('\n').map(line => truncateToWidth(line, maxWidth, fontSize, '…', fontWeight))
  return { ...candidate, text: lines.join('\n') }
}

function withPlacements({ boxes, rooms, lines }: Obstacles, placements: Placement[]): Obstacles {
  const placedBoxes = placements.map(({ box }) => box)
  const placedRooms = placements.map(roomOf)
  return {
    boxes: [...boxes, ...placedBoxes],
    rooms: [...rooms, ...placedRooms],
    lines: [...lines, ...calloutsOf(placements)],
  }
}

/** Moves a label whose line crosses a box to a clear place, and the one label in the way, if any, to another. A label of a higher priority stays. */
function untangle(tangled: Placement, placements: Placement[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const others = placements.filter(placement => placement !== tangled)
  for (const moved of placementsOf(tangled.candidate, TIGHT_DISPLACEMENTS)) {
    if (!isClear(moved, bounds, obstacles)) {
      continue
    }
    const isInTheWay = (other: Placement) => {
      const obstacle = withPlacements(NO_OBSTACLES, [other])
      return !isClearOfRooms(moved, obstacle) || !isClearOfLines(moved, obstacle)
    }
    const blockers = others.filter(isInTheWay)
    const isOutranked = blockers.some(({ candidate }) => candidate.priority > tangled.candidate.priority)
    if (blockers.length > 1 || isOutranked) {
      continue
    }
    const [blocker] = blockers
    if (!blocker) {
      return placements.map(placement => placement === tangled ? moved : placement)
    }
    const settled = others.filter(other => other !== blocker)
    const taken = withPlacements(obstacles, [...settled, moved])
    const { clear: turned } = findPlacement(blocker.candidate, bounds, taken, TIGHT_DISPLACEMENTS)
    if (turned) {
      const replacements = new Map([[tangled, moved], [blocker, turned]])
      return placements.map(placement => replacements.get(placement) ?? placement)
    }
  }
  return placements
}

function arrangeLabels(candidates: LabelCandidate[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const placements: Placement[] = []
  const tangled: Placement[] = []
  const taken = withPlacements(obstacles, [])
  const byPriority = d3.sort(candidates, candidate => -candidate.priority)
  for (const candidate of byPriority) {
    const shortened = candidate.required ? shorten(candidate, bounds.width) : candidate
    const fitted = { ...shortened, marks: marksInReach(shortened) }
    const { clear, crossing } = findPlacement(fitted, bounds, taken)
    const found = clear ?? crossing
    const placement = !found && candidate.required ? findRequiredPlacement(fitted, bounds, taken) : found
    if (crossing) {
      tangled.push(crossing)
    }
    if (placement) {
      placements.push(placement)
      taken.boxes.push(placement.box)
      taken.rooms.push(roomOf(placement))
      taken.lines.push(...calloutsOf([placement]))
    }
  }
  return tangled.reduce((arranged, placement) => {
    // An earlier turn may have moved it already.
    return arranged.includes(placement) ? untangle(placement, arranged, bounds, obstacles) : arranged
  }, placements)
}

/** Greedy placement, highest priority first. A label that fits nowhere is dropped. `obstacles` are boxes labels must avoid. */
export function placeLabels(candidates: LabelCandidate[], bounds: Bounds, obstacles: LabelBox[] = []): PlacedLabel[] {
  const placements = arrangeLabels(candidates, bounds, { boxes: obstacles, rooms: obstacles, lines: [] })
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
  const firstLineShift = 0.35 - (lines.length - 1) / 2 * LABEL_LINE_HEIGHT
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
    .attr('dy', (_, index) => `${index === 0 ? firstLineShift : LABEL_LINE_HEIGHT}em`)
    .text(line => line)
}

/** Keeps the labels drawn from now on off these boxes. */
export function reserveBoxes(ctx: Pick<MapContext, 'overlay'>, boxes: LabelBox[], lines: Line[] = []): void {
  const reserved = obstaclesOf(ctx)
  obstaclesByOverlay.set(ctx.overlay, {
    boxes: [...reserved.boxes, ...boxes],
    rooms: [...reserved.rooms, ...boxes],
    lines: [...reserved.lines, ...lines],
  })
}

/** Whether a label or a marker already takes this point. */
export function isCovered(ctx: Pick<MapContext, 'overlay'>, point: Point): boolean {
  const { boxes } = obstaclesOf(ctx)
  return boxes.some(box => contains(box, point))
}

/** What the labels drawn so far name. */
export function namedPlaces({ overlay }: Pick<MapContext, 'overlay'>): NamedPlace[] {
  return placesByOverlay.get(overlay) ?? []
}

/** Places the labels that fit into the overlay. The layers of one render share their obstacles, so their labels never overlap. */
export function arrangeInOverlay(ctx: MapContext, candidates: LabelCandidate[]): Placement[] {
  const { width, height } = ctx
  const placements = arrangeLabels(candidates, { width, height }, obstaclesOf(ctx))
  const boxes = placements.map(({ box }) => box)
  reserveBoxes(ctx, boxes, calloutsOf(placements))
  const places = placements.map(({ candidate }) => candidate.place)
  const named = places.filter(place => place !== undefined)
  placesByOverlay.set(ctx.overlay, [...namedPlaces(ctx), ...named])
  return placements
}

export function drawPlacement(group: SVGGElement, { candidate, label }: Placement): void {
  const inside = label.position === 'C' ? candidate.inside : undefined
  const styled = { ...candidate, ...inside }
  const color = styled.color ?? TEXT_FILL
  drawCallout(group, label, styled, color)
  drawText(group, label, styled, color)
}

/** The label in the colors that suit the place it ended up at. It keeps a color of its own. */
export function withInk(placement: Placement, inkAt: InkAt): Placement {
  const { candidate, box } = placement
  const middle: Point = [box.x + box.width / 2, box.y + box.height / 2]
  const { color, halo } = inkAt(middle)
  return { ...placement, candidate: { ...candidate, color: candidate.color ?? color, halo } }
}

export function drawLabels(ctx: MapContext, layerClass: string, candidates: LabelCandidate[], inkAt?: InkAt): PlacedLabel[] {
  if (ctx.flight) {
    return []
  }
  const arranged = arrangeInOverlay(ctx, candidates)
  const placements = inkAt ? arranged.map(placement => withInk(placement, inkAt)) : arranged
  const group = d3.select(ctx.overlay)
    .append('g')
    .attr('class', layerClass)
    .attr('pointer-events', 'none')
    .node()!
  placements.forEach(placement => drawPlacement(group, placement))
  return placements.map(({ label }) => label)
}
