import * as d3 from 'd3'
import { highlightTargetSet } from '../../plugins/highlight'
import { isExplorable, type MapContext } from './context'
import { findRegion } from './match'

const MARK_SELECTOR = '[data-emphasis-id]'
const DIMMED_CLASS = 'bc-map--dimmed'
const DIMMED_OPACITY = 0.25

type EmphasisContext = Pick<MapContext, 'svg' | 'basemap' | 'options' | 'config'>

function emphasisIds(marks: Iterable<SVGElement>): Set<string> {
  const ids = [...marks].map(mark => mark.dataset.emphasisId!)
  return new Set(ids)
}

/** Value of [data-emphasis-members], for a mark that stands for several rows. */
export function emphasisMembers(ids: string[] = []): string | null {
  return ids.length > 1 ? JSON.stringify(ids) : null
}

/** Its own id, or those of all the rows merged into it. */
function representedIds({ dataset }: SVGElement): string[] {
  const { emphasisId, emphasisMembers: members } = dataset
  return members ? JSON.parse(members) : [emphasisId!]
}

/** Dims every element with [data-emphasis-id] that stands for none of the `ids`. Empty set clears. */
export function setEmphasis({ svg }: Pick<MapContext, 'svg'>, ids: Set<string>): void {
  const isTargeted = (mark: SVGElement) => representedIds(mark).some(id => ids.has(id))
  const isLeftOut = (mark: SVGElement) => ids.size > 0 && !isTargeted(mark)
  d3.select(svg)
    .selectAll<SVGElement, unknown>(MARK_SELECTOR)
    .classed(DIMMED_CLASS, (_, index, marks) => isLeftOut(marks[index]))
    // An exported image has no stylesheet.
    .attr('opacity', (_, index, marks) => isLeftOut(marks[index]) ? DIMMED_OPACITY : null)
}

export function isDimmed(mark: Element): boolean {
  return mark.classList.contains(DIMMED_CLASS)
}

export function hasDimmedMarks({ svg }: Pick<MapContext, 'svg'>): boolean {
  return svg.querySelector(`.${DIMMED_CLASS}`) !== null
}

/** Ids of the regions the `highlight` statements target, known before anything is drawn. */
export function highlightedRegionIds({ basemap, options }: Pick<MapContext, 'basemap' | 'options'>): Set<string> {
  const features = basemap?.features ?? []
  const regions = (options.highlights ?? []).map(({ target }) => findRegion(target, features))
  const ids = regions.flatMap(region => region ? [region.properties.id] : [])
  return new Set(ids)
}

/** Ids of the drawn marks the `highlight` statements target, by region name or code, or by the id of another mark. Empty when nothing is dimmed. */
export function highlightedIds(ctx: EmphasisContext): Set<string> {
  const features = ctx.basemap?.features ?? []
  const marks = ctx.svg.querySelectorAll<SVGElement>(MARK_SELECTOR)
  const targets = (ctx.options.highlights ?? []).flatMap(({ target }) => {
    const region = findRegion(target, features)
    // A symbol placed by coordinates may have the name of a region.
    return region ? [{ target }, { target: region.properties.id }] : [{ target }]
  })
  const knownIds = [...marks].flatMap(representedIds)
  return highlightTargetSet(targets, knownIds)
}

/** Emphasises the targets of the `highlight` statements. */
export function emphasizeHighlights(ctx: EmphasisContext): void {
  const ids = highlightedIds(ctx)
  setEmphasis(ctx, ids)
}

function emphasizeLegendKey(ctx: EmphasisContext, key: string): void {
  const marks = [...ctx.svg.querySelectorAll<SVGElement>(MARK_SELECTOR)]
  const covered = marks.filter(mark => mark.dataset.legendKey === key)
  const ids = emphasisIds(covered)
  setEmphasis(ctx, ids)
}

/** Hovering or focusing a legend item shows which marks it covers. */
export function emphasizeFromLegend(ctx: EmphasisContext, item: SVGGElement, { key, label }: { key: string, label: string }): void {
  const emphasize = () => emphasizeLegendKey(ctx, key)
  const restore = () => emphasizeHighlights(ctx)
  d3.select(item)
    .on('mouseenter.bcEmphasis', emphasize)
    .on('mouseleave.bcEmphasis', restore)
  if (!isExplorable(ctx)) {
    return
  }
  d3.select(item)
    .attr('role', 'img')
    .attr('aria-label', label)
    .attr('tabindex', 0)
    .on('focus.bcEmphasis', emphasize)
    .on('blur.bcEmphasis', restore)
}
