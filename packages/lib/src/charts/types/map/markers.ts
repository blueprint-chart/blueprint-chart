import * as d3 from 'd3'
import { featureJoin, getSceneTransition } from '../../../transitions'
import { DEFAULT_COLORS } from '../../palettes'
import { numberRepeatedLabels } from '../../parse-data'
import type { LayerConfig } from '../../types'
import { layersOf, MARKER_STYLES, parseInRange, parseLonLat } from './config'
import { raiseLayerGroup, registerMapLayer, type MapContext } from './context'
import { isPointCovered } from './cover'
import { labelInk, mapInk } from './ink'
import { noPositionMessage } from './issues'
import { arrangeInOverlay, AUTHORED_LABEL, boxMark, drawPlacement, labelSize, pointToBox, POSITIONS_AROUND, reserveBoxes, withInk, type LabelBox, type LabelCandidate, type LabelledMark, type LabelPosition, type Placement } from './labels'
import { MARKER_ICONS } from './marker-icons'
import { addTooltips, afterJoin, textProp } from './regions'
import { symbolCrossing } from './symbol-gap'
import type { MarkReach } from './symbol-room'
import { isInView, isOutsideProjection } from './symbols'
import { labelFill } from './tile-labels'
import { appendTouchArea, TOUCH_AREA_CLASS, TOUCH_SIZE } from './touch-area'
import { followPlaces } from './view-tween'

type Point = [number, number]
type MarkerStyle = typeof MARKER_STYLES[number]

export interface MarkerDatum {
  /** Unique, unlike the id: two blocks may share a target. */
  key: string
  id: string
  label: string
  lonLat: [number, number]
  x: number
  y: number
  style: MarkerStyle
  icon?: string
  color: string
  /** Radius of a dot. The other styles grow in the same proportion. */
  size: number
  layer: LayerConfig
  /** Position in the layers of the map, those that are not drawn included. */
  layerIndex: number
}

interface MarkerData {
  markers: MarkerDatum[]
  /** Of all that have a place on the map, those out of sight included. */
  names: string[]
  /** Without a usable position. */
  skipped: string[]
  /** Where the projection cannot draw. */
  outside: string[]
}

/** What the markers and their labels take on the map. */
export interface MarkerRooms {
  markers: LabelBox[]
  labels: LabelBox[]
}

interface MarkerRoom {
  /** From the position up to the middle of the marker. */
  rise: number
  halfWidth: number
  halfHeight: number
}

const GROUP_CLASS = 'bc-map__markers'
const LABELS_CLASS = 'bc-map__marker-labels'
/** Above the markers, unlike the other labels, whose lines start under their marker. */
const CENTERED_LABELS_CLASS = 'bc-map__centered-marker-labels'
export const MARKER_GROUPS_SELECTOR = `g.${GROUP_CLASS}, g.${LABELS_CLASS}, g.${CENTERED_LABELS_CLASS}`
const LABEL_SELECTOR = 'g.bc-map__marker-label'
export const MARKER_SELECTOR = 'g.bc-map__marker'
const BODY_SELECTOR = 'g.bc-map__marker__body'
/** Before the regions and the symbols, whose labels then make room. */
const MARKER_LABELS_ORDER = 5
const MARKERS_ORDER = 60
const DEFAULT_SIZE = 6
const DEFAULT_ICON = 'map-pin'
const OUTLINE_WIDTH = 1.5
/** The part of the outline outside the shape. */
const RING = OUTLINE_WIDTH / 2
const LABEL_GAP = 3
const FOCUS_GAP = 3
/** 22 px tall, from its tip. */
const PIN_OUTLINE = 'M0,0C-1.5,-4 -8,-8.5 -8,-14A8,8 0 1 1 8,-14C8,-8.5 1.5,-4 0,0Z'
const PIN_HEAD_Y = -14
const PIN_HOLE_RADIUS = 3
const DISC_RADIUS = 13
const ICON_BOX = 24
const ICON_SIZE = 18

