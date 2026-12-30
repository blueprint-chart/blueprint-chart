import * as d3 from 'd3'
import 'd3-transition'
import type { ChartData, ChartOptions } from '../../types'
import { createFrame } from '../../frame/frame'
import { createCanvas, contentSize, labelPositionMargins, estimateVerticalLabelWidth, computeMarginDelta } from '../../canvas/canvas'
import { resolveHorizontalAxisBottom } from '../../axis/horizontal-axis'
import { AxisService } from '../../axis/axis-service'
import { computeLinearDomain, resolveBarGapPadding } from '../../scale-helpers'
import { createTooltipPlugin } from '../../plugins/tooltip'
import { resolveOverlays, barCue, rowIndex, overlayDomainValues, overlayTooltipFormat, mountOverlayLayer, drawOverlayLegend, overlayKeyEntries, whiskerEdge, type OverlayGeometry } from '../../overlays/overlays'
import { overlayKeyLayout } from '../../overlays/overlay-key'
import { createCrosshairPlugin } from '../../plugins/crosshair'
import { createAnnotationPlugin, snapshotAnnotations, type AnnotationSnapshot } from '../../plugins/annotations'
import { resolveBackgroundColor, contrastTextColor } from '../../contrast'
import { formatValueLabel, percentValueLabel } from '../../format-helpers'
import { buildColorOverrides } from '../../plugins/colorize'
import { setRenderTransition, fadeIn, snapshotForFadeOut, commitFadeOut } from '../../motion'
import { getCachedChart, setCachedChart } from '../../transition-cache'
import { ensureClipPath } from '../../clip-path-helper'
import { createPluginHost } from '../../plugins/plugin-host'
import { ValueLabelPosition, LabelPosition } from '../../../enums'
import { sortByValue } from '../../sort-helpers'
import { featureJoin, getSceneTransition, tweenPlotFrame, type PlotRect, type SceneTransition } from '../../../transitions'
import { highlightTargetSet, highlightOpacity, CUE_FADE_OPACITY } from '../../plugins/highlight'
import { shouldRenderValueLabel } from '../../value-label-fit'
import { CATEGORY_LABEL_HEIGHT, categoryLabelLineHeight } from '../../category-label-line'
import { DEFAULT_COLORS as DEFAULT_PALETTE } from '../../palettes'

export const DEFAULT_COLORS = [DEFAULT_PALETTE[0]]
const VALUE_LABEL_GAP = 4
// Cap height of an 11px numeral: the only part of a value label that sits above
// its baseline, and the reason DEFAULT_MARGIN.top fits exactly one such label.
const VALUE_LABEL_CAP_PX = 8

/** Plot geometry a value label has to stay inside of. */
interface LabelBounds {
  plotHeight: number
  marginTop: number
  marginBottom: number
}

interface BarDatum {
  label: string
  value: number
}

interface WaterfallDatum {
  label: string
  value: number
  y0: number
  y1: number
  isTotal: boolean
}

