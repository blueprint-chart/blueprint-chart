import * as d3 from 'd3'
import { layersOf } from './config'
import { registerMapLayer, type MapContext } from './context'
import { insetCorner, type Corner } from './inset'
import { labelSize, MAP_BACKGROUND, reserveBoxes, type LabelBox } from './labels'
import { positionOf } from './legend'
import { isMovable, reachesZoom } from './projection'
import { tileStyle } from './tiles/tile-layer'

export interface ScaleBarSpec {
  meters: number
  px: number
  label: string
}

/** The scale bar ready to be drawn. */
interface ScaleBarPlan {
  spec: ScaleBarSpec
  corner: Corner
  box: LabelBox
}

const SCALE_BAR_CLASS = 'bc-map__scale-bar'
/** Before every label, which then makes room. */
const ROOM_ORDER = 4
const SCALE_BAR_ORDER = 90
/** Farther away, the scale changes too much from one side of the map to the other. */
const MIN_ZOOM = 4
const MAX_PX = 120
const EARTH_RADIUS = 6371008.8
const ROUND_STEPS = [5, 2, 1]
const METERS_PER_KILOMETER = 1000
/** In order of preference: an inset and a legend take two at most. */
const CORNERS: Corner[] = ['bottom-left', 'bottom-right', 'top-left']
const MARGIN = 12
const FONT_PX = 11
const TICK_HEIGHT = 5
const LABEL_GAP = 4
const LINE_WIDTH = 1.5
const HALO_WIDTH = 3
const TEXT_COLOR = 'var(--bc-text-color, #555)'

/** The largest of 1, 2 or 5 x 10^n that is not above the value. */
function roundDown(value: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const step = ROUND_STEPS.find(candidate => candidate * magnitude <= value) ?? 1
  return step * magnitude
}

function distanceLabel(meters: number): string {
  if (meters < METERS_PER_KILOMETER) {
    return `${meters} m`
  }
  const kilometers = d3.format(',')(meters / METERS_PER_KILOMETER)
  return `${kilometers} km`
}

/** A round distance (1, 2 or 5 x 10^n) whose bar is at most maxPx wide at the map centre. */
export function scaleBarSpec(projection: d3.GeoProjection, [width, height]: [number, number], maxPx = MAX_PX): ScaleBarSpec {
  const middle = height / 2
  const start = projection.invert!([(width - maxPx) / 2, middle])!
  const end = projection.invert!([(width + maxPx) / 2, middle])!
  const maxMeters = d3.geoDistance(start, end) * EARTH_RADIUS
  const meters = roundDown(maxMeters)
  const px = meters / maxMeters * maxPx
  return { meters, px, label: distanceLabel(meters) }
}

/** Where the inset and the legend are. */
export function takenCorners(ctx: MapContext): string[] {
  const hasInset = layersOf(ctx.config, 'inset').length > 0
  const hasLegend = ctx.legend.childElementCount > 0
  const insetCorners = hasInset ? [insetCorner(ctx)] : []
  const legendCorners = hasLegend ? [positionOf(ctx)] : []
  return [...insetCorners, ...legendCorners]
}

function freeCorner(ctx: MapContext): Corner {
  const taken = takenCorners(ctx)
  return CORNERS.find(corner => !taken.includes(corner))!
}

/** Undefined where a single scale would be wrong: on a drawing, a composite projection or a view of the world, or while the scale changes. */
function planScaleBar(ctx: MapContext): ScaleBarPlan | undefined {
  const { projection, config, width, height } = ctx
  const hasOneScale = isMovable(projection) && reachesZoom(projection, [width, height], MIN_ZOOM)
  if (!config.scaleBar || !hasOneScale || ctx.flight) {
    return undefined
  }
  const spec = scaleBarSpec(projection, [width, height])
  const label = labelSize(spec.label, FONT_PX)
  const corner = freeCorner(ctx)
  const boxWidth = Math.max(spec.px, label.width)
  const boxHeight = label.height + LABEL_GAP + TICK_HEIGHT
  const x = corner.endsWith('left') ? MARGIN : width - boxWidth - MARGIN
  const y = corner.startsWith('top') ? MARGIN : height - boxHeight - MARGIN
  return { spec, corner, box: { x, y, width: boxWidth, height: boxHeight } }
}

function appendLine(group: SVGGElement, outline: string, color: string, lineWidth: number): void {
  d3.select(group)
    .append('path')
    .attr('d', outline)
    .attr('fill', 'none')
    .attr('stroke', color)
    .attr('stroke-width', lineWidth)
    .attr('stroke-linecap', 'square')
}

function appendLabel(group: SVGGElement, label: string, color: string, halo: string): void {
  d3.select(group)
    .append('text')
    .attr('y', FONT_PX)
    .attr('font-size', `${FONT_PX}px`)
    .attr('fill', color)
    .attr('stroke', halo)
    .attr('stroke-width', HALO_WIDTH)
    .attr('stroke-linejoin', 'round')
    .attr('paint-order', 'stroke')
    .text(label)
}

function drawScaleBar(ctx: MapContext): void {
  const plan = planScaleBar(ctx)
  if (!plan) {
    return
  }
  const { spec, box } = plan
  const group = d3.select(ctx.overlay)
    .append('g')
    .attr('class', SCALE_BAR_CLASS)
    .attr('pointer-events', 'none')
    .attr('transform', `translate(${box.x},${box.y})`)
    .node()!
  const top = box.height - TICK_HEIGHT
  const outline = `M0,${top}V${box.height}H${spec.px}V${top}`
  const style = tileStyle(ctx)
  const color = style?.labelColor ?? TEXT_COLOR
  const halo = style?.background ?? MAP_BACKGROUND
  appendLine(group, outline, halo, LINE_WIDTH + HALO_WIDTH)
  appendLine(group, outline, color, LINE_WIDTH)
  appendLabel(group, spec.label, color, halo)
}

function reserveRoom(ctx: MapContext): void {
  const plan = planScaleBar(ctx)
  if (plan) {
    reserveBoxes(ctx, [plan.box])
  }
}

/** Moves the scale bar up when it stands at the bottom of the map. */
export function raiseScaleBar(ctx: MapContext, distance: number): void {
  const plan = planScaleBar(ctx)
  if (plan?.corner.startsWith('bottom')) {
    const { x, y } = plan.box
    const group = d3.select(ctx.overlay).select(`g.${SCALE_BAR_CLASS}`)
    group.attr('transform', `translate(${x},${y - distance})`)
  }
}

registerMapLayer('scale-bar-room', reserveRoom, ROOM_ORDER, true)
registerMapLayer('scale-bar', drawScaleBar, SCALE_BAR_ORDER, true)
