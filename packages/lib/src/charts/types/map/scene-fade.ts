import * as d3 from 'd3'
import { getSceneTransition } from '../../../transitions'
import type { MapContext } from './context'

const HEADER_SELECTOR = '.bc-frame-header'
const TEXT_CLASSES = ['bc-frame-title', 'bc-frame-description']
const LEAVING_HEADER = 'bc-frame-leaving'
const LEAVING_LEGEND = 'bc-map__leaving'
/** Numbered anew for each drawing. */
const PAINT_IDS = /(bc-map-(?:gradient|pattern)-)\d+/g

/** The texts and the legend of the previous scene, which fade out. */
export interface PriorLook {
  header?: HTMLElement
  legend?: SVGGElement
  /** Transform of the plot the legend was in. */
  plotTransform: string
  /** The legend, and those that were still fading out. */
  legends: Element[]
  patterns: Element[]
}

type SceneClock = d3.Transition<d3.BaseType, unknown, null, undefined>

export function findLook(container: HTMLElement): PriorLook {
  const header = container.querySelector<HTMLElement>(HEADER_SELECTOR) ?? undefined
  const legend = container.querySelector<SVGGElement>('.bc-map__legend') ?? undefined
  const plot = legend?.parentElement
  const plotTransform = plot?.getAttribute('transform') ?? ''
  const older = plot?.querySelectorAll(`:scope > .${LEAVING_LEGEND}`) ?? []
  const legends = legend ? [legend, ...older] : []
  const patterns = [...container.querySelectorAll('.bc-map pattern')]
  return { header, legend, plotTransform, legends, patterns }
}

function fadeIn(element: Element, clock: SceneClock): void {
  d3.select(element)
    .style('opacity', 0)
    .transition(clock)
    .style('opacity', 1)
    .on('end', () => d3.select(element).style('opacity', null))
}

function fadeOut(element: HTMLElement | SVGElement, clock: SceneClock): void {
  element.setAttribute('aria-hidden', 'true')
  element.style.pointerEvents = 'none'
  element.querySelectorAll('[tabindex]').forEach(item => item.removeAttribute('tabindex'))
  d3.select(element)
    .style('opacity', 1)
    .transition(clock)
    .style('opacity', 0)
    .remove()
}

function fadeHeader(header: HTMLElement, prior: HTMLElement, clock: SceneClock): void {
  const isFading = prior.querySelector(`.${LEAVING_HEADER}`) !== null
  let hasChanged = isFading
  for (const name of TEXT_CLASSES) {
    const text = header.querySelector<HTMLElement>(`.${name}`)
    const priorText = prior.querySelector<HTMLElement>(`:scope > .${name}`)
    const isSame = !isFading && text?.textContent === priorText?.textContent
    if (isSame) {
      priorText?.style.setProperty('visibility', 'hidden')
      continue
    }
    hasChanged = true
    if (text) {
      fadeIn(text, clock)
    }
  }
  if (!hasChanged) {
    return
  }
  const leaving = document.createElement('div')
  leaving.className = LEAVING_HEADER
  Object.assign(leaving.style, { position: 'absolute', top: '0', left: '0', right: '0' })
  // Only its texts: the background would cover the new ones.
  Object.assign(prior.style, { background: 'none', borderColor: 'transparent' })
  leaving.append(prior)
  header.style.position = 'relative'
  header.append(leaving)
  fadeOut(leaving, clock)
}

function markupOf(legend: SVGGElement): string {
  return legend.outerHTML.replace(PAINT_IDS, '$1')
}

function fadeLegend({ legend }: MapContext, prior: PriorLook, clock: SceneClock): void {
  const plot = legend.parentElement!
  const plotTransform = plot.getAttribute('transform')!
  const isSame = prior.legends.length === 1
    && prior.plotTransform === plotTransform
    && markupOf(prior.legend!) === markupOf(legend)
  const wasEmpty = prior.legends.every(({ childElementCount }) => childElementCount === 0)
  if (isSame || (wasEmpty && legend.childElementCount === 0)) {
    return
  }
  fadeIn(legend, clock)
  if (wasEmpty) {
    return
  }
  const [left, top] = plotTransform.slice('translate('.length, -1).split(',').map(Number)
  const leaving = d3.select(plot)
    .append('g')
    .attr('class', LEAVING_LEGEND)
    .attr('transform', `translate(${-left},${-top}) ${prior.plotTransform}`)
    .node()!
  leaving.append(...prior.patterns, ...prior.legends)
  fadeOut(leaving, clock)
}

/** Cross-fades the texts and the legend on the clock of the scene change. Without one, the new ones are already there. */
export function fadeLook(ctx: MapContext, prior: PriorLook): void {
  const { activeTransition } = getSceneTransition(ctx.container)
  if (!activeTransition) {
    return
  }
  const header = ctx.container.querySelector<HTMLElement>(HEADER_SELECTOR)
  if (header && prior.header) {
    fadeHeader(header, prior.header, activeTransition)
  }
  if (prior.legend) {
    fadeLegend(ctx, prior, activeTransition)
  }
}

/** Shows the new texts at once. The legend is drawn again with the plot. */
export function settleHeader(container: HTMLElement): void {
  container.querySelector(`.${LEAVING_HEADER}`)?.remove()
  const texts = container.querySelectorAll<HTMLElement>(`${HEADER_SELECTOR} > *`)
  texts.forEach(({ style }) => style.removeProperty('opacity'))
}
