import type * as d3 from 'd3'

/** The stylesheet shows it on touch screens only. */
export const TOUCH_AREA_CLASS = 'bc-map__touch-area'
export const TOUCH_SIZE = 44

/** Invisible, under what it belongs to. It takes the finger wherever its parent does. */
export function appendTouchArea<D>(parents: d3.Selection<SVGGElement, D, d3.BaseType, unknown>, shape: 'path' | 'rect') {
  return parents.insert(shape, ':first-child')
    .attr('class', TOUCH_AREA_CLASS)
    .attr('fill', 'transparent')
    .attr('display', 'none')
}
