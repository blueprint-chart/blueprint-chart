import type { Ink } from '../../plugins/annotations'
import type { LABEL_POSITIONS } from './config'
import type { MapContext } from './context'
import type { NamedPlace } from './named-places'
import type { SymbolExtent } from './symbol-shapes'

export type LabelPosition = typeof LABEL_POSITIONS[number]
export type Point = [number, number]
/** Between two of the usual positions. */
export type HalfwayPosition = 'NNE' | 'ENE' | 'ESE' | 'SSE' | 'SSW' | 'WSW' | 'WNW' | 'NNW'
export type AnyPosition = LabelPosition | HalfwayPosition
export type Line = [Point, Point]
export type LabelSize = Pick<LabelBox, 'width' | 'height'>
export type Bounds = Pick<MapContext, 'width' | 'height'>
export type InkAt = (point: Point, candidate: LabelCandidate) => Ink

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

/** What the next labels and their lines keep off. */
export interface Obstacles {
  /** What a line may not cross: the reserved boxes and the labels, with a gap beside the optional ones. */
  boxes: LabelBox[]
  /** What a label may not cover: the same places, with a gap beside the required labels only. */
  rooms: LabelBox[]
  /** Callouts already placed. */
  lines: Line[]
}