/** At the default size, without the ring. */
const ROOM: Record<MarkerStyle, MarkerRoom> = {
  dot: { rise: 0, halfWidth: DEFAULT_SIZE, halfHeight: DEFAULT_SIZE },
  pin: { rise: 11, halfWidth: 8, halfHeight: 11 },
  icon: { rise: 0, halfWidth: DISC_RADIUS, halfHeight: DISC_RADIUS },
  text: { rise: 0, halfWidth: 0, halfHeight: 0 },
}

const NO_ROOMS: MarkerRooms = { markers: [], labels: [] }
/** The overlay is new on each render, so its rooms never outlive it. */
const roomsByOverlay = new WeakMap<SVGGElement, MarkerRooms>()

/** Empty until the labels of the markers are placed. */
export function markerRooms({ overlay }: Pick<MapContext, 'overlay'>): MarkerRooms {
  return roomsByOverlay.get(overlay) ?? NO_ROOMS
}

export function markerData(ctx: MapContext): MarkerData {
  const layers = layersOf(ctx.config, 'marker')
  const keys = numberRepeatedLabels(layers.map(({ target }) => target ?? ''))
  const [defaultColor] = ctx.options.colors ?? DEFAULT_COLORS
  const result: MarkerData = { markers: [], names: [], skipped: [], outside: [] }
  layers.forEach((layer, index) => {
    const { target: id = '', props } = layer
    const lonLat = parseLonLat(props.at)
    if (!lonLat) {
      result.skipped.push(id)
      return
    }
    if (isOutsideProjection(ctx, lonLat)) {
      result.outside.push(id)
      return
    }
    const label = textProp(layer, 'label') ?? id
    const name = markerName({ label, id })
    result.names.push(name)
    const point = ctx.project(lonLat)
    if (!point) {
      return
    }
    const [x, y] = point
    result.markers.push({
      key: keys[index],
      id,
      label,
      lonLat,
      x,
      y,
      style: MARKER_STYLES.find(style => style === props.style) ?? 'dot',
      icon: textProp(layer, 'icon'),
      color: textProp(layer, 'color') ?? defaultColor,
      size: parseInRange(props.size, [0, Infinity]) || DEFAULT_SIZE,
      layer,
      layerIndex: ctx.config.layers.indexOf(layer),
    })
  })
  return result
}

function roomOf({ style, size }: MarkerDatum): MarkerRoom {
  const scale = size / DEFAULT_SIZE
  const { rise, halfWidth, halfHeight } = ROOM[style]
  // The gap beside a label has room for the ring of a marker of the default size, not for a larger one.
  const ringGrowth = style === 'text' ? 0 : Math.max(0, RING * (scale - 1))
  return { rise: rise * scale, halfWidth: halfWidth * scale + ringGrowth, halfHeight: halfHeight * scale + ringGrowth }
}

function markerBox(marker: MarkerDatum): LabelBox {
  const { rise, halfWidth, halfHeight } = roomOf(marker)
  return {
    x: marker.x - halfWidth,
    y: marker.y - rise - halfHeight,
    width: halfWidth * 2,
    height: halfHeight * 2,
  }
}

export function markerBoxes(ctx: MapContext): LabelBox[] {
  const { markers } = markerData(ctx)
  const shown = markers.filter(marker => isInView(ctx, marker) && !isMarkerCovered(ctx, marker))
  return shown.map(markerBox)
}

function markerReach(marker: MarkerDatum): MarkReach {
  const { x, y, style } = marker
  const { rise, halfWidth, halfHeight } = roomOf(marker)
  const ring = style === 'text' ? 0 : RING
  const side = halfWidth + ring
  return {
    x: { place: x, before: side, after: side },
    y: { place: y, before: halfHeight + rise + ring, after: halfHeight - rise + ring },
  }
}

