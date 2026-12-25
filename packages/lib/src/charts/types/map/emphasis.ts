import * as d3 from 'd3'
import { highlightTargetSet } from '../../plugins/highlight'
import type { MapContext } from './context'
import { findRegion } from './match'

const MARK_SELECTOR = '[data-emphasis-id]'
const DIMMED_CLASS = 'bc-map--dimmed'
const DIMMED_OPACITY = 0.25

type EmphasisContext = Pick<MapContext, 'svg' | 'basemap' | 'options'>

function emphasisIds(marks: Iterable<SVGElement>): Set<string> {
  const ids = [...marks].map(mark => mark.dataset.emphasisId!)
  return new Set(ids)
}

/** Dims every element with [data-emphasis-id] whose id is not in `ids`. Empty set clears. */
export function setEmphasis({ svg }: Pick<MapContext, 'svg'>, ids: Set<string>): void {
  const isDimmed = (mark: SVGElement) => ids.size > 0 && !ids.has(mark.dataset.emphasisId!)
  d3.select(svg)
    .selectAll<SVGElement, unknown>(MARK_SELECTOR)
    .classed(DIMMED_CLASS, (_, index, marks) => isDimmed(marks[index]))
    // An exported image has no stylesheet.
    .attr('opacity', (_, index, marks) => isDimmed(marks[index]) ? DIMMED_OPACITY : null)
}

/** Emphasises the targets of the `highlight` statements. A target is a region name or code, or the id of another mark. */
export function emphasizeHighlights(ctx: EmphasisContext): void {
  const features = ctx.basemap?.features ?? []
  const marks = ctx.svg.querySelectorAll<SVGElement>(MARK_SELECTOR)
  const targets = (ctx.options.highlights ?? []).flatMap(({ target }) => {
    const region = findRegion(target, features)
    // A symbol placed by coordinates may have the name of a region.
    return region ? [{ target }, { target: region.properties.id }] : [{ target }]
  })
  const ids = highlightTargetSet(targets, emphasisIds(marks))
  setEmphasis(ctx, ids)
}

function emphasizeLegendKey(ctx: EmphasisContext, key: string): void {
  const marks = [...ctx.svg.querySelectorAll<SVGElement>(MARK_SELECTOR)]
  const covered = marks.filter(mark => mark.dataset.legendKey === key)
  const ids = emphasisIds(covered)
  setEmphasis(ctx, ids)
}

/** Hovering or focusing a legend item shows which marks it covers. */
export function emphasizeFromLegend(ctx: EmphasisContext, item: SVGGElement, key: string): void {
  const emphasize = () => emphasizeLegendKey(ctx, key)
  const restore = () => emphasizeHighlights(ctx)
  d3.select(item)
    .attr('tabindex', 0)
    .on('mouseenter.bcEmphasis focus.bcEmphasis', emphasize)
    .on('mouseleave.bcEmphasis blur.bcEmphasis', restore)
}
