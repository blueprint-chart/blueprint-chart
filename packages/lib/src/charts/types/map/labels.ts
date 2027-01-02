import * as d3 from 'd3'
import type { Ink } from '../../plugins/annotations'
import { measureMaxTextWidth, truncateToWidth } from '../../text-measure'
import type { LABEL_POSITIONS } from './config'
import type { MapContext } from './context'
import { emphasisMembers } from './emphasis'
import type { NamedPlace } from './named-places'
import type { SymbolExtent } from './symbol-shapes'

export type LabelPosition = typeof LABEL_POSITIONS[number]

type Point = [number, number]
/** Between two of the usual positions. */
type HalfwayPosition = 'NNE' | 'ENE' | 'ESE' | 'SSE' | 'SSW' | 'WSW' | 'WNW' | 'NNW'
type AnyPosition = LabelPosition | HalfwayPosition
export type Line = [Point, Point]
type LabelSize = Pick<LabelBox, 'width' | 'height'>
type Bounds = Pick<MapContext, 'width' | 'height'>
type InkAt = (point: Point, candidate: LabelCandidate) => Ink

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
  /** In px. */
  letterSpacing?: number
  /** In order of preference. Only the center by default. */
  positions?: AnyPosition[]
  /** Distance in px between the anchor and the label, unless the position is the center. */
  offset?: number
  /** Room in px to keep on both sides, beside anything the label must not cover. */
  gap?: number
  /** Room a mark that is not round takes around the anchor. The offset then starts from its edges. */
  extent?: SymbolExtent
  /** The mark as it is drawn. The offset then starts where the label no longer overlaps it. */
  mark?: LabelledMark
  /** The marks to keep clear of, its own aside. Unless its position is the center, a label without a line is nearest to its own mark, and clearly so when it is optional. A required one gives that up rather than have its line cross something. */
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
  /** Length in px. Leaves the label out rather than have a longer line, or one that crosses something, another line included. */
  maxCallout?: number
  /** Always draws the label inside the map: shortened, at another position, or over others when there is no room left. */
  required?: boolean
  /** What the label names, for the background tiles not to name it again. */
  place?: NamedPlace
  color?: string
  /** Color over the background tiles, where nothing else covers them. */
  tileColor?: string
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
  position: AnyPosition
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
  /** Not needed when the label starts from an extent. */
  slideOff?: SlideOff
  /** False for a line that starts on the mark: it has to leave it. */
  isCrossedBy: (line: Line) => boolean
}

export interface Placement {
  candidate: LabelCandidate
  label: PlacedLabel
  box: LabelBox
}

/** Where a label can go before the other labels are placed. */
interface Places {
  /** Clear of everything, those without a line last. */
  clear: Placement[]
  /** With room, even when their line crosses something. */
  roomy: Placement[]
  /** Holds all the places and their lines. */
  area: LabelBox
}

type PlacesOf = (candidate: LabelCandidate) => Places

/** A search for a clear place for one label. */
interface Attempt {
  candidate: LabelCandidate
  moveCount: number
  isPlaced: boolean
}

interface Search {
  placesOf: PlacesOf
  /** How many more places can be freed for the label at hand. */
  movesLeft: number
  attempts: Attempt[]
}