/** Of the markers in sight. */
export function markerReaches(ctx: MapContext): MarkReach[] {
  const { markers } = markerData(ctx)
  const shown = markers.filter(marker => isInView(ctx, marker))
  return shown.map(markerReach)
}

/** Whether the inset or the legend hides the middle of the marker. */
export function isMarkerCovered(ctx: MapContext, marker: MarkerDatum): boolean {
  const { rise } = roomOf(marker)
  return isPointCovered(ctx, [marker.x, marker.y - rise])
}

/** A box around the marker, or around the text that stands for it, from its position. */
export function markerOutline(marker: MarkerDatum): string {
  const { rise, halfWidth, halfHeight } = roomOf(marker)
  const text = labelSize(marker.style === 'text' ? marker.label : '')
  const right = Math.max(halfWidth, text.width / 2) + FOCUS_GAP
  const reach = Math.max(halfHeight, text.height / 2) + FOCUS_GAP
  return `M${-right},${-rise - reach}H${right}V${reach - rise}H${-right}Z`
}

export function markerName({ label, id }: Pick<MarkerDatum, 'label' | 'id'>): string {
  return label || id
}

/** The box of a pin leaves room beside its tip, from where a line can still run over it. */
function markerMark({ style, x, y, size }: MarkerDatum, box: LabelBox): LabelledMark {
  const mark = boxMark(box)
  if (style !== 'pin') {
    return mark
  }
  const scale = size / DEFAULT_SIZE
  const headRadius = (ROOM.pin.halfWidth + OUTLINE_WIDTH) * scale
  const headY = y + PIN_HEAD_Y * scale
  const crossesHead = symbolCrossing({ x, y: headY, r: headRadius, shape: 'circle', angle: 0 })
  const stem = boxMark({ x: x - headRadius / 4, y: headY, width: headRadius / 2, height: y - headY })
  return { ...mark, isCrossedBy: line => crossesHead(line) || stem.isCrossedBy(line) }
}

/** Without its ring. */
function plainRadius({ size }: MarkerDatum): number {
  return size - RING * size / DEFAULT_SIZE
}

function coversDot(other: MarkerDatum, dot: MarkerDatum): boolean {
  const { halfWidth } = roomOf(other)
  const gap = other.style === 'pin'
    ? pointToBox([dot.x, dot.y], markerBox(other))
    : Math.hypot(other.x - dot.x, other.y - dot.y) - halfWidth
  return gap - RING < plainRadius(dot)
}

/** `above` are the markers drawn over this one. */
function labelPositions(marker: MarkerDatum, above: MarkerDatum[]): LabelPosition[] {
  const { style, layer } = marker
  const known: LabelPosition[] = ['C', ...POSITIONS_AROUND]
  const pinned = known.find(position => position === layer.props.labelPosition)
  const isCenteredOnDot = pinned === 'C' && style === 'dot'
  if (isCenteredOnDot && (!holdsLabel(marker) || above.some(other => coversDot(other, marker)))) {
    return POSITIONS_AROUND
  }
  if (pinned) {
    return [pinned]
  }
  return style === 'text' ? known : POSITIONS_AROUND
}

function labelCandidate(marker: MarkerDatum, above: MarkerDatum[], marks: LabelledMark[], markBox?: LabelBox, mark?: LabelledMark): LabelCandidate {
  const { key, id, label, lonLat, x, y, style, layer, layerIndex } = marker
  const { rise, halfWidth, halfHeight } = roomOf(marker)
  const positions = labelPositions(marker, above)
  const callout = String(layer.props.callout)
  const canMoveAway = positions.some(position => position !== 'C')
  const ownColor = style === 'text' ? textProp(layer, 'color') : undefined
  return {
    ...AUTHORED_LABEL,
    key,
    id,
    layerIndex,
    text: label,
    anchor: [x, y - rise],
    priority: 0,
    positions,
    offset: LABEL_GAP,
    extent: { top: halfHeight, bottom: halfHeight, halfWidth },
    mark,
    marks,
    markBox,
    callout: callout !== 'false',
    alwaysCallout: callout === 'true' && canMoveAway,
    place: { type: 'Feature', geometry: { type: 'Point', coordinates: lonLat }, properties: { name: label } },
    color: ownColor,
  }
}

