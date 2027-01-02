import * as d3 from 'd3'
import { measureTextWidth, truncateToWidth, wrapToWidth } from '../../text-measure'
import type { MapContext } from './context'
import { NOTICE_FONT_PX, NOTICE_LINE_PX, RELOAD_ADVICE } from './failure'
import { mapInk } from './ink'
import { labelSize, MAP_BACKGROUND, reserveBoxes } from './labels'
import { describeRows } from './regions'
import type { MapStage } from './stage'
import { TILES_SELECTOR } from './tiles/tile-layer'

const NOTICE_INSET = 6
const NOTICE_HALO_WIDTH = 3
/** Of the height of the plot. */
const MAX_NOTICE_SHARE = 0.25
const MIN_NOTICE_LINES = 1

function shortenLines(lines: string[], lineWidth: number, maxLines: number): string[] {
  if (lines.length <= maxLines) {
    return lines
  }
  const whole = lines.slice(0, maxLines - 1)
  const rest = lines.slice(maxLines - 1).join(' ')
  const cut = truncateToWidth(rest, lineWidth, NOTICE_FONT_PX)
  return [...whole, cut]
}

function countMore(hiddenCount: number): string {
  return hiddenCount === 1 ? 'and 1 more message' : `and ${hiddenCount} more messages`
}

/** On a single line. */
function fitFirstMessage([first, ...others]: string[], lineWidth: number): string {
  const more = ` ${countMore(others.length)}`
  const room = lineWidth - measureTextWidth(more, NOTICE_FONT_PX)
  const shortened = truncateToWidth(first, room, NOTICE_FONT_PX)
  return `${shortened}${more}`
}

/** Shortens a message that is too long by itself, and counts the last ones when there are too many to show. */
function fitMessages(messages: string[], lineWidth: number, maxLines: number): string[] {
  const wrap = (message: string) => wrapToWidth(message, lineWidth, NOTICE_FONT_PX)
  const wrapped = messages.map(wrap)
  const lines = wrapped.flat()
  if (lines.length <= maxLines || messages.length === 1) {
    return shortenLines(lines, lineWidth, maxLines)
  }
  if (maxLines === 1) {
    return [fitFirstMessage(messages, lineWidth)]
  }
  const lineCounts = d3.cumsum(wrapped, ({ length }) => length)
  const fittingCount = d3.bisectRight(lineCounts, maxLines - 1)
  const shownCount = Math.max(fittingCount, 1)
  const shownLines = wrapped.slice(0, shownCount).flat()
  const shortened = shortenLines(shownLines, lineWidth, maxLines - 1)
  const more = countMore(messages.length - shownCount)
  return [...shortened, ...wrap(more)]
}

/** Without a map to cover, a message takes all the lines it needs. */
export function maxNoticeLines({ height }: MapStage, hasMap: boolean): number {
  if (!hasMap) {
    return Infinity
  }
  const roomyLines = Math.floor(height * MAX_NOTICE_SHARE / NOTICE_LINE_PX)
  return Math.max(roomyLines, MIN_NOTICE_LINES)
}

/** Room at the bottom of the plot, down to its edge. */
export function noticeRoom({ noticeLines }: Pick<MapStage, 'noticeLines'>): number {
  return noticeLines.length > 0 ? noticeLines.length * NOTICE_LINE_PX + NOTICE_INSET : 0
}

/** Added with the first message, so that a map with nothing to report carries no empty notice. */
export function createNotice(stage: MapStage, legend: SVGGElement, maxLines: number): MapContext['notice'] {
  const text = d3.create('svg:text')
    .attr('class', 'bc-map__notice')
    .attr('font-size', `${NOTICE_FONT_PX}px`)
    .attr('fill', 'var(--bc-text-color, #555)')
    .attr('stroke', MAP_BACKGROUND)
    .attr('stroke-width', NOTICE_HALO_WIDTH)
    .attr('stroke-linejoin', 'round')
    .attr('paint-order', 'stroke')
  const bottom = stage.height - NOTICE_INSET
  const lineWidth = stage.width - 2 * NOTICE_INSET
  const messages = new Set<string>()
  return (message) => {
    messages.add(message)
    const lines = fitMessages([...messages], lineWidth, maxLines)
    legend.after(text.node()!)
    text.selectAll('tspan')
      .data(lines)
      .join('tspan')
      .classed('bc-map__notice__advice', line => line === RELOAD_ADVICE)
      .attr('x', NOTICE_INSET)
      .attr('dy', (_, index) => index === 0 ? 0 : NOTICE_LINE_PX)
      .text(line => line)
    text.attr('y', bottom - (lines.length - 1) * NOTICE_LINE_PX)
  }
}

/** A `highlight` with a color is a colorize, which maps do not draw. */
export function noticeColors(ctx: MapContext): void {
  const colorizes = ctx.options.colorizes ?? []
  const targets = colorizes.map(({ target }) => target)
  const messages = describeRows(targets, 'not drawn on maps', 'color')
  messages.forEach(ctx.notice)
}

/** Tiles keep their own colors whatever the theme of the page, but may turn out not to load. */
export function inkNotice(ctx: MapContext): void {
  if (!ctx.plane.querySelector(TILES_SELECTOR)) {
    return
  }
  const { color, halo } = mapInk(ctx)
  d3.select(ctx.svg)
    .select('.bc-map__notice')
    .attr('fill', color)
    .attr('stroke', halo)
}

export function readNotice(container: HTMLElement): string[] {
  const lines = [...container.querySelectorAll('.bc-map__notice tspan')]
  return lines.map(line => line.textContent ?? '')
}

export function notFoundMessage(region: string): string {
  return `Region "${region}" not found`
}

export function outsideMessage(subject: string): string {
  return `${subject} is outside this view`
}

export function reserveNotice(ctx: MapContext, lines: string[]): void {
  if (lines.length === 0) {
    return
  }
  const { width } = labelSize(lines.join('\n'), NOTICE_FONT_PX)
  const height = noticeRoom({ noticeLines: lines })
  reserveBoxes(ctx, [{ x: NOTICE_INSET, y: ctx.height - height, width, height }])
}
