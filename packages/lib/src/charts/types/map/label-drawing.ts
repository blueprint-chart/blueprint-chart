import * as d3 from 'd3'
import type { MapContext } from './context'
import { emphasisMembers } from './emphasis'
import { calloutsOf } from './label-clearance'
import { contains } from './label-geometry'
import { arrangeLabels } from './label-placement'
import { LABEL_FONT_PX, LABEL_LINE_HEIGHT } from './label-positions'
import type { InkAt, LabelBox, LabelCandidate, Line, Obstacles, PlacedLabel, Placement, Point } from './label-types'
import type { NamedPlace } from './named-places'

const NO_OBSTACLES: Obstacles = { boxes: [], rooms: [], lines: [] }
export const HALO_WIDTH = 5
export const TEXT_FILL = 'var(--bc-text-color, #555)'
/** Color of the ground of the map, opaque even when the chart is transparent. */
export const MAP_BACKGROUND = 'var(--bc-map-halo, #fff)'
/** Look of the labels an author places one by one. Their colors depend on the ground. */
export const AUTHORED_LABEL = { fontSize: 12, fontWeight: 600, haloWidth: 3, required: true }
/** The overlay is new on each render, so its obstacles never outlive it. */
const obstaclesByOverlay = new WeakMap<SVGGElement, Obstacles>()
const placesByOverlay = new WeakMap<SVGGElement, NamedPlace[]>()

function obstaclesOf({ overlay }: Pick<MapContext, 'overlay'>): Obstacles {
  return obstaclesByOverlay.get(overlay) ?? NO_OBSTACLES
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