/** An icon and the hole of a pin leave no plain color to write on. */
function holdsLabel(marker: MarkerDatum): boolean {
  const { width, height } = labelSize(marker.label, AUTHORED_LABEL.fontSize, AUTHORED_LABEL.fontWeight)
  const diameter = plainRadius(marker) * 2
  return marker.style === 'dot' && width <= diameter && height <= diameter
}

function isOnMarker({ candidate, label }: Placement): boolean {
  return candidate.markBox !== undefined && label.position === 'C'
}

function withMarkerInk(placement: Placement, markers: MarkerDatum[]): Placement {
  const marker = markers.find(({ key }) => key === placement.candidate.key)
  if (!marker || !holdsLabel(marker)) {
    return placement
  }
  const { color } = marker
  const candidate = { ...placement.candidate, color: labelFill(color), halo: color }
  return { ...placement, candidate }
}

function joinLabels(ctx: MapContext, className: string, placements: Placement[]): void {
  const group = raiseLayerGroup(ctx.overlay, className, placements.length === 0)
  if (!group) {
    return
  }
  const scene = getSceneTransition(ctx.container)
  featureJoin<Placement>(scene, {
    role: 'value-label',
    parent: group,
    selector: LABEL_SELECTOR,
    data: placements,
    // A label that changes groups must not match its old copy: the match would stop the copy from leaving.
    key: ({ candidate }) => `${className}-${candidate.key}`,
    insert: enter => enter.append('g').attr('class', 'bc-map__marker-label'),
    attrs: ({ candidate }) => ({ 'opacity': 1, 'data-layer-index': candidate.layerIndex! }),
    enterFrom: () => ({ opacity: 0 }),
  })
  afterJoin(ctx, () => {
    d3.select(group)
      .selectAll<SVGGElement, Placement>(LABEL_SELECTOR)
      // The labels on their way out keep their text.
      .filter(placement => placements.includes(placement))
      .each((placement, index, labels) => {
        labels[index].replaceChildren()
        drawPlacement(labels[index], placement)
      })
  })
}

function drawMarkerLabels(ctx: MapContext): void {
  if (ctx.flight || ctx.isTurning) {
    const groups = ctx.overlay.querySelectorAll(`g.${LABELS_CLASS}, g.${CENTERED_LABELS_CLASS}`)
    groups.forEach(group => group.remove())
    return
  }
  const { markers } = markerData(ctx)
  const shown = markers.filter(marker => isInView(ctx, marker) && !isMarkerCovered(ctx, marker))
  const shaped = shown.filter(({ style }) => style !== 'text')
  const boxes = new Map(shaped.map(marker => [marker, markerBox(marker)]))
  reserveBoxes(ctx, [...boxes.values()])
  const markByMarker = new Map(shaped.map(marker => [marker, markerMark(marker, boxes.get(marker)!)]))
  const marks = [...markByMarker.values()]
  const named = shown.filter(({ label }) => label !== '')
  const candidates = named.map((marker) => {
    const above = shaped.slice(shaped.indexOf(marker) + 1)
    return labelCandidate(marker, above, marks, boxes.get(marker), markByMarker.get(marker))
  })
  const arranged = arrangeInOverlay(ctx, candidates)
  roomsByOverlay.set(ctx.overlay, { markers: [...boxes.values()], labels: arranged.map(({ box }) => box) })
  const inkAt = labelInk(ctx)
  const placements = arranged.map(placement => withInk(placement, inkAt))
  const centered = placements.filter(isOnMarker)
  const others = placements.filter(placement => !isOnMarker(placement))
  const colored = centered.map(placement => withMarkerInk(placement, named))
  joinLabels(ctx, LABELS_CLASS, others)
  joinLabels(ctx, CENTERED_LABELS_CLASS, colored)
}

