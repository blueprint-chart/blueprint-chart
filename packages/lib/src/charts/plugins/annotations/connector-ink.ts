import * as d3 from 'd3'
import type { AnnotationContext, ConnectorStyle, Ink } from './context'
import { annotationLinePoints, ensureArrowMarker, ensureHaloMarker, markPosition, setArrow } from './shared'

type Point = [number, number]
type InkAt = (point: Point) => Ink

interface InkStop {
  /** Share of the way between the ends of the line. */
  offset: number
  ink: Ink
}

const SAMPLE_PX = 4
/** Each one halves the distance between two samples, down to a quarter of a pixel. */
const BORDER_STEPS = 4

function isSameInk(a: Ink, b: Ink): boolean {
  return a.color === b.color && a.halo === b.halo
}

function samplePoints(points: Point[]): Point[] {
  const [start] = points
  const others = d3.pairs(points).flatMap(([from, to]) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1])
    const steps = Math.max(1, Math.ceil(length / SAMPLE_PX))
    const pointAt = d3.interpolateArray(from, to)
    return d3.range(1, steps + 1).map((step): Point => {
      const [x, y] = pointAt(step / steps)
      return [x, y]
    })
  })
  return [start, ...others]
}

function findBorder(inkAt: InkAt, from: Point, to: Point): Point {
  const ink = inkAt(from)
  let [before, after] = [from, to]
  for (let step = 0; step < BORDER_STEPS; step++) {
    const middle: Point = [(before[0] + after[0]) / 2, (before[1] + after[1]) / 2]
    if (isSameInk(inkAt(middle), ink)) {
      before = middle
    }
    else {
      after = middle
    }
  }
  return after
}

function shareOfWay(start: Point, end: Point, [x, y]: Point): number {
  const [dx, dy] = [end[0] - start[0], end[1] - start[1]]
  const along = (x - start[0]) * dx + (y - start[1]) * dy
  const share = along / (dx * dx + dy * dy)
  return Number(share.toFixed(4))
}

/** Two stops at each border, so that the colors do not blend. */
function inkStops(inkAt: InkAt, points: Point[]): InkStop[] {
  const [start, end] = [points[0], points.at(-1)!]
  const samples = samplePoints(points).map(point => ({ point, ink: inkAt(point) }))
  const borders = d3.pairs(samples).flatMap(([before, after]) => {
    if (isSameInk(before.ink, after.ink)) {
      return []
    }
    const border = findBorder(inkAt, before.point, after.point)
    const offset = shareOfWay(start, end, border)
    return [{ offset, ink: before.ink }, { offset, ink: after.ink }]
  })
  return [{ offset: 0, ink: samples[0].ink }, ...borders, { offset: 1, ink: samples.at(-1)!.ink }]
}

function gradientId(group: Element, markerPrefix: string, part: keyof Ink): string {
  const key = group.getAttribute('data-annotation-id') ?? group.getAttribute('data-annotation-index')!
  const safeKey = key.replace(/\W/g, character => `_${character.charCodeAt(0)}`)
  return `${markerPrefix}-ink-${safeKey}-${part}`
}

/** Next to the line, so that an annotation takes it along when it leaves. */
function appendGradient(group: Element, id: string, [start, end]: [Point, Point], stops: InkStop[], part: keyof Ink): void {
  d3.select(group)
    .append('linearGradient')
    .attr('id', id)
    .attr('gradientUnits', 'userSpaceOnUse')
    .attr('x1', start[0])
    .attr('y1', start[1])
    .attr('x2', end[0])
    .attr('y2', end[1])
    .selectAll('stop')
    .data(stops)
    .join('stop')
    .attr('offset', ({ offset }) => offset)
    .attr('stop-color', ({ ink }) => ink[part])
}

function inkLine(line: Element, outline: Element, { markerPrefix }: ConnectorStyle, inkAt: InkAt): void {
  const group = line.parentElement!
  const points = annotationLinePoints(line)
  const ends: [Point, Point] = [points[0], points.at(-1)!]
  const stops = inkStops(inkAt, points)
  const paint = (mark: Element, part: keyof Ink) => {
    const colors = new Set(stops.map(({ ink }) => ink[part]))
    if (colors.size === 1) {
      mark.setAttribute('stroke', stops[0].ink[part])
      return
    }
    const id = gradientId(group, markerPrefix, part)
    appendGradient(group, id, ends, stops, part)
    mark.setAttribute('stroke', `url(#${id})`)
  }
  paint(line, 'color')
  paint(outline, 'halo')
  if (line.hasAttribute('marker-end')) {
    const svg = line.closest('svg')
    const { color, halo } = stops.at(-1)!.ink
    const arrowId = ensureArrowMarker(svg, color, markerPrefix)
    const outlineId = ensureHaloMarker(svg, { halo, markerPrefix })
    setArrow(line, arrowId, color)
    setArrow(outline, outlineId, halo)
  }
}

/** Gives the line, arrow and circle of an annotation the colors that suit what is under each of them. */
export function inkConnector(group: Element, connector: ConnectorStyle, inkAt: NonNullable<AnnotationContext['inkAt']>, ownColor?: string): void {
  const inkOf: InkAt = (point) => {
    const { color, halo } = inkAt(point) ?? connector
    return { color: ownColor ?? color, halo }
  }
  const circle = group.querySelector('.bc-annotation-circle')
  if (circle) {
    const { color, halo } = inkOf(markPosition(circle))
    circle.setAttribute('stroke', color)
    group.querySelector('.bc-annotation-circle-halo')!.setAttribute('stroke', halo)
  }
  const line = group.querySelector('.bc-annotation-line')
  if (line) {
    const outline = group.querySelector('.bc-annotation-line-halo')!
    inkLine(line, outline, connector, inkOf)
  }
}
