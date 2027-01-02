import * as d3 from 'd3'
import { appendButton, CONTROL_SIZE, CONTROLS_CLASS, TEXT_COLOR } from './interaction'
import { labelSize } from './labels'

/** Dispatched when a map asks again for the files that did not load. */
export const MAP_RETRY_EVENT = 'bc:mapretry'

export const NOTICE_FONT_PX = 11
export const NOTICE_LINE_PX = 15
/** A message of its own, on a line that a picture of the page leaves out. */
export const RELOAD_ADVICE = 'Reload the page to try again'
const RETRY_LABEL = 'Try again'
const RETRY_FONT_PX = 14
const RETRY_PADDING_X = 14
const RETRY_GAP = 10

function drawRetryButton(plot: SVGGElement, middle: number, top: number, retry: () => void): void {
  const { width: textWidth } = labelSize(RETRY_LABEL, RETRY_FONT_PX)
  const width = textWidth + 2 * RETRY_PADDING_X
  const left = middle - width / 2
  const controls = d3.select(plot).append('g').attr('class', CONTROLS_CLASS)
  appendButton(controls.node()!, RETRY_LABEL, width, retry)
    .attr('transform', `translate(${left},${top})`)
    .append('text')
    .attr('x', width / 2)
    .attr('y', CONTROL_SIZE / 2)
    .attr('dy', '0.35em')
    .attr('text-anchor', 'middle')
    .attr('font-size', `${RETRY_FONT_PX}px`)
    .attr('fill', TEXT_COLOR)
    .text(RETRY_LABEL)
}

/** Moves the notice of a map with nothing else to show to its middle, above a button when there is a way to retry. */
export function centerFailure(plot: SVGGElement, [width, height]: [number, number], retry?: () => void): void {
  const middle = width / 2
  const text = d3.select(plot).select('.bc-map__notice')
  const lines = text.selectAll('tspan')
  const textHeight = lines.size() * NOTICE_LINE_PX
  const buttonHeight = retry ? RETRY_GAP + CONTROL_SIZE : 0
  const top = Math.max(0, (height - textHeight - buttonHeight) / 2)
  text.attr('text-anchor', 'middle').attr('y', top + NOTICE_FONT_PX)
  lines.attr('x', middle)
  if (retry) {
    drawRetryButton(plot, middle, top + textHeight + RETRY_GAP, retry)
  }
}
