import * as d3 from 'd3'
import 'd3-transition'
import { D3Blueprint } from 'd3-blueprint'
import type { AxisRange, Margin } from '../types'
import { buildNumberFormatter } from '../format-helpers'
import { computeLinearDomain } from '../scale-helpers'
import { measureMaxTextWidth } from '../text-measure'
import type { ScaleType } from '../../enums'
import { resolveBackgroundColor } from '../contrast'

export interface CanvasElements {
  svg: SVGSVGElement
  chartArea: SVGGElement
  width: number
  height: number
  margin: Margin
  /** Margins above and below the plot that the header and the footer leave visible. */
  room: Pick<Margin, 'top' | 'bottom'>
}

/**
 * Compute the margin delta between a prior cached margin and the current one.
 * In constrained mode, uses `stableTop` (renderer-only margin, excluding
 * headerH) so the dy doesn't include header height changes. This prevents
 * axes from sliding vertically when the header wraps differently.
 */
export function computeMarginDelta(
  priorMargin: Pick<Margin, 'top' | 'left'> | undefined,
  currentMargin: Margin,
): { dx: number, dy: number } | undefined {
  if (!priorMargin) {
    return undefined
  }
  const priorTop = (priorMargin as Margin & { stableTop?: number }).stableTop ?? priorMargin.top
  const currentTop = (currentMargin as Margin & { stableTop?: number }).stableTop ?? currentMargin.top
  return {
    dx: priorMargin.left - currentMargin.left,
    dy: priorTop - currentTop,
  }
}

export const DEFAULT_MARGIN: Margin = {
  top: 12,
  right: 20,
  bottom: 24,
  left: 50,
}

// Tick labels render at 10px (chart.scss, --bc-axis-tick-font-size).
const TICK_LABEL_FONT_PX = 10

export const DEFAULT_WIDTH = 600
export const DEFAULT_HEIGHT = 400

/**
 * Smallest share of the canvas the plot area is allowed to keep, once the header
 * and footer of a constrained frame have their room. Every margin here is an
 * estimate (a tick label column, an arc label column), and estimates that add
 * up to more than the canvas leave a plot of
 * zero or less, which paints nothing at all. Scaling the pair back down keeps
 * their ratio, so the plot stays where the estimate put it, only smaller.
 */
export const MIN_PLOT_SHARE = 0.25

function fitMargins(total: number, near: number, far: number): [number, number] {
  const used = near + far
  const minPlot = total * MIN_PLOT_SHARE
  if (used <= 0 || total - used >= minPlot) {
    return [near, far]
  }
  const scale = Math.max(0, total - minPlot) / used
  return [near * scale, far * scale]
}

class CanvasChart extends D3Blueprint<Margin[]> {
  initialize() {
    this.configDefine('totalWidth', { defaultValue: DEFAULT_WIDTH })
    this.configDefine('totalHeight', { defaultValue: DEFAULT_HEIGHT })

    this.layer('svg', this.base, {
      dataBind: (sel, data) => sel.selectAll('svg').data(data),
      insert: sel => sel.append('svg'),
      events: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        enter: (sel: any) => {
          const w = this.config('totalWidth') as number
          const h = this.config('totalHeight') as number
          sel
            .attr('width', w)
            .attr('height', h)
            .append('g')
            .attr('transform', (m: Margin) => `translate(${m.left},${m.top})`)
        },
      },
    })
  }
}

const AUTO_INSIDE_THRESHOLD = 400
/** Px reserved between inside-mode tick labels and the SVG content edge. */
const INSIDE_LABEL_EDGE_BUFFER = 2
const LABEL_PADDING = 2
// d3 axisLeft positions text at x=-9 (inner tick size 6 + padding 3)
const D3_AXIS_LABEL_OFFSET = 9

/**
 * Estimate the pixel width of the widest tick label for a vertical axis.
 * Uses an offscreen canvas for measurement, falling back to character-count estimation.
 */
export function estimateVerticalLabelWidth(
  values: number[],
  range?: AxisRange,
  numberFormat?: string | null,
  scaleType?: string,
): number {
  const [domainMin, domainMax] = computeLinearDomain(values, range, scaleType as ScaleType)

  const scale = scaleType === 'log'
    ? d3.scaleSymlog().domain([domainMin, domainMax]).nice()
    : d3.scaleLinear().domain([domainMin, domainMax]).nice()

  return estimateScaleLabelWidth(scale, numberFormat)
}