function drawDisc(body: SVGGElement, color: string, outline: string, radius: number): void {
  d3.select(body)
    .append('circle')
    .attr('r', radius)
    .attr('fill', color)
    .attr('stroke', outline)
    .attr('stroke-width', OUTLINE_WIDTH)
}

function drawPin(body: SVGGElement, color: string, outline: string): void {
  d3.select(body)
    .append('path')
    .attr('d', PIN_OUTLINE)
    .attr('fill', color)
    .attr('stroke', outline)
    .attr('stroke-width', OUTLINE_WIDTH)
  d3.select(body)
    .append('circle')
    .attr('cy', PIN_HEAD_Y)
    .attr('r', PIN_HOLE_RADIUS)
    .attr('fill', outline)
}

function drawIcon(body: SVGGElement, color: string, outline: string, icon = DEFAULT_ICON): void {
  const name = Object.hasOwn(MARKER_ICONS, icon) ? icon : DEFAULT_ICON
  const corner = -ICON_SIZE / 2
  const scale = ICON_SIZE / ICON_BOX
  drawDisc(body, color, outline, DISC_RADIUS)
  d3.select(body)
    .append('path')
    .attr('d', MARKER_ICONS[name])
    .attr('transform', `translate(${corner},${corner}) scale(${scale})`)
    .attr('fill', labelFill(color))
}

/** Drawn anew each time: a scene may change the style of a marker. */
function drawBody(body: SVGGElement, { style, color, icon }: MarkerDatum, outline: string): void {
  body.replaceChildren()
  switch (style) {
    case 'dot': return drawDisc(body, color, outline, DEFAULT_SIZE)
    case 'pin': return drawPin(body, color, outline)
    case 'icon': return drawIcon(body, color, outline, icon)
  }
}

function joinMarkers(ctx: MapContext, group: SVGGElement, markers: MarkerDatum[]): void {
  const scene = getSceneTransition(ctx.container)
  featureJoin<MarkerDatum>(scene, {
    role: 'mark-per-category',
    parent: group,
    selector: MARKER_SELECTOR,
    data: markers,
    key: ({ key }) => `marker-${key}`,
    insert: (enter) => {
      const entered = enter.append('g').attr('class', 'bc-map__marker')
      entered.append('g').attr('class', 'bc-map__marker__body').attr('opacity', 0)
      return entered
    },
    attrs: ({ id, x, y, layerIndex }) => ({
      'data-marker-id': id,
      'data-layer-index': layerIndex,
      'data-emphasis-id': id,
      ...(ctx.flight ? {} : { transform: `translate(${x},${y})` }),
    }),
    // Its body fades instead: the emphasis owns the opacity.
    exitTo: () => ({}),
  })
  followPlaces<MarkerDatum>(ctx, group, MARKER_SELECTOR)
  featureJoin<MarkerDatum>(scene, {
    role: 'mark-per-category',
    parent: group,
    selector: BODY_SELECTOR,
    data: markers,
    key: ({ key }) => `marker-body-${key}`,
    // Each body enters with its marker, in the join above.
    insert: enter => enter.append('g'),
    attrs: ({ size }) => ({
      opacity: 1,
      transform: `scale(${size / DEFAULT_SIZE})`,
    }),
  })
  const { halo } = mapInk(ctx)
  afterJoin(ctx, () => {
    d3.select(group)
      .selectAll<SVGGElement, MarkerDatum>(BODY_SELECTOR)
      // The markers on their way out keep their shape.
      .filter(marker => markers.includes(marker))
      .each((marker, index, bodies) => drawBody(bodies[index], marker, halo))
  })
}

function touchedMiddle(marker: MarkerDatum): Point {
  const { rise } = roomOf(marker)
  return [marker.x, marker.y - rise]
}

