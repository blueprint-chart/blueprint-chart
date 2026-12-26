import type { ChartData, FrameOptions, OverlayConfig } from '../charts/types'
import { containerId } from '../charts/clip-path-helper'
import { OVERLAY_CHART_TYPES, resolveOverlays } from '../charts/overlays/overlays'
import { describeMap, type MapParts } from '../charts/types/map/a11y'

export interface ChartAccessibility {
  /** Accessible name: what a screen reader announces for the graphic. */
  label: string
  /** Long description: the author's alt text, else their description then a summary of the plotted data. */
  description: string
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function summariseData(kind: string, data: ChartData): string {
  if (kind === 'scatter chart') {
    return `${kind} of ${data.labels.length} points.`
  }
  const series = data.series ?? []
  const values = (series.length > 0 ? series.flatMap(s => s.values) : data.values)
    .filter(value => Number.isFinite(value))
  const categories = `${data.labels.length} categor${data.labels.length === 1 ? 'y' : 'ies'}`
  const across = series.length > 0
    ? ` across ${series.length} series (${series.map(s => s.name).join(', ')})`
    : ''
  const range = values.length > 0
    ? `, values from ${Math.min(...values)} to ${Math.max(...values)}`
    : ''
  return `${kind} of ${categories}${across}${range}.`
}

export function buildChartAccessibility(
  chartType: string,
  frame: FrameOptions | null | undefined,
  data: ChartData,
  overlays?: OverlayConfig[],
  stackMode?: string,
  mapParts?: MapParts,
): ChartAccessibility {
  const kind = `${chartType.replace(/-/g, ' ')} chart`
  const title = frame?.title ? collapseWhitespace(frame.title) : ''
  const description = frame?.description ? collapseWhitespace(frame.description) : ''
  const altText = frame?.altText ? collapseWhitespace(frame.altText) : ''
  const hasOverlays = OVERLAY_CHART_TYPES.has(chartType)
  const resolved = resolveOverlays(data, hasOverlays ? overlays : undefined, chartType, stackMode)
  const includes = resolved.overlays.map(overlay => `Includes ${collapseWhitespace(overlay.title)}.`)
  const fades = resolved.overlays
    .filter(overlay => overlay.kind === 'range' && overlay.muteRef !== undefined && Number.isFinite(overlay.muteRef))
    .map(overlay => `Faded bars: ${collapseWhitespace(overlay.title)} includes ${overlay.muteRef}.`)
  const targets = resolved.overlays
    .filter(overlay => overlay.kind === 'value' && (overlay.aboveColor !== undefined || overlay.belowColor !== undefined))
    .map(overlay => `Bars are colored by whether they reach ${collapseWhitespace(overlay.title)}.`)
  const isDrawnMap = chartType === 'map' && mapParts !== undefined
  const summary = isDrawnMap ? describeMap(mapParts) : summariseData(kind, resolved.data)
  return {
    label: title || kind,
    description: altText || [description, summary, ...includes, ...fades, ...targets].filter(Boolean).join(' '),
  }
}

/** Upserts a direct `<title>`/`<desc>` child, keeping `<title>` first. */
function setMetadata(svg: SVGSVGElement, tag: 'title' | 'desc', text: string): Element {
  const existing = Array.from(svg.children).find(child => child.tagName === tag)
  const element = existing ?? svg.ownerDocument.createElementNS(SVG_NS, tag)
  element.textContent = text
  if (!existing) {
    svg.insertBefore(element, svg.firstChild)
  }
  return element
}

/**
 * Without this the plot is an unlabelled pile of shapes: assistive technology
 * walks into the marks and announces nothing about the graphic. `role="img"`
 * collapses the subtree to one node, and `aria-label` names it. A renderer
 * whose marks or controls can be reached makes the plot a group, as an image
 * would hide them.
 */
export function applyChartAccessibility(svg: SVGSVGElement, a11y: ChartAccessibility): void {
  if (!svg.hasAttribute('role')) {
    svg.setAttribute('role', 'img')
  }
  svg.setAttribute('aria-label', a11y.label)
  const description = setMetadata(svg, 'desc', a11y.description)
  setMetadata(svg, 'title', a11y.label)
  if (svg.getAttribute('role') === 'group') {
    description.id = containerId(svg, 'description', 'bc-description')
    svg.setAttribute('aria-describedby', description.id)
  }
}