/** What the next labels and their lines keep off. */
interface Obstacles {
  /** What a line may not cross: the reserved boxes and the labels, with a gap beside the optional ones. */
  boxes: LabelBox[]
  /** What a label may not cover: the same places, with a gap beside the required labels only. */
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
/** For a line that crosses something wherever it usually goes. */
const FAR_DISPLACEMENTS = [0, -2, 12, 24, 36, 48, 60, 72]
const CALLOUT_GAP = 2
/** How far from its mark a label may be without a line. */
const MAX_UNLINKED_GAP = 16
/** How much nearer to its own mark than to any other an optional label without a line is, for nobody to confuse them. */
const OWN_MARK_MARGIN = 3
/** Two marks nearer than this look like one. */
const SAME_PLACE_DISTANCE = 2.5
/** How far from the middle of a mark a line passes when it starts on that mark. */
const CENTER_CLEARANCE = 3
/** Nobody sees which of two marks is nearer below this difference. */
const VISIBLE_DIFFERENCE = 1
/** Between two required labels on the same line, for them not to read as one. */
const NEIGHBOR_GAP = 4
/** Between a line and the ends of an optional label it passes. */
const LINE_GAP = 2
/** How many of the labels in the way of another are asked to make way for it, each in turn. */
const MAX_BLOCKERS = 2
/** Two names over each other are worse than any number of crossings. */
const NAME_WEIGHT = 1000
/** How many square pixels of a mark a label covers before it is worse than one more crossing. */
const AREA_PER_CROSSING = 40
/** How many labels make way one after the other. */
const MAX_CHAIN = 2
/** How many of its places a label tries to have freed. */
const MAX_PLACES_TO_FREE = 8
/** How many places are freed around a label, for the search to end soon on any map. */
const MAX_MOVES = 400
/** With more labels around it that cannot move, a label is in a crowd too tight for it to move either. */
const MAX_STUCK = 50
/** How far around a label the others share its crowd. */
const CROWD_RADIUS = 100
/** After this many labels in a row that no chain of moves could place, those left out around them stay out. */
const MAX_FAILURES = 10
/** The same for the whole map, in a row or not, for many crowds not to make the search long. */
const MAX_ALL_FAILURES = 40
/** With more tangled labels than this, a second search is too long. */
const MAX_TANGLED = 25
/** Between two distances that are the same but for their last decimals. */
const ROUNDING = 1e-6
const NO_OBSTACLES: Obstacles = { boxes: [], rooms: [], lines: [] }
export const HALO_WIDTH = 5
export const TEXT_FILL = 'var(--bc-text-color, #555)'
/** Color of the ground of the map, opaque even when the chart is transparent. */
export const MAP_BACKGROUND = 'var(--bc-map-halo, #fff)'
/** Look of the labels an author places one by one. Their colors depend on the ground. */
export const AUTHORED_LABEL = { fontSize: 12, fontWeight: 600, haloWidth: 3, required: true }
export const POSITIONS_AROUND: LabelPosition[] = ['E', 'W', 'N', 'S', 'NE', 'NW', 'SE', 'SW']

const HALFWAY_POSITIONS: HalfwayPosition[] = ['ENE', 'ESE', 'WNW', 'WSW', 'NNE', 'NNW', 'SSE', 'SSW']

const DIRECTIONS: Record<AnyPosition, Point> = {
  C: [0, 0],
  N: [0, -1],
  NE: [1, -1],
  E: [1, 0],
  SE: [1, 1],
  S: [0, 1],
  SW: [-1, 1],
  W: [-1, 0],
  NW: [-1, -1],
  NNE: [0.5, -1],
  ENE: [1, -0.5],
  ESE: [1, 0.5],
  SSE: [0.5, 1],
  SSW: [-0.5, 1],
  WSW: [-1, 0.5],
  WNW: [-1, -0.5],
  NNW: [-0.5, -1],
}

/** The overlay is new on each render, so its obstacles never outlive it. */
const obstaclesByOverlay = new WeakMap<SVGGElement, Obstacles>()
const placesByOverlay = new WeakMap<SVGGElement, NamedPlace[]>()

function obstaclesOf({ overlay }: Pick<MapContext, 'overlay'>): Obstacles {
  return obstaclesByOverlay.get(overlay) ?? NO_OBSTACLES
}

export function labelSize(text: string, fontSize = LABEL_FONT_PX, fontWeight?: number, letterSpacing = 0): LabelSize {
  const lines = text.split('\n')
  const letterCount = d3.max(lines, line => [...line].length) ?? 0
  const width = measureMaxTextWidth(lines, fontSize, fontWeight) + letterCount * letterSpacing
  const height = lines.length * fontSize * LABEL_LINE_HEIGHT
  return { width, height }
}

function widen({ x, y, width, height }: LabelBox, gap: number): LabelBox {
  return { x: x - gap, y, width: width + gap * 2, height }
}

/** `gap` widens the second box on both sides. */
export function overlaps(a: LabelBox, b: LabelBox, gap = 0): boolean {
  const isAcross = a.x < b.x + b.width + gap && b.x - gap < a.x + a.width
  const isDown = a.y < b.y + b.height && b.y < a.y + a.height
  return isAcross && isDown
}

function contains({ x, y, width, height }: LabelBox, [px, py]: Point, gap = 0): boolean {
  return px > x - gap && px < x + width + gap && py > y && py < y + height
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

/** The part of a line inside a box, as ratios. The first is not below the second when the line stays out. */
function ratiosInside([[x1, y1], [x2, y2]]: Line, { x, y, width, height }: LabelBox): [number, number] {
  const [left, right] = ratiosBetween(x1, x2, x, x + width)
  const [top, bottom] = ratiosBetween(y1, y2, y, y + height)
  return [Math.max(left, top, 0), Math.min(right, bottom, 1)]
}

/** `gap` widens the box on both sides. */
export function crosses(line: Line, box: LabelBox, gap = 0): boolean {
  const [[x1, y1], [x2, y2]] = line
  const { x, y, width, height } = box
  const isAside = Math.max(x1, x2) <= x - gap || Math.min(x1, x2) >= x + width + gap
  // Most lines are far from most boxes.
  if (isAside || Math.max(y1, y2) <= y || Math.min(y1, y2) >= y + height) {
    return false
  }
  const [enter, leave] = ratiosInside(line, widen(box, gap))
  return enter < leave
}

/** On which side of a line a point is: positive, negative or zero. */
function sideOf([[x1, y1], [x2, y2]]: Line, [x, y]: Point): number {
  return Math.sign((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1))
}

export function areCrossing(a: Line, b: Line): boolean {
  const isAcrossB = sideOf(b, a[0]) !== sideOf(b, a[1])
  const isAcrossA = sideOf(a, b[0]) !== sideOf(a, b[1])
  return isAcrossA && isAcrossB
}

/** Where a line has to end to stay out of a box. Undefined when it starts inside. */
export function endBefore(line: Line, box: LabelBox): Point | undefined {
  const [[x1, y1], [x2, y2]] = line
  if (!crosses(line, box)) {
    return [x2, y2]
  }
  const [enter] = ratiosInside(line, box)
  return enter > 0 ? [x1 + (x2 - x1) * enter, y1 + (y2 - y1) * enter] : undefined
}

function calloutsOf(placements: Placement[]): Line[] {
  const callouts = placements.map(({ label }) => label.callout)
  return callouts.filter(callout => callout !== undefined)
}

function boxGap(a: LabelBox, b: LabelBox): number {
  const across = Math.max(a.x - b.x - b.width, 0, b.x - a.x - a.width)
  const down = Math.max(a.y - b.y - b.height, 0, b.y - a.y - a.height)
  return Math.hypot(across, down)
}

/** A line has to leave the boxes that surround its anchor. */
function runsInto(line: Line, box: LabelBox, gap = 0): boolean {
  return !contains(box, line[0], gap) && crosses(line, box, gap)
}

export function pointToBox([px, py]: Point, { x, y, width, height }: LabelBox): number {
  const across = Math.max(x - px, 0, px - x - width)
  const down = Math.max(y - py, 0, py - y - height)
  return Math.hypot(across, down)
}

/** The mark of what is drawn as a box. */
export function boxMark(box: LabelBox): LabelledMark {
  const { x, y, width, height } = box
  return {
    x: x + width / 2,
    y: y + height / 2,
    reach: Math.hypot(width, height) / 2,
    gapTo: other => boxGap(box, other),
    isCrossedBy: line => runsInto(line, box),
  }
}

function isWithin({ x, y, width, height }: LabelBox, bounds: Bounds): boolean {
  return x >= 0 && y >= 0 && x + width <= bounds.width && y + height <= bounds.height
}

/** A label that touches its point by neither side is written from its middle. */
function textAnchorOf(direction: number): PlacedLabel['textAnchor'] {
  if (Math.abs(direction) < 1) {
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
function nearestPoint({ anchor, offset = DEFAULT_OFFSET, extent, mark }: LabelCandidate, position: AnyPosition, size: LabelSize): Point {
  const direction = DIRECTIONS[position]
  if (position === 'C') {
    return anchor
  }
  if (mark?.slideOff) {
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

function placeAt(candidate: LabelCandidate, position: AnyPosition, displacement: number, size: LabelSize, nearest: Point): Placement {
  const { id, text, anchor } = candidate
  const direction = DIRECTIONS[position]
  const [dx] = direction
  const point = moveBy(nearest, direction, displacement)
  const box = boxAt(point, direction, size)
  const textAnchor = textAnchorOf(dx)
  const x = textAnchor === 'middle' ? box.x + size.width / 2 : point[0]
  const label: PlacedLabel = { id, text, x, y: box.y + size.height / 2, textAnchor, position }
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

function* placementsOf(candidate: LabelCandidate, displacements = DISPLACEMENTS, positions = candidate.positions ?? ['C']): Generator<Placement> {
  const { text, fontSize, fontWeight, letterSpacing } = candidate
  const size = labelSize(text, fontSize, fontWeight, letterSpacing)
  const nearestPoints = new Map<AnyPosition, Point>()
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
  const { anchor: [x, y], text, fontSize, fontWeight, letterSpacing, offset = DEFAULT_OFFSET, mark, marks = [] } = candidate
  const { width, height } = labelSize(text, fontSize, fontWeight, letterSpacing)
  const displacements = displacementsOf(candidate, FAR_DISPLACEMENTS)
  const farthestStart = (mark?.reach ?? 0) + offset + Math.max(...displacements)
  const reach = farthestStart + Math.hypot(width, height) + offset + OWN_MARK_MARGIN
  const distanceTo = (other: LabelledMark) => Math.hypot(other.x - x, other.y - y)
  const inReach = marks.filter(other => other !== mark && distanceTo(other) <= reach + other.reach)
  // The nearest ones are the most likely to be in the way.
  return d3.sort(inReach, distanceTo)
}

/** The outline is only measured when the mark could reach that close to the box. */
function isFartherThan({ x, y, reach, gapTo }: LabelledMark, box: LabelBox, gap: number): boolean {
  return pointToBox([x, y], box) - reach > gap || gapTo(box) > gap
}

/** Right above, below or beside the mark. */
function isAlignedWith({ x, y }: LabelledMark, box: LabelBox): boolean {
  const across = Math.abs(box.x + box.width / 2 - x)
  const down = Math.abs(box.y + box.height / 2 - y)
  return Math.min(across, down) < ROUNDING
}

/** Whether the mark covers the point. */
function isOver({ x, y, reach, gapTo }: LabelledMark, [px, py]: Point): boolean {
  const isNear = Math.hypot(x - px, y - py) <= reach
  return isNear && gapTo({ x: px, y: py, width: 0, height: 0 }) === 0
}

/** Whether a line that starts on the mark goes on through its middle, unless it starts from there. */
function runsThroughMiddle([start, end]: Line, mark: LabelledMark): boolean {
  const [dx, dy] = [end[0] - start[0], end[1] - start[1]]
  const [toX, toY] = [mark.x - start[0], mark.y - start[1]]
  const length = Math.hypot(dx, dy)
  const ahead = (toX * dx + toY * dy) / length
  const aside = Math.abs(toX * dy - toY * dx) / length
  const isApart = Math.hypot(toX, toY) >= SAME_PLACE_DISTANCE
  return isApart && ahead > 0 && aside < CENTER_CLEARANCE && isOver(mark, start)
}

/** How far a label without a line has to be from another mark, given the gap to its own. */
function unlinkedGap({ candidate, box }: Placement, other: LabelledMark, ownGap: number): number {
  const { mark, required } = candidate
  if (!required) {
    return ownGap + OWN_MARK_MARGIN
  }
  if (!mark) {
    return ownGap
  }
  const distance = Math.hypot(other.x - mark.x, other.y - mark.y)
  // A line could not tell them apart either.
  if (distance < SAME_PLACE_DISTANCE) {
    return 0
  }
  // The edges of a mark that covers the middle of another do not tell which one is nearer.
  if (isOver(other, [mark.x, mark.y])) {
    const ownDistance = pointToBox([mark.x, mark.y], box)
    const otherDistance = pointToBox([other.x, other.y], box)
    return otherDistance > ownDistance - VISIBLE_DIFFERENCE ? 0 : Infinity
  }
  // A wide label is as close to the marks beside its own.
  const isTieWon = isAlignedWith(mark, box) && !isAlignedWith(other, box)
  return isTieWon ? ownGap - ROUNDING : ownGap
}

function isClearOfMarks(placement: Placement): boolean {
  const { candidate, label, box } = placement
  const { offset = DEFAULT_OFFSET, mark, marks = [] } = candidate
  if (label.position === 'C') {
    return true
  }
  // A line tells which mark a label belongs to once it had to move away.
  if (label.callout) {
    const isOffMark = mark ? isFartherThan(mark, box, 0) : offset > 0
    return isOffMark && marks.every(other => isFartherThan(other, box, offset))
  }
  const ownGap = mark?.gapTo(box) ?? offset
  return ownGap > 0 && marks.every(other => isFartherThan(other, box, unlinkedGap(placement, other, ownGap)))
}

function roomsToAvoid({ candidate, label }: Placement, { rooms }: Obstacles): LabelBox[] {
  const { avoid, markBox } = candidate
  if (label.position === 'C') {
    return rooms.filter(room => room !== markBox)
  }
  return avoid ? [...rooms, ...avoid] : rooms
}

function isLineOverBox({ label: { callout } }: Placement, { boxes }: Obstacles): boolean {
  return callout !== undefined && boxes.some(box => runsInto(callout, box))
}

/** When a line touches the end of a name, it reads as one more letter. Required labels have no room to spare. */
function lineGapOf({ candidate }: Placement): number {
  return candidate.required ? 0 : LINE_GAP
}

/** What a line may not cross. */
function lineBoxOf(placement: Placement): LabelBox {
  const gap = lineGapOf(placement)
  return widen(placement.box, gap)
}

function isUnderLine(placement: Placement, { lines }: Obstacles): boolean {
  const gap = lineGapOf(placement)
  return lines.some(line => crosses(line, placement.box, gap))
}

function isMarkCrossed(mark: LabelledMark, line: Line): boolean {
  return mark.isCrossedBy(line) || runsThroughMiddle(line, mark)
}

function isLineApart(line: Line, maxLength: number, { lines }: Obstacles): boolean {
  const [[x1, y1], [x2, y2]] = line
  const isShort = Math.hypot(x2 - x1, y2 - y1) <= maxLength
  return isShort && !lines.some(other => areCrossing(line, other))
}

function isLineClear(placement: Placement, obstacles: Obstacles): boolean {
  const { mark, marks = [], maxCallout } = placement.candidate
  const { callout } = placement.label
  if (!callout) {
    return true
  }
  if (maxCallout !== undefined && !isLineApart(callout, maxCallout, obstacles)) {
    return false
  }
  const others = marks.filter(other => other !== mark)
  return !isLineOverBox(placement, obstacles) && !others.some(other => isMarkCrossed(other, callout))
}

function isClearOfLines(placement: Placement, obstacles: Obstacles): boolean {
  return !isUnderLine(placement, obstacles) && isLineClear(placement, obstacles)
}

function isClearOfRooms(placement: Placement, obstacles: Obstacles): boolean {
  const rooms = roomsToAvoid(placement, obstacles)
  const { gap } = placement.candidate
  return !rooms.some(room => overlaps(placement.box, room, gap))
}

function hasRoom(placement: Placement, bounds: Bounds, obstacles: Obstacles): boolean {
  return isWithin(placement.box, bounds) && isClearOfRooms(placement, obstacles) && isClearOfMarks(placement)
}

function isClear(placement: Placement, bounds: Bounds, obstacles: Obstacles): boolean {
  const isOpen = isWithin(placement.box, bounds) && isClearOfRooms(placement, obstacles)
  // The marks take the longest to check.
  return isOpen && isClearOfLines(placement, obstacles) && isClearOfMarks(placement)
}

/** The first place with room where no line crosses a box. Otherwise the first place with room, as `crossing`. */
function findPlacement(candidate: LabelCandidate, bounds: Bounds, obstacles: Obstacles, displacements = DISPLACEMENTS): { clear?: Placement, crossing?: Placement } {
  let crossing: Placement | undefined
  for (const placement of placementsOf(candidate, displacements)) {
    if (!isWithin(placement.box, bounds) || !isClearOfRooms(placement, obstacles)) {
      continue
    }
    const isUncrossed = isClearOfLines(placement, obstacles)
    const isUseful = isUncrossed || (!crossing && candidate.maxCallout === undefined)
    if (!isUseful || !isClearOfMarks(placement)) {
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
  const inside = Math.min(Math.max(start, 0), latest)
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
  const isAnySide = candidate.positions === POSITIONS_AROUND
  const others = isAnySide ? preferred : [...placementsOf(candidate, DISPLACEMENTS, POSITIONS_AROUND)]
  const slide = (placement: Placement) => slideInside(placement, bounds)
  const slidPreferred = preferred.map(slide)
  const slidOthers = isAnySide ? [] : others.map(slide)
  const inside = [...slidPreferred, ...others, ...slidOthers].filter(({ box }) => isWithin(box, bounds))
  const uncovered = inside.filter(placement => isClearOfRooms(placement, obstacles))
  const attributed = uncovered.filter(isClearOfMarks)
  const roomy = attributed.length > 0 ? attributed : uncovered
  const clear = roomy.find(placement => isClearOfLines(placement, obstacles))
  const coveredBy = (placement: Placement) => {
    const rooms = roomsToAvoid(placement, obstacles)
    return d3.sum(rooms, room => overlapArea(placement.box, room))
  }
  return clear ?? roomy[0] ?? d3.least([...slidPreferred, ...slidOthers], coveredBy)
}

function neighborGapOf({ candidate }: Placement): number {
  return candidate.required ? NEIGHBOR_GAP : 0
}

function roomOf(placement: Placement): LabelBox {
  const gap = neighborGapOf(placement)
  return widen(placement.box, gap)
}

function shorten(candidate: LabelCandidate, maxWidth: number): LabelCandidate {
  const { text, fontSize = LABEL_FONT_PX, fontWeight } = candidate
  const lines = text.split('\n').map(line => truncateToWidth(line, maxWidth, fontSize, '…', fontWeight))
  return { ...candidate, text: lines.join('\n') }
}

function withPlacements({ boxes, rooms, lines }: Obstacles, placements: Placement[]): Obstacles {
  const placedBoxes = placements.map(lineBoxOf)
  const placedRooms = placements.map(roomOf)
  return {
    boxes: [...boxes, ...placedBoxes],
    rooms: [...rooms, ...placedRooms],
    lines: [...lines, ...calloutsOf(placements)],
  }
}

function isLineOver({ label: { callout } }: Placement, other: Placement): boolean {
  return callout !== undefined && runsInto(callout, other.box, lineGapOf(other))
}

function isInTheWay(other: Placement, moved: Placement): boolean {
  const { callout } = other.label
  const isLineCrossed = moved.candidate.maxCallout !== undefined && moved.label.callout && callout && areCrossing(moved.label.callout, callout)
  if (isLineCrossed || overlaps(moved.box, other.box, neighborGapOf(other)) || isLineOver(moved, other)) {
    return true
  }
  return callout !== undefined && crosses(callout, moved.box, lineGapOf(moved))
}

/** Moves a label whose line crosses a box to a clear place, and the one label in the way, if any, to another. A label of a higher priority stays. */
function untangle(tangled: Placement, placements: Placement[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const others = placements.filter(placement => placement !== tangled)
  for (const moved of placementsOf(tangled.candidate, TIGHT_DISPLACEMENTS)) {
    if (!isClear(moved, bounds, obstacles)) {
      continue
    }
    const blockers = others.filter(other => isInTheWay(other, moved))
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

/** Without its line, a label has to stay close to its mark, and nearer to it than to any other. */
function unlink({ candidate, label, box }: Placement): Placement | undefined {
  const { mark, alwaysCallout } = candidate
  const isBeside = mark !== undefined && !isFartherThan(mark, box, MAX_UNLINKED_GAP)
  if (!isBeside || alwaysCallout) {
    return undefined
  }
  const unlinked = { candidate, label: { ...label, callout: undefined }, box }
  return isClearOfMarks(unlinked) ? unlinked : undefined
}

/** Holds the anchor, every place and the line to each. */
function areaOf([x, y]: Point, placements: Placement[]): LabelBox {
  const boxes = placements.map(({ box }) => box)
  const left = d3.min(boxes, box => box.x) ?? x
  const top = d3.min(boxes, box => box.y) ?? y
  const right = d3.max(boxes, box => box.x + box.width) ?? x
  const bottom = d3.max(boxes, box => box.y + box.height) ?? y
  const start: Point = [Math.min(left, x) - CALLOUT_GAP, Math.min(top, y) - CALLOUT_GAP]
  const end: Point = [Math.max(right, x) + CALLOUT_GAP, Math.max(bottom, y) + CALLOUT_GAP]
  return { x: start[0], y: start[1], width: end[0] - start[0], height: end[1] - start[1] }
}

function obstaclesWithin(area: LabelBox, { boxes, rooms, lines }: Obstacles): Obstacles {
  const isInside = (box: LabelBox) => overlaps(box, area)
  const isAcross = (line: Line) => crosses(line, area)
  return { boxes: boxes.filter(isInside), rooms: rooms.filter(isInside), lines: lines.filter(isAcross) }
}

function isNear(placement: Placement, area: LabelBox): boolean {
  const { callout } = placement.label
  return overlaps(area, placement.box, NEIGHBOR_GAP) || (callout !== undefined && crosses(callout, area))
}

/** The places of a label, near and far, that nothing drawn before the labels takes. */
function fartherPlaces(candidate: LabelCandidate, bounds: Bounds, obstacles: Obstacles): Places {
  const { required, positions = ['C'] } = candidate
  const usual = required ? POSITIONS_AROUND : positions
  // An optional label held to one side stays there.
  const allPositions = usual.length > 1 ? [...usual, ...HALFWAY_POSITIONS] : usual
  const placed = [...placementsOf(candidate, FAR_DISPLACEMENTS, allPositions)]
  const inside = placed.map(placement => slideInside(placement, bounds))
  // Spares each of the many places a check against the whole map.
  const area = areaOf(candidate.anchor, inside)
  const nearby = obstaclesWithin(area, obstacles)
  const roomy = inside.filter(placement => isClearOfRooms(placement, nearby))
  const linked = roomy.filter(placement => isClearOfLines(placement, nearby) && isClearOfMarks(placement))
  const isPreferred = ({ label }: Placement) => positions.includes(label.position)
  const byPreference = d3.sort(roomy, placement => isPreferred(placement) ? 0 : 1)
  const unlinked = byPreference.map(unlink).filter(placement => placement !== undefined)
  const beside = unlinked.filter(placement => isClearOfLines(placement, nearby))
  return { clear: [...linked, ...beside], roomy, area }
}

function searchWith(placesOf: PlacesOf): Search {
  return { placesOf, movesLeft: MAX_MOVES, attempts: [] }
}

/** Searches each label once, however many times it is moved. */
function searchPlaces(bounds: Bounds, obstacles: Obstacles): PlacesOf {
  const known = new Map<LabelCandidate, Places>()
  return (candidate) => {
    const places = known.get(candidate) ?? fartherPlaces(candidate, bounds, obstacles)
    known.set(candidate, places)
    return places
  }
}

function findFartherPlacement({ clear, area }: Places, others: Placement[]): Placement | undefined {
  const near = others.filter(other => isNear(other, area))
  return clear.find(place => !near.some(other => isInTheWay(other, place)))
}

/** How much nearer to its own mark than to any other the label is. */
function ownMarkMargin({ candidate, box }: Placement): number {
  const { offset = DEFAULT_OFFSET, mark, marks = [] } = candidate
  const others = marks.filter(other => other !== mark)
  const nearestGap = d3.min(others, other => other.gapTo(box)) ?? Infinity
  const ownGap = mark?.gapTo(box) ?? offset
  return nearestGap - ownGap
}

/** Right beside its mark without a line, even when another mark is as near or nearer. An optional label is left out instead. */
function placesBeside(candidate: LabelCandidate, bounds: Bounds, obstacles: Obstacles): Placement[] {
  if (!candidate.required) {
    return []
  }
  const isOpen = (placement: Placement) => {
    const isInside = isWithin(placement.box, bounds)
    return isInside && isClearOfRooms(placement, obstacles) && !isUnderLine(placement, obstacles)
  }
  const open = [...placementsOf(candidate, [0])].filter(isOpen)
  return d3.sort(open, placement => -ownMarkMargin(placement))
}

/** Writes a label beside its mark, and moves the one label in the way, if any. */
function bringBeside(placement: Placement, others: Placement[], bounds: Bounds, obstacles: Obstacles, placesOf: PlacesOf): Map<Placement, Placement> {
  const places = placesBeside(placement.candidate, bounds, obstacles)
  const crowded = places.map(beside => ({ beside, blockers: others.filter(other => isInTheWay(other, beside)) }))
  const free = crowded.find(({ blockers }) => blockers.length === 0)
  if (free) {
    return new Map([[placement, free.beside]])
  }
  const nearlyFree = crowded.filter(({ blockers }) => blockers.length === 1)
  for (const { beside, blockers: [blocker] } of nearlyFree.slice(0, MAX_BLOCKERS)) {
    const settled = others.filter(other => other !== blocker)
    const taken = withPlacements(obstacles, [...settled, beside])
    const farther = findFartherPlacement(placesOf(blocker.candidate), [...settled, beside])
    const turned = farther ?? placesBeside(blocker.candidate, bounds, taken).at(0)
    if (turned) {
      return new Map([[placement, beside], [blocker, turned]])
    }
  }
  return new Map()
}

/** Moves a label to a clear place, or else the one label its line runs over, or else writes it beside its mark. They stay where they are when there is no room. */
function settle(placement: Placement, others: Placement[], bounds: Bounds, obstacles: Obstacles, placesOf: PlacesOf): Map<Placement, Placement> {
  const places = placesOf(placement.candidate)
  const moved = findFartherPlacement(places, others)
  if (moved) {
    return new Map([[placement, moved]])
  }
  const crossed = others.filter(other => isLineOver(placement, other))
  for (const blocker of crossed.slice(0, MAX_BLOCKERS)) {
    const settled = others.filter(other => other !== blocker)
    const freed = findFartherPlacement(places, settled)
    const turned = freed && findFartherPlacement(placesOf(blocker.candidate), [...settled, freed])
    if (turned) {
      return new Map([[placement, freed], [blocker, turned]])
    }
  }
  const isTangled = !isLineClear(placement, withPlacements(obstacles, others))
  return isTangled ? bringBeside(placement, others, bounds, obstacles, placesOf) : new Map()
}

/** Brings the labels that lost the side their author chose back to it, right beside their mark, where it is free by now. */
function restoreSides(placements: Placement[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  let restored = placements
  for (const placement of placements) {
    const { candidate, label } = placement
    const { required, positions = ['C'] } = candidate
    if (!required || positions.includes(label.position)) {
      continue
    }
    const others = restored.filter(other => other !== placement)
    const taken = withPlacements(obstacles, others)
    const { clear } = findPlacement(candidate, bounds, taken, [0])
    if (clear) {
      restored = restored.map(other => other === placement ? clear : other)
    }
  }
  return restored
}

/** The labels to move for this place to be free, or nothing when there are too many. */
function fewBlockers(place: Placement, others: Placement[]): Placement[] | undefined {
  const blockers: Placement[] = []
  for (const other of others) {
    if (isInTheWay(other, place)) {
      blockers.push(other)
    }
    if (blockers.length > MAX_BLOCKERS) {
      return undefined
    }
  }
  return blockers
}

/** Places a label where nothing is in its way, once the labels that are have moved in turn. */
function makeRoom(candidate: LabelCandidate, others: Placement[], search: Search, depth: number): Placement[] | undefined {
  const places = search.placesOf(candidate)
  const free = findFartherPlacement(places, others)
  if (free) {
    return [...others, free]
  }
  if (depth === 0) {
    return undefined
  }
  const near = others.filter(other => isNear(other, places.area))
  const movable = places.clear.flatMap((place) => {
    const blockers = fewBlockers(place, near)
    return blockers ? [{ place, blockers }] : []
  })
  const byBlockers = d3.sort(movable, ({ blockers }) => blockers.length)
  for (const { place, blockers } of byBlockers.slice(0, MAX_PLACES_TO_FREE)) {
    if (search.movesLeft <= 0) {
      return undefined
    }
    search.movesLeft -= 1
    const settled = others.filter(other => !blockers.includes(other))
    const arranged = blockers.reduce<Placement[] | undefined>((placed, blocker) => {
      return placed && makeRoom(blocker.candidate, placed, search, depth - 1)
    }, [...settled, place])
    if (arranged?.includes(place)) {
      return arranged
    }
  }
  return undefined
}

/** How much a label and its line are in the way of what the map already shows. */
function countMapTangles(placement: Placement, obstacles: Obstacles): number {
  const { candidate: { mark, marks = [], markBox }, label: { callout, position }, box } = placement
  const covered = roomsToAvoid(placement, obstacles).filter(room => overlaps(box, room))
  const ownBox = position === 'C' ? markBox : undefined
  const coveredArea = d3.sum(covered, room => room === ownBox ? 0 : overlapArea(box, room))
  const gap = lineGapOf(placement)
  const linesOver = obstacles.lines.filter(line => crosses(line, box, gap))
  const boxCount = coveredArea / AREA_PER_CROSSING + covered.length + linesOver.length
  if (!callout) {
    return boxCount
  }
  const crossedBoxes = obstacles.boxes.filter(other => runsInto(callout, other))
  const crossedMarks = marks.filter(other => other !== mark && isMarkCrossed(other, callout))
  return boxCount + crossedBoxes.length + crossedMarks.length
}

/** How much two labels and their lines are in the way of each other. */
function countTanglesBetween(a: Placement, b: Placement): number {
  const nameCount = overlaps(a.box, b.box) ? NAME_WEIGHT : 0
  const others = [overlaps(a.box, b.box, neighborGapOf(b)), isLineOver(a, b), isLineOver(b, a)]
  return nameCount + others.filter(Boolean).length
}

function countTangles(placement: Placement, others: Placement[], obstacles: Obstacles): number {
  const mapCount = countMapTangles(placement, obstacles)
  return mapCount + d3.sum(others, other => countTanglesBetween(placement, other))
}

/** Where the label is in the way of the fewest others. */
function leastTangled(placement: Placement, others: Placement[], obstacles: Obstacles, { roomy }: Places): Placement {
  const places = [placement, ...roomy]
  // The label can be farther than the places it was not found at.
  const area = areaOf(placement.candidate.anchor, places)
  const nearby = obstaclesWithin(area, obstacles)
  const near = others.filter(other => isNear(other, area))
  const byTangles = d3.sort(places, place => countTangles(place, near, nearby))
  // The marks take the longest to check.
  return byTangles.find(place => place === placement || isClearOfMarks(place))!
}

function isAround([x, y]: Point, { anchor }: LabelCandidate): boolean {
  return Math.hypot(anchor[0] - x, anchor[1] - y) <= CROWD_RADIUS
}

/** The required labels are drawn in any case, so they all share their moves. */
function attemptsAround({ required, anchor }: LabelCandidate, attempts: Attempt[]): Attempt[] {
  return required ? attempts : attempts.filter(({ candidate }) => isAround(anchor, candidate))
}

function isHopeless(around: Attempt[], attempts: Attempt[]): boolean {
  const latest = around.slice(-MAX_FAILURES)
  const isFailing = latest.length === MAX_FAILURES && latest.every(({ isPlaced }) => !isPlaced)
  const failures = attempts.filter(({ isPlaced }) => !isPlaced)
  return isFailing || failures.length >= MAX_ALL_FAILURES
}

/** Clears the way of each label it can, and finds room for those left out. A crowd only uses up the moves of the labels around it. */
function untangleInChains(candidates: LabelCandidate[], placements: Placement[], obstacles: Obstacles, search: Search): Placement[] {
  return candidates.reduce((arranged, candidate) => {
    const placement = arranged.find(other => other.candidate === candidate)
    const others = arranged.filter(other => other !== placement)
    const taken = withPlacements(obstacles, others)
    // A line over a label is moved, rather than the label under it.
    const isClear = placement && isClearOfRooms(placement, taken) && isLineClear(placement, taken)
    // A label held to one place stays there, or is left out.
    const isHeld = !placement && !candidate.mark
    if (isClear || isHeld) {
      return arranged
    }
    const around = attemptsAround(candidate, search.attempts)
    const spent = d3.sum(around, ({ moveCount }) => moveCount)
    const movesLeft = Math.max(0, MAX_MOVES - spent)
    if (!placement && (movesLeft === 0 || isHopeless(around, search.attempts))) {
      return arranged
    }
    search.movesLeft = movesLeft
    const freed = makeRoom(candidate, others, search, MAX_CHAIN)
    const moveCount = movesLeft - search.movesLeft
    search.attempts.push({ candidate, moveCount, isPlaced: freed !== undefined })
    return freed ?? arranged
  }, placements)
}

/** Moves the labels that no chain could clear to where they are in the way of the fewest others. */
function easeTangles(placements: Placement[], obstacles: Obstacles, placesOf: PlacesOf): Placement[] {
  return placements.reduce((arranged, placement) => {
    const others = arranged.filter(other => other !== placement)
    if (!isTangled(placement, others, obstacles)) {
      return arranged
    }
    const eased = leastTangled(placement, others, obstacles, placesOf(placement.candidate))
    return eased === placement ? arranged : [...others, eased]
  }, placements)
}

/** Frees what it can, eases the rest, then tries again with the room that made. */
function clearTangles(candidates: LabelCandidate[], placements: Placement[], obstacles: Obstacles, placesOf: PlacesOf): Placement[] {
  const search = searchWith(placesOf)
  const freed = untangleInChains(candidates, placements, obstacles, search)
  const eased = easeTangles(freed, obstacles, placesOf)
  return eased === freed ? freed : untangleInChains(candidates, eased, obstacles, search)
}

function isOverName({ label: { callout }, box }: Placement, other: Placement): boolean {
  return overlaps(box, other.box) || (callout !== undefined && runsInto(callout, other.box))
}

/** Moves the optional labels tangled with one of a higher priority, or else leaves them out. */
function leaveOutTangled(placements: Placement[], placesOf: PlacesOf): Placement[] {
  return placements.reduce((arranged, placement) => {
    const index = arranged.indexOf(placement)
    const above = arranged.slice(0, index)
    const isTangledAbove = above.some(other => isOverName(placement, other) || isOverName(other, placement))
    if (placement.candidate.required || !isTangledAbove) {
      return arranged
    }
    const below = arranged.slice(index + 1)
    const places = placesOf(placement.candidate)
    const moved = findFartherPlacement(places, [...above, ...below]) ?? findFartherPlacement(places, above)
    return moved ? [...above, moved, ...below] : [...above, ...below]
  }, placements)
}

function isInCrowd({ anchor }: LabelCandidate, stuck: LabelCandidate[]): boolean {
  const around = stuck.filter(other => isAround(anchor, other))
  return around.length > MAX_STUCK
}

/** Gives another place to each label that covers something, or whose line does. Those in too tight a crowd stay where they are. */
function settleLabels(placements: Placement[], bounds: Bounds, obstacles: Obstacles, placesOf: PlacesOf): { settled: Placement[], stuck: LabelCandidate[] } {
  let settled = placements
  const stuck: LabelCandidate[] = []
  // The last ones had the least room to choose from.
  for (const index of d3.range(placements.length).reverse()) {
    const placement = settled[index]
    const { candidate, label } = placement
    // An optional label without a line was only placed where it is clear.
    if (!candidate.required && !label.callout) {
      continue
    }
    if (isInCrowd(candidate, stuck)) {
      continue
    }
    const others = settled.filter(other => other !== placement)
    const taken = withPlacements(obstacles, others)
    if (!isLineClear(placement, taken) || !hasRoom(placement, bounds, taken)) {
      const replacements = settle(placement, others, bounds, obstacles, placesOf)
      settled = settled.map(other => replacements.get(other) ?? other)
      if (replacements.size === 0) {
        stuck.push(candidate)
      }
    }
  }
  return { settled, stuck }
}

/** Places each label in turn, then moves those whose line crosses a box. */
function arrangeInTurn(candidates: LabelCandidate[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const placements: Placement[] = []
  const tangled: Placement[] = []
  const taken = withPlacements(obstacles, [])
  for (const candidate of candidates) {
    const { clear, crossing } = findPlacement(candidate, bounds, taken)
    const [beside] = crossing ? placesBeside(candidate, bounds, taken) : []
    const found = clear ?? beside ?? crossing
    const placement = !found && candidate.required ? findRequiredPlacement(candidate, bounds, taken) : found
    if (crossing && !beside) {
      tangled.push(crossing)
    }
    if (placement) {
      placements.push(placement)
      taken.boxes.push(lineBoxOf(placement))
      taken.rooms.push(roomOf(placement))
      taken.lines.push(...calloutsOf([placement]))
    }
  }
  return tangled.reduce((arranged, placement) => {
    // An earlier turn may have moved it already.
    return arranged.includes(placement) ? untangle(placement, arranged, bounds, obstacles) : arranged
  }, placements)
}

/** The same, even where a label is nearer to the mark of another. */
function arrangeAnywhere(candidates: LabelCandidate[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const originals = new Map(candidates.map(candidate => [{ ...candidate, mark: undefined, marks: [] }, candidate]))
  const placements = arrangeInTurn([...originals.keys()], bounds, obstacles)
  return placements.map(placement => ({ ...placement, candidate: originals.get(placement.candidate)! }))
}

function isTangled(placement: Placement, others: Placement[], obstacles: Obstacles): boolean {
  const isClearOfMap = isClearOfRooms(placement, obstacles) && isClearOfLines(placement, obstacles)
  return !isClearOfMap || others.some(other => other !== placement && isInTheWay(other, placement))
}

/** How many labels are in the way of something. */
function countTangled(placements: Placement[], obstacles: Obstacles): number {
  const tangled = placements.filter(placement => isTangled(placement, placements, obstacles))
  return tangled.length
}

/** Counts two labels in the way of each other once. */
function countAllTangles(placements: Placement[], obstacles: Obstacles): number {
  return d3.sum(placements, (placement, index) => countTangles(placement, placements.slice(0, index), obstacles))
}

function arrangeLabels(candidates: LabelCandidate[], bounds: Bounds, obstacles: Obstacles): Placement[] {
  const byPriority = d3.sort(candidates, candidate => -candidate.priority)
  const fitted = byPriority.map((candidate): LabelCandidate => {
    const shortened = candidate.required ? shorten(candidate, bounds.width) : candidate
    return { ...shortened, marks: marksInReach(shortened) }
  })
  const placesOf = searchPlaces(bounds, obstacles)
  const inDrawingOrder = (placements: Placement[]) => d3.sort(placements, ({ candidate }) => fitted.indexOf(candidate))
  const inTurn = arrangeInTurn(fitted, bounds, obstacles)
  const { settled, stuck } = settleLabels(inTurn, bounds, obstacles, placesOf)
  const isAllRequired = fitted.every(({ required }) => required)
  const movable = fitted.filter(candidate => !isInCrowd(candidate, stuck))
  if (movable.length < fitted.length && isAllRequired) {
    const freed = untangleInChains(movable, settled, obstacles, searchWith(placesOf))
    return inDrawingOrder(freed)
  }
  const arranged = restoreSides(settled, bounds, obstacles)
  const tangledCount = countTangled(arranged, obstacles)
  const missingCount = fitted.length - arranged.length
  if (tangledCount + missingCount === 0) {
    return arranged
  }
  // An optional label is left out rather than written nearer to the mark of another.
  if (tangledCount === 0 || !isAllRequired) {
    const eased = easeTangles(arranged, obstacles, placesOf)
    const kept = leaveOutTangled(inDrawingOrder(eased), placesOf)
    const refilled = untangleInChains(fitted, kept, obstacles, searchWith(placesOf))
    return inDrawingOrder(refilled)
  }
  const anywhere = arrangeAnywhere(fitted, bounds, obstacles)
  if (countTangled(anywhere, obstacles) === 0) {
    return anywhere
  }
  const countAll = (placements: Placement[]) => countAllTangles(placements, obstacles)
  const [best, second] = d3.sort([arranged, anywhere], countAll)
  const cleared = clearTangles(fitted, best, obstacles, placesOf)
  if (countAll(cleared) < NAME_WEIGHT || tangledCount > MAX_TANGLED) {
    return inDrawingOrder(cleared)
  }
  // Two names still cover each other.
  const secondCleared = clearTangles(fitted, second, obstacles, placesOf)
  const clearest = d3.least([cleared, secondCleared], countAll)!
  return inDrawingOrder(clearest)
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

function drawText(group: SVGGElement, { id, text, x, y, textAnchor }: PlacedLabel, { fontSize, fontWeight, letterSpacing, halo, haloWidth, memberIds }: LabelCandidate, color: string): void {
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
    .attr('letter-spacing', letterSpacing ? `${letterSpacing}px` : null)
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
  const { color, halo } = inkAt(middle, candidate)
  return { ...placement, candidate: { ...candidate, color: candidate.color ?? color, halo } }
}

export function drawLabels(ctx: MapContext, layerClass: string, candidates: LabelCandidate[], inkAt?: InkAt): PlacedLabel[] {
  if (ctx.flight || ctx.isTurning) {
    return []
  }
  const arranged = arrangeInOverlay(ctx, candidates)
  const placements = inkAt ? arranged.map(placement => withInk(placement, inkAt)) : arranged
  drawPlacements(ctx, layerClass, placements)
  return placements.map(({ label }) => label)
}

export function drawPlacements({ overlay }: Pick<MapContext, 'overlay'>, layerClass: string, placements: Placement[]): void {
  const group = d3.select(overlay)
    .append('g')
    .attr('class', layerClass)
    .attr('pointer-events', 'none')
    .node()!
  placements.forEach(placement => drawPlacement(group, placement))
}