export function render(
  container: HTMLElement,
  rawData: ChartData,
  options: ChartOptions = {},
  transition = false,
): void {
  setRenderTransition(transition)
  let fadeOverlay: HTMLElement | null = null
  let priorAnnotations: Map<string, AnnotationSnapshot> | undefined
  let priorMargin: { top: number, left: number, right: number, bottom: number } | undefined
  let priorPlotRect: PlotRect | undefined
  // Prior bar rects, re-inserted into the featureJoin layer so the data-join
  // matches them as updates: that gives the resize tween its "from" shape.
  let priorBars: Element[] = []
  let priorOverlays: Element[] = []
  let priorValueLabels: Element[] = []
  const axes = AxisService.for(container)
  if (transition) {
    const cached = getCachedChart(container)
    priorMargin = cached?.margin
    priorPlotRect = cached?.plotRect
    axes.detach()
    if (cached?.chartType === 'bar-vertical') {
      priorBars = Array.from(container.querySelectorAll('.bc-frame .bc-bar'))
      priorOverlays = Array.from(container.querySelectorAll('.bc-frame .bc-overlay'))
      priorValueLabels = Array.from(container.querySelectorAll('.bc-frame .bc-value-label-group'))
    }
    else if (cached) {
      fadeOverlay = snapshotForFadeOut(container)
    }
    // Snapshot annotation positions before clearing
    priorAnnotations = new Map()
    for (const el of container.querySelectorAll('.bc-frame .bc-annotations, .bc-frame .bc-annotations-range')) {
      for (const [k, v] of snapshotAnnotations(el)) {
        priorAnnotations.set(k, v)
      }
    }
    container.replaceChildren()
  }

  const { body } = createFrame(container, options.frame)
  const resolved = resolveOverlays(rawData, options.overlays)
  const data = resolved.data
  const containerWidth = contentSize(body).width
  const useCategoryLabelLine = options.categoryLabelLine === true
  const vLabelW = estimateVerticalLabelWidth(data.values, options.verticalAxis?.range, options.verticalAxis?.numberFormat, options.verticalAxis?.scaleType)
  const effectiveHLabelPosition = useCategoryLabelLine ? LabelPosition.Off : options.horizontalAxis?.labelPosition
  const lpMargins = labelPositionMargins(containerWidth, options.verticalAxis?.labelPosition, effectiveHLabelPosition, options.verticalAxis?.direction, vLabelW)
  if (!useCategoryLabelLine) {
    const availableX = Math.max(0, containerWidth - (lpMargins.left ?? 50) - (lpMargins.right ?? 20))
    const rotatedBottom = resolveHorizontalAxisBottom(data.labels, availableX, options.horizontalAxis)
    if (rotatedBottom !== undefined) {
      lpMargins.bottom = rotatedBottom
    }
  }
  const keyEntries = overlayKeyEntries(resolved.overlays)
  const keyLayout = overlayKeyLayout(keyEntries, options, containerWidth, lpMargins, useCategoryLabelLine)
  const { chartArea, width, height, margin, room } = createCanvas(body, keyLayout.margins)
  const categoryLabelOffset = useCategoryLabelLine ? categoryLabelLineHeight(height) : 0
  const barAreaHeight = height - categoryLabelOffset
  const marginDelta = computeMarginDelta(priorMargin, margin)
  // Plot rect (clip height = barAreaHeight) cached for the next same-type
  // transition's frame-geometry `from`, and used by the tween below.
  const plotRect: PlotRect = { left: margin.left, top: margin.top, width, height: barAreaHeight }

  const labels = sortByValue(data.labels, (_, i) => data.values[i], options.sort)
  // A cell the parser could not read is a gap, not a zero: it keeps its slot in
  // the band domain but gets no mark and no label.
  const barData: BarDatum[] = labels
    .map(l => ({ label: l, value: data.values[data.labels.indexOf(l)] }))
    .filter(d => Number.isFinite(d.value))

  const swapLabelValue = options.swapLabelValue === true
  const isWaterfall = options.waterfall === true

  // Build waterfall data (cumulative y0/y1) when enabled
  const waterfallData: WaterfallDatum[] = []
  if (isWaterfall) {
    let cumulative = 0
    for (const d of barData) {
      const y0 = cumulative
      cumulative += d.value
      waterfallData.push({ label: d.label, value: d.value, y0, y1: cumulative, isTotal: false })
    }
    if (options.waterfallTotal) {
      waterfallData.push({ label: 'Total', value: cumulative, y0: 0, y1: cumulative, isTotal: true })
    }
  }

  // Normal: x = scaleBand (labels), y = scaleLinear (values)
  const allLabels = isWaterfall ? waterfallData.map(d => d.label) : labels
  const x = d3.scaleBand<string>()
    .domain(allLabels)
    .range([0, width])
    .padding(resolveBarGapPadding(options.barGap))

  const useLog = options.verticalAxis?.scaleType === 'log'
  const overlayLabels = isWaterfall
    ? waterfallData.filter(d => !d.isTotal).map(d => d.label)
    : labels
  const overlayRows = overlayLabels.map(label => data.labels.indexOf(label))
  const waterfallSteps = waterfallData.filter(d => !d.isTotal)
  const waterfallBaseEntries = waterfallSteps.map(d => [data.labels.indexOf(d.label), d.y0] as const)
  const waterfallBase = new Map(waterfallBaseEntries)
  const overlayBase = (row: number) => isWaterfall ? (waterfallBase.get(row) ?? 0) : 0
  const barDomainValues = isWaterfall
    ? waterfallData.flatMap(d => [d.y0, d.y1])
    : barData.map(d => d.value)
  const domainValues = [...barDomainValues, ...overlayDomainValues(resolved.overlays, overlayRows, overlayBase)]
  // eslint-disable-next-line prefer-const
  let [domainMin, domainMax] = computeLinearDomain(domainValues, options.verticalAxis?.range, options.verticalAxis?.scaleType)
  // Extend domain to leave room for value labels below negative bars
  if (options.valueLabels && domainMin < 0 && options.verticalAxis?.range?.min == null) {
    const span = domainMax - domainMin
    domainMin -= span * 0.1
  }
  const y = useLog
    ? d3.scaleSymlog().domain([domainMin, domainMax]).nice().range([barAreaHeight, 0])
    : d3.scaleLinear().domain([domainMin, domainMax]).nice().range([barAreaHeight, 0])

  axes.attach(chartArea, marginDelta)
  const hAxisBase = swapLabelValue && options.valueLabels && !isWaterfall
    ? (() => {
        const valueMap = new Map(barData.map(d => [d.label, d.value]))
        return {
          ...options.horizontalAxis,
          width,
          tickFormat: (label: string) => String(valueMap.get(label) ?? label),
        }
      })()
    : { ...options.horizontalAxis, width }
  const hAxisOpts = useCategoryLabelLine ? { ...hAxisBase, labelPosition: LabelPosition.Off } : hAxisBase
  axes.update({
    vertical: { scale: y, height, options: { ...options.verticalAxis, gridWidth: width, topPadding: margin.top } },
    horizontal: { scale: x, height, options: hAxisOpts },
  })

  // Zero baseline when domain spans zero
  if (!useLog && domainMin < 0 && domainMax > 0) {
    d3.select(chartArea).append('line')
      .attr('class', 'bc-zero-baseline')
      .attr('x1', 0).attr('x2', width)
      .attr('y1', y(0)).attr('y2', y(0))
      .attr('stroke', '#666').attr('stroke-width', 1)
  }

  const colorOverrides = buildColorOverrides(options.colorizes)
  const rowOf = rowIndex(data.labels)
  const cueFor = (label: string, value: number) => barCue(resolved.overlays, rowOf.get(label) ?? -1, value)
  const barColor = (label: string, value: number) => {
    const override = colorOverrides.get(label)
    const cue = cueFor(label, value)
    const negative = value < 0 && options.negativeColor
    const palette = (options.colors ?? DEFAULT_COLORS)[0]
    return override ?? cue.color ?? (negative || palette)
  }
  const barOpacity = (label: string, value: number) => {
    const base = highlightOpacity(highlightTargets, label)
    return cueFor(label, value).faded ? CUE_FADE_OPACITY * base : base
  }
  const highlightTargets = highlightTargetSet(options.highlights, allLabels)

  // Clip bars to the chart area so they truncate at axis boundaries.
  // Stable id per (container, key) keeps <defs> from growing on re-renders.
  const svg = chartArea.ownerSVGElement!
  const clipId = ensureClipPath(svg, container, 'bars', { x: 0, y: 0, width, height: barAreaHeight })
  const defs = d3.select(svg).select<SVGDefsElement>('defs')
  // Stable suffix derived from the clip id so connection-gradient ids are
  // also deterministic across renders for the same container.
  const idSuffix = clipId.replace(/^bc-clip-/, '')
  const clippedGroup = d3.select(chartArea).append('g').attr('clip-path', `url(#${clipId})`)

  // Bar backgrounds — full-size rects behind each bar at low opacity
  if (options.barBackground) {
    const bgColor = (options.colors ?? DEFAULT_COLORS)[0]
    const bgLabels = isWaterfall ? allLabels : barData.map(d => d.label)
    clippedGroup.selectAll<Element, string>('.bc-bar-bg')
      .data(bgLabels, d => d)
      .enter()
      .append('rect')
      .attr('class', 'bc-bar-bg')
      .attr('x', (d: string) => x(d) ?? 0)
      .attr('y', 0)
      .attr('width', x.bandwidth())
      .attr('height', barAreaHeight)
      .attr('fill', bgColor)
      .attr('opacity', 0.18)
  }

  // Bar separators — lines between adjacent bands
  const sepLabels = isWaterfall ? allLabels : barData.map(d => d.label)
  if (options.barSeparators && sepLabels.length > 1) {
    const step = x.step()
    for (let i = 1; i < sepLabels.length; i++) {
      const xPos = (x(sepLabels[i - 1]) ?? 0) + x.bandwidth() + (step - x.bandwidth()) / 2
      clippedGroup.append('line')
        .attr('class', 'bc-bar-separator')
        .attr('x1', xPos).attr('x2', xPos)
        .attr('y1', 0).attr('y2', barAreaHeight)
        .attr('stroke', 'currentColor')
        .attr('opacity', 0.15)
    }
  }

  // Connection areas between adjacent bars — filled polygon between bar tops,
  // appended to clippedGroup before the bars so they stay below in z-order.
  if (!isWaterfall && options.connectedColumns && barData.length > 1) {
    const connOpacity = options.connectionsOpacity ?? 0.15
    for (let i = 0; i < barData.length - 1; i++) {
      const curr = barData[i]
      const next = barData[i + 1]
      if (
        curr.value == null || next.value == null
        || Number.isNaN(curr.value) || Number.isNaN(next.value)
        || curr.value === 0 || next.value === 0
      ) {
        continue
      }
      const xCurrRight = (x(curr.label) ?? 0) + x.bandwidth()
      const xNextLeft = x(next.label) ?? 0
      const yCurrTop = Math.min(y(0), y(curr.value))
      const yNextTop = Math.min(y(0), y(next.value))
      const yBottom = y(0)
      const fillLeft = barColor(curr.label, curr.value)
      const fillRight = barColor(next.label, next.value)
      let fillAttr: string
      if (fillLeft === fillRight) {
        fillAttr = fillLeft
      }
      else {
        const gradId = `bc-conn-grad-${idSuffix}-${i}`
        const grad = defs.append('linearGradient')
          .attr('id', gradId)
          .attr('x1', '0%').attr('x2', '100%')
          .attr('y1', '0%').attr('y2', '0%')
        grad.append('stop').attr('offset', '0%').attr('stop-color', fillLeft)
        grad.append('stop').attr('offset', '100%').attr('stop-color', fillRight)
        fillAttr = `url(#${gradId})`
      }
      clippedGroup.append('polygon')
        .attr('class', 'bc-bar-connection')
        .attr('points', `${xCurrRight},${yCurrTop} ${xNextLeft},${yNextTop} ${xNextLeft},${yBottom} ${xCurrRight},${yBottom}`)
        .attr('fill', fillAttr)
        .attr('opacity', connOpacity)
        .attr('pointer-events', 'none')
    }
  }

  // Unclipped group for value labels so they are never truncated at chart edges
  const unclippedGroup = d3.select(chartArea).append('g')

  const overlaySlotStart = (label: string) => x(label) ?? 0
  const overlayGeometry: OverlayGeometry = { orientation: 'vertical', slotStart: overlaySlotStart, slotSize: x.bandwidth(), value: y, base: overlayBase }
  const mountOverlays = () => mountOverlayLayer(container, clippedGroup.node()!, priorOverlays, resolved.overlays, overlayLabels, overlayRows, () => overlayGeometry)
  const labelEdge = (label: string, barEnd: number, outward: 1 | -1) => {
    const row = rowOf.get(label) ?? -1
    return whiskerEdge(resolved.overlays, row, undefined, overlayGeometry, barEnd, outward)
  }
  const tooltipFormat = overlayTooltipFormat(resolved.overlays, data.labels, options.verticalAxis?.numberFormat)

  if (isWaterfall) {
    // Waterfall mode: render bars with cumulative offsets directly
    const totalColor = '#333'

    // Connection areas between adjacent waterfall bars — appended before
    // connector lines & bars so they paint below in z-order.
    if (options.connectedColumns && waterfallData.length > 1) {
      const connOpacity = options.connectionsOpacity ?? 0.15
      for (let i = 0; i < waterfallData.length - 1; i++) {
        const curr = waterfallData[i]
        const next = waterfallData[i + 1]
        if (next.isTotal) {
          continue
        }
        if (
          curr.value == null || next.value == null
          || Number.isNaN(curr.value) || Number.isNaN(next.value)
          || curr.value === 0 || next.value === 0
        ) {
          continue
        }
        const xCurrRight = (x(curr.label) ?? 0) + x.bandwidth()
        const xNextLeft = x(next.label) ?? 0
        const yCurrTop = y(curr.y1)
        const yNextTop = y(next.y1)
        const yCurrBottom = y(curr.y0)
        const yNextBottom = y(next.y0)
        const fillLeft = barColor(curr.label, curr.value)
        const fillRight = barColor(next.label, next.value)
        let fillAttr: string
        if (fillLeft === fillRight) {
          fillAttr = fillLeft
        }
        else {
          const gradId = `bc-conn-grad-${idSuffix}-${i}`
          const grad = defs.append('linearGradient')
            .attr('id', gradId)
            .attr('x1', '0%').attr('x2', '100%')
            .attr('y1', '0%').attr('y2', '0%')
          grad.append('stop').attr('offset', '0%').attr('stop-color', fillLeft)
          grad.append('stop').attr('offset', '100%').attr('stop-color', fillRight)
          fillAttr = `url(#${gradId})`
        }
        clippedGroup.append('polygon')
          .attr('class', 'bc-bar-connection')
          .attr('points', `${xCurrRight},${yCurrTop} ${xNextLeft},${yNextTop} ${xNextLeft},${yNextBottom} ${xCurrRight},${yCurrBottom}`)
          .attr('fill', fillAttr)
          .attr('opacity', connOpacity)
          .attr('pointer-events', 'none')
      }
    }

    // Connector lines between bars
    for (let i = 0; i < waterfallData.length - 1; i++) {
      const curr = waterfallData[i]
      const next = waterfallData[i + 1]
      if (next.isTotal) {
        break
      }
      clippedGroup.append('line')
        .attr('class', 'bc-waterfall-connector')
        .attr('x1', (x(curr.label) ?? 0) + x.bandwidth())
        .attr('x2', x(next.label) ?? 0)
        .attr('y1', y(curr.y1))
        .attr('y2', y(curr.y1))
        .attr('stroke', 'currentColor')
        .attr('stroke-dasharray', '2,2')
        .attr('opacity', 0.3)
    }

    clippedGroup.selectAll<Element, WaterfallDatum>('.bc-bar')
      .data(waterfallData, d => d.label)
      .enter()
      .append('rect')
      .attr('class', 'bc-bar')
      .attr('x', (d: WaterfallDatum) => x(d.label) ?? 0)
      .attr('y', (d: WaterfallDatum) => Math.min(y(d.y0), y(d.y1)))
      .attr('width', x.bandwidth())
      .attr('height', (d: WaterfallDatum) => Math.abs(y(d.y0) - y(d.y1)))
      .attr('fill', (d: WaterfallDatum) => {
        if (d.isTotal) {
          return totalColor
        }
        return barColor(d.label, d.value)
      })
      .attr('opacity', (d: WaterfallDatum) => {
        const faded = !d.isTotal && cueFor(d.label, d.value).faded
        const highlight = highlightOpacity(highlightTargets, d.label)
        if (faded) {
          return CUE_FADE_OPACITY * highlight
        }
        return highlightTargets.size > 0 ? highlight : null
      })

    mountOverlays()

    if (options.valueLabels) {
      const pos = options.valueLabelPosition ?? ValueLabelPosition.Auto
      const formatValue = (v: number) => formatValueLabel(v, options.verticalAxis?.numberFormat)
      unclippedGroup.selectAll<Element, WaterfallDatum>('.bc-value-label')
        .data(waterfallData, d => d.label)
        .enter()
        .append('text')
        .attr('class', 'bc-value-label')
        .attr('font-size', '11px')
        .attr('x', (d: WaterfallDatum) => (x(d.label) ?? 0) + x.bandwidth() / 2)
        .attr('y', (d: WaterfallDatum) => {
          const top = Math.min(y(d.y0), y(d.y1))
          const barH = Math.abs(y(d.y0) - y(d.y1))
          if (pos === ValueLabelPosition.Inside) {
            return top + barH / 2
          }
          const edge = d.isTotal ? undefined : labelEdge(d.label, top, -1)
          if (edge === undefined) {
            return top - 4
          }
          const capped = Math.min(barAreaHeight, edge)
          const from = Math.max(0, capped)
          return from - 4
        })
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', pos === ValueLabelPosition.Inside ? 'central' : 'auto')
        .attr('fill', (d: WaterfallDatum) => {
          if (pos === ValueLabelPosition.Inside) {
            if (!d.isTotal && cueFor(d.label, d.value).faded) {
              return 'currentColor'
            }
            return contrastTextColor(d.isTotal ? totalColor : barColor(d.label, d.value))
          }
          return 'currentColor'
        })
        .text((d: WaterfallDatum) => swapLabelValue ? d.label : formatValue(d.isTotal ? d.y1 : d.value))
    }
  }
  else {
    const orch = getSceneTransition(container)

    // Bars — one feature per category, keyed by label.
    const barLayer = clippedGroup.append('g').node()!
    // Re-insert prior bars (with their bound data) so the data-join matches them
    // as updates and tweens x/y/width/height from the prior scene's geometry.
    if (transition) {
      for (const el of priorBars) {
        barLayer.appendChild(el)
      }
    }
    featureJoin<BarDatum>(orch, {
      role: 'mark-per-category',
      parent: barLayer,
      selector: '.bc-bar',
      data: barData,
      key: d => d.label,
      insert: sel => sel.append('rect').attr('class', 'bc-bar'),
      attrs: d => ({
        x: x(d.label) ?? 0,
        y: Math.min(y(0), y(d.value)),
        width: x.bandwidth(),
        height: Math.abs(y(d.value) - y(0)),
        fill: barColor(d.label, d.value),
        opacity: barOpacity(d.label, d.value),
      }),
    })
    mountOverlays()

    // Frame-geometry tween: ease the plot origin (chart-area transform) + clip
    // from the prior scene's cached rect to this one on the SAME orchestrator
    // clock, so the bars (above), axis and value labels move in lockstep. The bar
    // rects resize via their numeric x/y/width/height tweens (no `d`); combined
    // with the origin ease this keeps the x-axis baseline pinned. Same-type only.
    tweenPlotFrame(orch, {
      svg,
      clipId,
      group: chartArea,
      from: priorPlotRect,
      to: plotRect,
      active: transition && priorBars.length > 0,
    })

    // Plugins host — kept on the legacy D3Blueprint API. Mounting on clippedGroup
    // so plugins find the `.bc-bar` elements featureJoin inserts. The draw is
    // deferred into the commit flush (when transitioning) so plugins bind after
    // featureJoin has created the marks, not before.
    const chart = createPluginHost(clippedGroup)
    if (options.tooltips) {
      chart.use(createTooltipPlugin({ numberFormat: options.verticalAxis?.numberFormat, format: tooltipFormat }))
    }
    if (options.crosshair) {
      chart.use(createCrosshairPlugin({
        width, height: barAreaHeight, direction: options.crosshairDirection, style: options.crosshairStyle, color: options.crosshairColor }))
    }
    if (options.annotations?.length) {
      chart.use(createAnnotationPlugin(options.annotations, {
        scaleX: x, scaleY: y, data: barData, width, height: barAreaHeight, backgroundColor: resolveBackgroundColor(container), transition, priorAnnotations }))
    }
    const drawPlugins = () => chart.draw(barData)
    if (orch.state === 'committing') {
      orch.register(drawPlugins)
    }
    else {
      drawPlugins()
    }

    if (options.valueLabels) {
      unclippedGroup.node()!.append(...priorValueLabels)
      renderValueLabels(unclippedGroup, barData, x, y, {
        orch,
        position: options.valueLabelPosition,
        barColor,
        isFaded: d => cueFor(d.label, d.value).faded,
        transition,
        swapLabelValue,
        percent: options.valueLabels === 'percent',
        total: d3.sum(barData, d => d.value),
        formatValue: v => formatValueLabel(v, options.verticalAxis?.numberFormat),
        bounds: { plotHeight: barAreaHeight, marginTop: room.top, marginBottom: room.bottom },
        edge: d => labelEdge(d.label, y(d.value), d.value < 0 ? 1 : -1),
      })
    }
  }

  // Category labels on separate line
  if (useCategoryLabelLine) {
    const labelGroup = d3.select(chartArea).append('g').attr('class', 'bc-category-labels')
    for (const label of allLabels) {
      labelGroup.append('text')
        .attr('class', 'bc-category-label')
        .attr('x', (x(label) ?? 0) + x.bandwidth() / 2)
        .attr('y', barAreaHeight + CATEGORY_LABEL_HEIGHT / 2)
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', 'central')
        .attr('font-size', '10px')
        .attr('font-weight', '600')
        .attr('fill', 'currentColor')
        .text(label)
    }
  }

  if (keyLayout.show) {
    const placement = keyLayout.place(width, height, margin)
    drawOverlayLegend(chartArea, keyEntries, placement)
  }

  setCachedChart(container, { chartType: 'bar-vertical', margin, plotRect })

  if (fadeOverlay) {
    fadeIn(clippedGroup.node()!)
    commitFadeOut(container, fadeOverlay)
  }
}