export function estimateScaleLabelWidth(
  scale: { ticks: (n?: number) => number[], tickFormat: (n?: number) => (v: number) => string },
  numberFormat?: string | null,
): number {
  const ticks = scale.ticks()
  const fmt = numberFormat
    ? (buildNumberFormatter(numberFormat) ?? scale.tickFormat())
    : scale.tickFormat()

  const labels = ticks.map(t => fmt(t))
  if (labels.length === 0) {
    return 0
  }

  return Math.ceil(measureMaxTextWidth(labels, TICK_LABEL_FONT_PX)) + LABEL_PADDING + D3_AXIS_LABEL_OFFSET
}

/**
 * Estimate the pixel width of the widest string label (for band/category axes).
 */
export function estimateCategoryLabelWidth(labels: string[]): number {
  if (labels.length === 0) {
    return 0
  }
  return Math.ceil(measureMaxTextWidth(labels, TICK_LABEL_FONT_PX)) + LABEL_PADDING + D3_AXIS_LABEL_OFFSET
}

/**
 * Compute margin overrides based on axis label positions.
 * When labels are inside or off, the corresponding margin is removed
 * so the chart area is flush with the container edges.
 * "auto" resolves based on available container width.
 */
export function labelPositionMargins(
  containerWidth: number,
  verticalLabelPosition?: string,
  horizontalLabelPosition?: string,
  verticalDirection?: string,
  verticalLabelWidth?: number,
  showHorizontalAxis?: boolean,
): Partial<Margin> {
  const overrides: Partial<Margin> = {}
  const labelW = verticalLabelWidth ?? 50

  const vDir = verticalDirection ?? 'left'
  const vPos = verticalLabelPosition ?? 'auto'
  const effectiveV = vPos === 'auto'
    ? (containerWidth > 0 && containerWidth < AUTO_INSIDE_THRESHOLD ? 'inside' : 'outside')
    : vPos
  const vLabelsInside = effectiveV === 'inside'
  const vLabelsHidden = effectiveV === 'off'
  if (vDir === 'right') {
    overrides.left = 0
    if (vLabelsInside) {
      overrides.right = INSIDE_LABEL_EDGE_BUFFER
    }
    else if (vLabelsHidden) {
      overrides.right = 0
    }
    else {
      overrides.right = labelW
    }
  }
  else {
    overrides.right = (showHorizontalAxis !== false) ? 15 : 0
    if (vLabelsInside) {
      overrides.left = INSIDE_LABEL_EDGE_BUFFER
    }
    else if (vLabelsHidden) {
      overrides.left = 0
    }
    else {
      overrides.left = labelW
    }
  }
  // Inside labels sit above the top grid line — add top padding
  if (vLabelsInside) {
    overrides.top = 35
  }

  if (horizontalLabelPosition === 'inside' || horizontalLabelPosition === 'off') {
    // Only collapse the bottom margin when the labels themselves go away. Both
    // 'auto' and 'outside' draw them below the chart area, and hiding the axis
    // only removes its domain line, so collapsing the margin there painted the
    // labels below the SVG bottom edge. Category labels on a band scale can't
    // move inside either: they would overlap the bars.
    overrides.bottom = 5
  }

  return overrides
}

/**
 * Size a render backend declared on the element itself. A headless container
 * has no layout engine, so getBoundingClientRect() reads zero there and the
 * requested width/height would never reach the layout.
 */
function declaredSize(el: HTMLElement, key: 'bcContentWidth' | 'bcContentHeight'): number {
  return parseFloat(el.dataset[key] ?? '') || 0
}

/**
 * Return the inner content dimensions of an element (excluding CSS padding).
 */
export function contentSize(el: HTMLElement): { width: number, height: number } {
  const rect = el.getBoundingClientRect()
  // A CSS transform (a scaled thumbnail) shrinks the rect but not the layout
  // box; only then fall back to the integer-rounded client size.
  const transformed = el.offsetWidth > 0 && (Math.abs(rect.width - el.offsetWidth) >= 1 || Math.abs(rect.height - el.offsetHeight) >= 1)
  const outerWidth = transformed ? el.clientWidth : rect.width
  const outerHeight = transformed ? el.clientHeight : rect.height
  const cs = getComputedStyle(el)
  const width = outerWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
  const height = outerHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0)
  return {
    width: width > 0 ? width : declaredSize(el, 'bcContentWidth'),
    height: height > 0 ? height : declaredSize(el, 'bcContentHeight'),
  }
}