function touchedReach(marker: MarkerDatum): number {
  const { halfWidth, halfHeight } = roomOf(marker)
  return Math.max(halfWidth, halfHeight)
}

/** Markers close to each other share the room between them, so that a finger on one never picks another. */
function touchRadius(marker: MarkerDatum, shaped: MarkerDatum[]): number {
  const [x, y] = touchedMiddle(marker)
  const reach = touchedReach(marker)
  let narrowest = Infinity
  for (const other of shaped) {
    if (other !== marker) {
      const [otherX, otherY] = touchedMiddle(other)
      const distance = Math.hypot(otherX - x, otherY - y)
      const gap = Math.max(0, distance - reach - touchedReach(other))
      narrowest = Math.min(narrowest, gap)
    }
  }
  return Math.min(TOUCH_SIZE / 2, reach + narrowest / 2)
}

/** A picture cannot be touched. The label of a marker made of text is all there is to touch. */
function drawTouchAreas(ctx: MapContext, group: SVGGElement, markers: MarkerDatum[]): void {
  const isPicture = ctx.container.dataset.bcStatic !== undefined
  const shaped = isPicture ? [] : markers.filter(({ style }) => style !== 'text')
  const elements = d3.select(group)
    .selectAll<SVGGElement, MarkerDatum>(MARKER_SELECTOR)
    .filter(marker => markers.includes(marker))
  elements.selectAll(`.${TOUCH_AREA_CLASS}`).remove()
  const radii = new Map(shaped.map(marker => [marker, touchRadius(marker, shaped)]))
  const touchable = elements.filter(marker => radii.has(marker))
  const radiusOf = (marker: MarkerDatum) => radii.get(marker)!
  appendTouchArea(touchable, 'rect')
    .attr('x', marker => -radiusOf(marker))
    .attr('y', marker => -radiusOf(marker) - roomOf(marker).rise)
    .attr('width', marker => radiusOf(marker) * 2)
    .attr('height', marker => radiusOf(marker) * 2)
    .attr('rx', radiusOf)
}

/** Hidden rather than removed: the editor moves a marker from where its element is. */
function hideCovered(ctx: MapContext, group: SVGGElement, markers: MarkerDatum[]): void {
  const isHidden = (marker: MarkerDatum) => !ctx.flight && isMarkerCovered(ctx, marker)
  d3.select(group)
    .selectAll<SVGGElement, MarkerDatum>(MARKER_SELECTOR)
    .filter(marker => markers.includes(marker))
    .attr('visibility', marker => isHidden(marker) ? 'hidden' : null)
}

function drawMarkers(ctx: MapContext): void {
  const { markers, skipped, outside } = markerData(ctx)
  skipped.forEach(id => ctx.notice(noPositionMessage(id)))
  outside.forEach(id => ctx.notice(`Marker "${id}" is outside this view`))
  raiseLayerGroup(ctx.overlay, LABELS_CLASS, true)
  const group = raiseLayerGroup(ctx.overlay, GROUP_CLASS, markers.length === 0)
  if (!group) {
    return
  }
  raiseLayerGroup(ctx.overlay, CENTERED_LABELS_CLASS, true)
  group.setAttribute('pointer-events', ctx.options.tooltips ? 'auto' : 'none')
  joinMarkers(ctx, group, markers)
  afterJoin(ctx, () => hideCovered(ctx, group, markers))
  afterJoin(ctx, () => drawTouchAreas(ctx, group, markers))
  if (ctx.options.tooltips) {
    const nameOf = (datum: unknown) => markerName(datum as MarkerDatum)
    afterJoin(ctx, () => addTooltips(ctx, group, markers, nameOf, BODY_SELECTOR))
  }
}

registerMapLayer('marker-labels', drawMarkerLabels, MARKER_LABELS_ORDER, true)
// Also called without a layer, so that the markers of the previous scene leave.
registerMapLayer('marker', drawMarkers, MARKERS_ORDER, true)