function valueLabelAttrs(
  d: BarDatum,
  x: d3.ScaleBand<string>,
  y: d3.ScaleLinear<number, number> | d3.ScaleSymLog<number, number>,
  pos: ValueLabelPosition,
  bounds: LabelBounds,
  edge: number | undefined,
) {
  const tx = (x(d.label) ?? 0) + x.bandwidth() / 2
  const anchor = 'middle'
  // Bars are clipped to the plot, so the label follows the visible mark rather
  // than the raw datum: a value the axis range excludes keeps its label on the
  // canvas instead of being painted above or below the SVG.
  const clip = (v: number) => Math.max(0, Math.min(bounds.plotHeight, v))
  const barTop = clip(Math.min(y(0), y(d.value)))
  const barBottom = clip(Math.max(y(0), y(d.value)))
  const negative = d.value < 0
  const markEnd = y(d.value)
  const truncated = markEnd < 0 || markEnd > bounds.plotHeight
  const barEnd = negative ? barBottom : barTop
  const outsideFrom = edge === undefined ? barEnd : clip(edge)
  const outsideTy = negative ? outsideFrom + VALUE_LABEL_GAP : outsideFrom - VALUE_LABEL_GAP
  const fitsOutside = negative
    ? outsideTy + VALUE_LABEL_CAP_PX <= bounds.plotHeight + bounds.marginBottom
    : outsideTy - VALUE_LABEL_CAP_PX >= -bounds.marginTop
  // A mark clipped to nothing has no inside to hold the label: fall back to the
  // outside position, which the clip above has already pulled into the plot.
  const roomInside = barBottom - barTop
  const isInside = (pos === ValueLabelPosition.Inside || (edge === undefined && (truncated || !fitsOutside)))
    && roomInside >= VALUE_LABEL_CAP_PX + VALUE_LABEL_GAP
  if (isInside) {
    return { tx, ty: (barTop + barBottom) / 2, anchor, baseline: 'central', isInside }
  }
  const lowestTy = VALUE_LABEL_CAP_PX - bounds.marginTop
  const highestTy = bounds.plotHeight + bounds.marginBottom - VALUE_LABEL_CAP_PX
  const raisedTy = Math.max(lowestTy, outsideTy)
  const fittedTy = Math.min(highestTy, raisedTy)
  const ty = edge === undefined ? outsideTy : fittedTy
  return { tx, ty, anchor, baseline: negative ? 'hanging' : 'auto', isInside }
}