/**
 * Insert a background rect as the first child of the chart SVG so the frame
 * background survives bare-SVG extraction (MCP renders, resvg rasterization,
 * any consumer serializing the SVG without the HTML frame's CSS).
 *
 * The CSS rule `.bc-frame .bc-canvas-bg { fill: var(--bc-frame-bg, ...) }`
 * overrides the presentation attribute in browsers, so live theme switches
 * keep working; headless environments without stylesheets fall back to the
 * attribute resolved here.
 *
 * Skipped for frameless renders (thumbnails) and when the BPC opted out via
 * `transparentBackground = true` (createFrame marks the wrapper with an
 * inline `--bc-frame-bg: transparent`, readable without CSS resolution).
 */
function applyCanvasBackground(svg: SVGSVGElement, body: HTMLElement): void {
  const wrapper = body.closest('.bc-frame') as HTMLElement | null
  if (!wrapper) {
    return
  }
  if (wrapper.style.getPropertyValue('--bc-frame-bg').trim() === 'transparent') {
    return
  }
  svg.querySelector('.bc-canvas-bg')?.remove()
  const rect = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect')
  rect.setAttribute('class', 'bc-canvas-bg')
  rect.setAttribute('width', '100%')
  rect.setAttribute('height', '100%')
  rect.setAttribute('fill', resolveBackgroundColor(wrapper))
  svg.insertBefore(rect, svg.firstChild)
}

export function createCanvas(
  body: HTMLElement,
  margin?: Partial<Margin>,
): CanvasElements {
  const m: Margin = { ...DEFAULT_MARGIN, ...margin }

  const isConstrained = body.closest('.bc-frame--constrained') != null

  // In constrained mode the body fills the full frame (inset: 0). The SVG
  // size never changes between scenes.
  //
  // m.top picks up the live header height measured by createFrame, so the
  // chart area shrinks when the header grows and expands again when it
  // shrinks. stableTop (see below) keeps axes from sliding during the
  // transition. The header floats on top with an opaque background, and
  // the chart content always starts below it.
  const headerH = isConstrained ? parseFloat(body.dataset.headerH || '0') : 0
  const footerH = isConstrained ? parseFloat(body.dataset.footerH || '0') : 0
  if (isConstrained) {
    // Store the renderer-only top margin (excluding headerH) so renderers
    // can compute a stable marginDelta.dy that doesn't include the variable
    // header height. This prevents axes from sliding vertically when the
    // header changes between scenes.
    ;(m as Margin & { stableTop?: number }).stableTop = m.top
  }

  const inner = contentSize(body)
  const totalWidth = inner.width > 0 ? inner.width : DEFAULT_WIDTH

  const totalHeight = inner.height > 0 ? inner.height : DEFAULT_HEIGHT

  ;[m.left, m.right] = fitMargins(totalWidth, m.left, m.right)
  const roomH = totalHeight - headerH - footerH
  if (roomH > 0) {
    const [top, bottom] = fitMargins(roomH, m.top, m.bottom)
    m.top = headerH + top
    m.bottom = footerH + bottom
  }
  else {
    ;[m.top, m.bottom] = fitMargins(totalHeight, headerH + m.top, footerH + m.bottom)
  }

  const width = totalWidth - m.left - m.right
  const height = totalHeight - m.top - m.bottom
  const room = { top: Math.max(0, m.top - headerH), bottom: Math.max(0, m.bottom - footerH) }

  const chart = new CanvasChart(d3.select(body))
  chart.config({ totalWidth, totalHeight })
  chart.draw([m])

  const svg = body.querySelector('svg') as SVGSVGElement
  const chartArea = svg.querySelector('g') as SVGGElement

  applyCanvasBackground(svg, body)

  // In constrained-height mode the body's flex-allocated height may shift
  // slightly after the scene player teleports into the footer. Use viewBox +
  // preserveAspectRatio="none" so the SVG stretches to fill the body exactly.
  if (isConstrained) {
    svg.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`)
    svg.setAttribute('preserveAspectRatio', 'none')
    // Remove intrinsic width/height so the SVG is sized purely by CSS.
    svg.removeAttribute('width')
    svg.removeAttribute('height')
    svg.style.width = '100%'
    svg.style.height = '100%'
    svg.style.display = 'block'
  }

  return { svg, chartArea, width, height, margin: m, room }
}