function renderValueLabels(
  parent: d3.Selection<SVGGElement, unknown, null, undefined>,
  barData: BarDatum[],
  x: d3.ScaleBand<string>,
  y: d3.ScaleLinear<number, number> | d3.ScaleSymLog<number, number>,
  opts: {
    position?: ValueLabelPosition
    barColor: (label: string, value: number) => string
    orch: SceneTransition
    isFaded: (d: BarDatum) => boolean
    transition: boolean
    swapLabelValue?: boolean
    percent?: boolean
    total?: number
    formatValue: (value: number) => string
    bounds: LabelBounds
    edge: (d: BarDatum) => number | undefined
  },
): void {
  const pos = opts.position ?? ValueLabelPosition.Auto
  const labelText = (d: BarDatum) =>
    opts.swapLabelValue
      ? d.label
      : opts.percent && opts.total !== undefined
        ? percentValueLabel(d.value, opts.total)
        : opts.formatValue(d.value)

  let labelGroup = parent.select<SVGGElement>('.bc-value-label-group')
  if (labelGroup.empty()) {
    labelGroup = parent.append('g').attr('class', 'bc-value-label-group')
  }

  const visibleData = barData.filter(d =>
    shouldRenderValueLabel({
      text: labelText(d),
      placement: pos === ValueLabelPosition.Inside ? 'inside' : 'outside',
      orientation: 'vertical',
      barWidth: x.bandwidth(),
      barHeight: Math.abs(y(d.value) - y(0)),
    }),
  )

  featureJoin<BarDatum>(opts.orch, {
    role: 'value-label',
    parent: labelGroup.node()!,
    selector: '.bc-value-label',
    data: visibleData,
    key: d => d.label,
    insert: sel => sel.append('text')
      .attr('class', 'bc-value-label')
      .attr('font-size', '11px')
      .text(labelText),
    attrs: (d) => {
      const a = valueLabelAttrs(d, x, y, pos, opts.bounds, opts.edge(d))
      return {
        'x': a.tx,
        'y': a.ty,
        'text-anchor': a.anchor,
        'dominant-baseline': a.baseline,
        'fill': a.isInside && !opts.isFaded(d)
          ? contrastTextColor(opts.barColor(d.label, d.value))
          : 'currentColor',
      }
    },
  })

  // featureJoin only manages attributes, not text content. The labels already
  // on screen get their new text in a second pass keyed by the same label.
  labelGroup.selectAll<SVGTextElement, BarDatum>('.bc-value-label')
    .data(visibleData, (d: BarDatum) => d.label)
    .text(labelText)
}
