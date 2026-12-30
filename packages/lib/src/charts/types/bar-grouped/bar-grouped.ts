import * as d3 from 'd3'
import 'd3-transition'
import type { ChartData, ChartOptions } from '../../types'
import { createFrame } from '../../frame/frame'
import { createCanvas, contentSize, DEFAULT_WIDTH, labelPositionMargins, estimateCategoryLabelWidth, computeMarginDelta } from '../../canvas/canvas'
import { AxisService } from '../../axis/axis-service'
import { estimateLegendSize } from '../../legend/legend-size'
import { resolveBackgroundColor } from '../../contrast'
import { createAnnotationPlugin, snapshotAnnotations, type AnnotationSnapshot } from '../../plugins/annotations'
import { expandColorsToSeries, seriesOrImplicit, resolveSeriesColor, isSeriesHidden, resolveSeriesValueLabels, resolveSeriesOpacity } from '../../series-helpers'
import { sortCategories, withinGroupSlots } from '../../sort-helpers'
import { setRenderTransition, fadeIn, snapshotForFadeOut, commitFadeOut } from '../../motion'
import { setCachedChart, getCachedChart } from '../../transition-cache'
import { createTooltipPlugin } from '../../plugins/tooltip'
import { createCrosshairPlugin } from '../../plugins/crosshair'
import { highlightTargetSet, highlightOpacity, CUE_FADE_OPACITY } from '../../plugins/highlight'
import { buildColorOverrides } from '../../plugins/colorize'
import { computeLinearDomain, keepLabelsApart, resolveBarGapPadding } from '../../scale-helpers'
import { ensureClipPath } from '../../clip-path-helper'
import { featureJoin, getSceneTransition, tweenPlotFrame, type PlotRect } from '../../../transitions'
import { createPluginHost } from '../../plugins/plugin-host'
import { Orientation, ValueLabelPosition, LabelPosition, ScaleType, SortMode } from '../../../enums'
import { shouldRenderValueLabel, estimateTextInk } from '../../value-label-fit'
import { CATEGORY_LABEL_HEIGHT, categoryLabelLineHeight, categoryLabelsNeedTheirOwnLine } from '../../category-label-line'
import { DEFAULT_COLORS } from '../../palettes'
import { resolveOverlays, barCue, rowIndex, cueLabelFill, overlayDomainValues, overlayTooltipFormat, mountOverlayLayer, drawOverlayLegend, planOverlayLabels, drawOverlayDirectLabelGroup, clearingGeometry, whiskerEdge, type OverlayGeometry, type ResolvedOverlay } from '../../overlays/overlays'

const VALUE_LABEL_GAP = 4
const INSIDE_LABEL_MIN_BAR = 30
const VALUE_LABEL_OUTLINE = 3
const LABEL_COVERING_PATTERNS: ResolvedOverlay['pattern'][] = ['whisker', 'stripes']

interface GroupedBarDatum {
  label: string
  seriesName: string
  slot: string
  seriesIndex: number
  value: number
}

function lacksLabelRoom(value: number, x: (value: number) => number, plotWidth: number, rightRoom: number): boolean {
  const text = String(value)
  const barEnd = Math.min(plotWidth, x(value))
  const barWidth = barEnd - x(0)
  const fitsInside = shouldRenderValueLabel({ text, placement: 'inside', orientation: 'horizontal', barWidth, barHeight: Infinity })
  const labelEnd = barEnd + VALUE_LABEL_GAP + estimateTextInk(text)
  return !fitsInside && labelEnd > plotWidth + rightRoom
}

export function render(
  container: HTMLElement,
  rawData: ChartData,
  options: ChartOptions = {},
  transition = false,
): void {
  setRenderTransition(transition)

  let priorBars: Element[] = []
  let fadeOverlay: HTMLElement | null = null
  let priorMargin: { top: number, left: number, right: number, bottom: number } | undefined
  let priorPlotRect: PlotRect | undefined
  let priorAnnotations: Map<string, AnnotationSnapshot> | undefined
  let priorOverlays: Element[] = []
  const axes = AxisService.for(container)

  if (transition) {
    const cached = getCachedChart(container)
    priorMargin = cached?.margin
    priorPlotRect = cached?.plotRect
    axes.detach()
    if (cached?.chartType === 'bar-grouped') {
      priorBars = Array.from(container.querySelectorAll('.bc-frame .bc-bar-grouped'))
      priorOverlays = Array.from(container.querySelectorAll('.bc-frame .bc-overlay'))
    }
    else if (cached) {
      fadeOverlay = snapshotForFadeOut(container)
    }
    priorAnnotations = new Map()
    for (const el of container.querySelectorAll('.bc-frame .bc-annotations, .bc-frame .bc-annotations-range')) {
      for (const [k, v] of snapshotAnnotations(el)) {
        priorAnnotations.set(k, v)
      }
    }
    container.replaceChildren()
  }

  const { body } = createFrame(container, options.frame)

  const resolved = resolveOverlays(rawData, options.overlays, 'bar-grouped')
  const data = resolved.data
  const allSeries = seriesOrImplicit(data)
  const series = allSeries.filter(s => !isSeriesHidden(s.name, options.seriesOverrides))
  const seriesNames = series.map(s => s.name)
  const overlays = resolved.overlays.filter(overlay => seriesNames.includes(overlay.bar ?? ''))
  // The implicit single series has no name, so it gets no legend entry.
  const legendNames = seriesNames.filter(Boolean)
  const colors = expandColorsToSeries(options.colors ?? DEFAULT_COLORS, allSeries.length)
  const overrides = options.seriesOverrides

  const showLegend = options.legend !== false
  const containerWidth = contentSize(body).width
  const NARROW_THRESHOLD = 350
  const requestedLegendPos = options.legendPosition ?? 'top'
  const legendPos = (containerWidth > 0 && containerWidth < NARROW_THRESHOLD && (requestedLegendPos === 'left' || requestedLegendPos === 'right'))
    ? 'top'
    : requestedLegendPos
  const legendAnchor = options.legendAnchor ?? 'start'

  // Below a phone width the left gutter cannot hold the category labels, so
  // they move above their bars the way bar-horizontal already does.
  const autoNarrow = categoryLabelsNeedTheirOwnLine(containerWidth, options.verticalAxis?.labelPosition)
  const useCategoryLabelLine = options.categoryLabelLine === true || autoNarrow
  const vLabelW = estimateCategoryLabelWidth(data.labels)
  const effectiveVLabelPosition = useCategoryLabelLine ? LabelPosition.Off : options.verticalAxis?.labelPosition
  const lpMargins = labelPositionMargins(
    containerWidth,
    effectiveVLabelPosition,
    options.horizontalAxis?.labelPosition,
    options.verticalAxis?.direction,
    vLabelW,
    options.horizontalAxis?.showAxis,
  )

  const labelledSeries = series.filter(s => resolveSeriesValueLabels(s.name, options.valueLabels ?? true, overrides))
  const valueLabelsOutside = options.valueLabelPosition !== ValueLabelPosition.Inside
  const labelledValues = labelledSeries.flatMap(s => s.values).filter(Number.isFinite)
  const widestValueLabel = d3.max(labelledValues, v => estimateTextInk(String(v))) ?? 0
  const valueLabelRoom = valueLabelsOutside && labelledValues.length > 0 ? widestValueLabel + VALUE_LABEL_GAP : 0
  const hasCoveringOverlay = overlays.some(overlay => LABEL_COVERING_PATTERNS.includes(overlay.pattern))
  const positiveValues = labelledValues.filter(value => value >= 0)
  const labelPlan = planOverlayLabels(overlays, options.directLabelling, lpMargins, overlays, valueLabelRoom)
  const keyEntries = labelPlan.keyEntries
  const keyTitles = keyEntries.map(entry => entry.title)
  const legendTitles = [...legendNames, ...keyTitles]

  const overlayRows = data.labels.map((_, i) => i)
  const domainValues = [...series.flatMap(s => s.values), ...overlayDomainValues(overlays, overlayRows, () => 0)]
  const [domainMin, domainMax] = computeLinearDomain(domainValues, options.horizontalAxis?.range, options.horizontalAxis?.scaleType)
  const x = (options.horizontalAxis?.scaleType === ScaleType.Log ? d3.scaleSymlog() : d3.scaleLinear())
    .domain([domainMin, domainMax])
    .nice()

  const hasSideLegend = showLegend && (legendPos === 'left' || legendPos === 'right')
  const sideLegendWidth = hasSideLegend ? estimateLegendSize(legendTitles, legendPos).width + 10 : 0
  const leftRoom = (lpMargins.left ?? 50) + (legendPos === 'left' ? sideLegendWidth : 0)
  const rightRoom = (lpMargins.right ?? 20) + (legendPos === 'right' ? sideLegendWidth : 0)
  const plotWidth = (containerWidth || DEFAULT_WIDTH) - leftRoom - rightRoom
  x.range([0, plotWidth])

  const keepsLabelsOutside = options.valueLabelPosition === ValueLabelPosition.Outside
    || hasCoveringOverlay
    || positiveValues.some(value => lacksLabelRoom(value, x, plotWidth, rightRoom))
  if (valueLabelsOutside && positiveValues.length > 0 && keepsLabelsOutside) {
    // One spare pixel, so rounding never pushes the widest label past the edge.
    lpMargins.right = Math.max(lpMargins.right ?? 20, valueLabelRoom + 1)
  }
  const legendAvailableWidth = Math.max(0, containerWidth - (lpMargins.left ?? 50) - (lpMargins.right ?? 20))
  const legendSize = showLegend ? estimateLegendSize(legendTitles, legendPos, legendAvailableWidth) : { width: 0, height: 0 }
  const legendH = showLegend ? legendSize.height + 15 : 0

  const marginOverrides: Record<string, number> = { ...lpMargins }
  if (showLegend && legendPos === 'top') {
    marginOverrides.top = legendH
  }
  if (showLegend && legendPos === 'bottom') {
    marginOverrides.bottom = (marginOverrides.bottom ?? 24) + legendH
  }
  if (showLegend && legendPos === 'left') {
    marginOverrides.left = (marginOverrides.left ?? 50) + legendSize.width + 10
  }
  if (showLegend && legendPos === 'right') {
    marginOverrides.right = (marginOverrides.right ?? 20) + legendSize.width + 10
  }

  const { chartArea, width, height, margin } = createCanvas(body, marginOverrides)
  const marginDelta = computeMarginDelta(priorMargin, margin)

  const sortedLabels = sortCategories(data.labels, allSeries, options)

  const y0 = d3.scaleBand<string>()
    .domain(sortedLabels)
    .range([0, height])
    .paddingInner(resolveBarGapPadding(options.barGap))
    .paddingOuter(0.05)

  const categoryLabelOffset = useCategoryLabelLine ? categoryLabelLineHeight(y0.bandwidth()) : 0
  const barAreaHeight = Math.max(0, y0.bandwidth() - categoryLabelOffset)

  const y1 = d3.scaleBand<string>()
    .domain(seriesNames)
    .range([0, barAreaHeight])
    .padding(0.05)

  x.range([0, width])

  // Vertical (category) axis
  axes.attach(chartArea, marginDelta)
  axes.update({
    vertical: {
      scale: y0,
      height,
      options: {
        ...options.verticalAxis,
        labelPosition: useCategoryLabelLine ? LabelPosition.Off : options.verticalAxis?.labelPosition,
        topPadding: margin.top,
        // Inline labels replace the gutter, so the gutter's axis line goes too.
        ...(autoNarrow ? { showAxis: false } : {}),
      },
    },
    horizontal: { scale: x, height, options: { ...options.horizontalAxis, width } },
    order: 'horizontal-first',
  })

  // Clip group for bars — stable id per (container, key) so re-renders
  // re-use the same <clipPath> instead of accumulating new ones.
  const svg = chartArea.ownerSVGElement!
  const clipId = ensureClipPath(svg, container, 'bars', { x: 0, y: 0, width, height })
  const clippedGroup = d3.select(chartArea).append('g').attr('clip-path', `url(#${clipId})`)

  // Bar backgrounds — full-size rects behind each category group at low opacity
  if (options.barBackground) {
    const bgColor = (options.colors ?? DEFAULT_COLORS)[0]
    clippedGroup.selectAll<Element, string>('.bc-bar-bg')
      .data(sortedLabels, d => d)
      .enter()
      .append('rect')
      .attr('class', 'bc-bar-bg')
      .attr('x', 0)
      .attr('y', (d: string) => (y0(d) ?? 0) + categoryLabelOffset)
      .attr('width', width)
      .attr('height', y0.bandwidth() - categoryLabelOffset)
      .attr('fill', bgColor)
      .attr('opacity', 0.18)
  }

  // Bar separators — lines between adjacent category groups
  if (options.barSeparators && sortedLabels.length > 1) {
    const step = y0.step()
    for (let i = 1; i < sortedLabels.length; i++) {
      const yPos = (y0(sortedLabels[i - 1]) ?? 0) + y0.bandwidth() + (step - y0.bandwidth()) / 2
      clippedGroup.append('line')
        .attr('class', 'bc-bar-separator')
        .attr('x1', 0).attr('x2', width)
        .attr('y1', yPos).attr('y2', yPos)
        .attr('stroke', 'currentColor')
        .attr('opacity', 0.15)
    }
  }

  // Build flat data: one datum per (label, series) pair
  const slotOf = options.sortMode === SortMode.WithinGroups ? withinGroupSlots(data.labels, series) : null
  const flatData: GroupedBarDatum[] = []
  for (const label of sortedLabels) {
    const li = data.labels.indexOf(label)
    // A cell the parser could not read is a gap: it keeps its slot but gets no
    // mark and no label.
    const plotted = series.filter(s => Number.isFinite(s.values[li]))
    for (const s of plotted) {
      const si = allSeries.findIndex(as => as.name === s.name)
      flatData.push({
        label,
        seriesName: s.name,
        slot: slotOf ? slotOf(label, s.name) : s.name,
        seriesIndex: si,
        value: s.values[li],
      })
    }
  }

  const highlightTargets = highlightTargetSet(options.highlights, flatData.map(d => d.seriesName))
  const colorOverrides = buildColorOverrides(options.colorizes)
  const rowOf = rowIndex(data.labels)
  const cueFor = (d: { label: string, value: number, seriesName: string }) => {
    const row = rowOf.get(d.label) ?? -1
    return barCue(overlays, row, d.value, d.seriesName)
  }
  const insideLabelFill = (d: { label: string, value: number, seriesName: string }, seriesColor: string) => {
    const cue = cueFor(d)
    const colorize = colorOverrides.get(d.seriesName)
    return cueLabelFill(cue, colorize, seriesColor)
  }
  const orch = getSceneTransition(container)

  // Bars — one feature per (category, series) cell, keyed by label + seriesName.
  // Per-series color/opacity/highlight is folded into `attrs` so the orchestrator
  // tweens it on one clock. Captured prior bars are re-inserted into the layer so
  // the data-join matches them as updates and tweens x/y/width/height from the
  // prior scene's geometry.
  const barLayer = clippedGroup.append('g').node()!
  if (transition) {
    for (const el of priorBars) {
      // Clear transient styling so a highlight/opacity override that no longer
      // applies in the new scene doesn't persist on the re-used rect (the
      // featureJoin update path only sets attrs present in the new `attrs`).
      el.removeAttribute('opacity')
      el.removeAttribute('fill-opacity')
      barLayer.appendChild(el)
    }
  }
  featureJoin<GroupedBarDatum>(orch, {
    role: 'mark-per-cell',
    parent: barLayer,
    selector: '.bc-bar-grouped',
    data: flatData,
    key: d => d.label + '\0' + d.seriesName,
    insert: sel => sel.append('rect').attr('class', 'bc-bar bc-bar-grouped'),
    attrs: (d) => {
      const cue = cueFor(d)
      const seriesColor = colorOverrides.get(d.seriesName) ?? cue.color ?? resolveSeriesColor(d.seriesName, d.seriesIndex, colors, overrides)
      const seriesOpacity = resolveSeriesOpacity(d.seriesName, overrides)
      const base: Record<string, string | number> = {
        'data-series': d.seriesName,
        'x': Math.min(x(0), x(d.value)),
        'y': (y0(d.label) ?? 0) + categoryLabelOffset + (y1(d.slot) ?? 0),
        'width': Math.abs(x(d.value) - x(0)),
        'height': y1.bandwidth(),
        'fill': seriesColor,
      }
      if (seriesOpacity < 1) {
        base['fill-opacity'] = seriesOpacity
      }
      if (cue.faded) {
        base.opacity = CUE_FADE_OPACITY * highlightOpacity(highlightTargets, d.seriesName)
      }
      else if (highlightTargets.size > 0) {
        base.opacity = highlightOpacity(highlightTargets, d.seriesName)
      }
      return base
    },
  })

  // Frame-geometry tween: ease the plot origin (chart-area transform) + clip from
  // the prior scene's rect to the new one on the SAME orchestrator clock, so the
  // bars (above), axis and value labels move in lockstep. The bar rects resize via
  // their numeric x/y/width/height tweens (no `d`). Same-type only.
  const plotRect: PlotRect = { left: margin.left, top: margin.top, width, height }
  tweenPlotFrame(orch, {
    svg,
    clipId,
    group: chartArea,
    from: priorPlotRect,
    to: plotRect,
    active: transition && priorBars.length > 0,
  })

  // Plugins host — kept on the legacy D3Blueprint API. The draw is deferred into
  // the commit flush (when transitioning) so plugins bind after featureJoin has
  // created the `.bc-bar-grouped` marks, not before.
  const geometryFor = (overlay: ResolvedOverlay): OverlayGeometry | null => {
    const bar = overlay.bar ?? ''
    if (!seriesNames.includes(bar)) {
      return null
    }
    const slotStart = (label: string) => (y0(label) ?? 0) + categoryLabelOffset + (y1(bar) ?? 0)
    return { orientation: 'horizontal', slotStart, slotSize: y1.bandwidth(), value: x, base: () => 0 }
  }
  mountOverlayLayer(container, clippedGroup.node()!, priorOverlays, overlays, data.labels, overlayRows, geometryFor)
  const tooltipFormat = overlayTooltipFormat(overlays, data.labels, options.horizontalAxis?.numberFormat)
  const chart = createPluginHost(clippedGroup)
  if (options.tooltips) {
    chart.use(createTooltipPlugin({ numberFormat: options.verticalAxis?.numberFormat, format: tooltipFormat }))
  }
  if (options.crosshair) {
    chart.use(createCrosshairPlugin({
      width, height, direction: options.crosshairDirection, style: options.crosshairStyle, color: options.crosshairColor, orientation: Orientation.Horizontal,
    }))
  }

  if (options.annotations?.length) {
    // A grouped category is a set of bars, so an annotation targets the group's
    // longest one — the same anchor bar-multi uses for its columns.
    const annotationData = data.labels.map((l, i) => ({
      label: l,
      value: Math.max(0, ...series.map(s => s.values[i] ?? 0)),
    }))
    chart.use(createAnnotationPlugin(options.annotations, { scaleX: y0, scaleY: x, data: annotationData, width, height, backgroundColor: resolveBackgroundColor(container), orientation: Orientation.Horizontal, transition, priorAnnotations }))
  }

  const drawPlugins = () => chart.draw(flatData)
  if (orch.state === 'committing') {
    orch.register(drawPlugins)
  }
  else {
    drawPlugins()
  }
  setCachedChart(container, { chartType: 'bar-grouped', margin, plotRect })

  if (fadeOverlay) {
    fadeIn(clippedGroup.node()!)
    commitFadeOut(container, fadeOverlay)
  }

  // Category labels on separate line
  if (useCategoryLabelLine) {
    const labelGroup = d3.select(chartArea).append('g').attr('class', 'bc-category-labels')
    for (const label of keepLabelsApart(sortedLabels, y0)) {
      const groupTop = y0(label) ?? 0
      labelGroup.append('text')
        .attr('class', 'bc-category-label')
        .attr('x', 2)
        .attr('y', groupTop + CATEGORY_LABEL_HEIGHT / 2)
        .attr('text-anchor', 'start')
        .attr('dominant-baseline', 'central')
        .attr('font-size', '10px')
        .attr('font-weight', '600')
        .attr('fill', 'currentColor')
        .text(label)
    }
  }

  // Value labels (default true for grouped bars)
  const globalValueLabels = options.valueLabels ?? true
  const valueLabelPos = options.valueLabelPosition ?? ValueLabelPosition.Auto
  const vlGroup = d3.select(chartArea).append('g').attr('class', 'bc-value-labels')
  const valueLabelEnds = new Map<string, number>()

  flatData.forEach((datum) => {
    if (!resolveSeriesValueLabels(datum.seriesName, globalValueLabels, overrides)) {
      return
    }

    const seriesColor = resolveSeriesColor(datum.seriesName, datum.seriesIndex, colors, overrides)
    const labelText = String(datum.value)
    const labelInk = estimateTextInk(labelText)
    const isNegative = datum.value < 0
    const outward = isNegative ? -1 : 1
    const zero = x(0)
    const markEnd = x(datum.value)
    const barEnd = isNegative ? Math.max(0, markEnd) : Math.min(width, markEnd)
    const barWidth = Math.max(0, (barEnd - zero) * outward)
    const cy = (y0(datum.label) ?? 0) + categoryLabelOffset + (y1(datum.slot) ?? 0) + y1.bandwidth() / 2
    const row = rowOf.get(datum.label) ?? -1
    const overlayScale = { value: x, base: () => 0 }
    const outerEdge = whiskerEdge(overlays, row, datum.seriesName, overlayScale, barEnd, outward, LABEL_COVERING_PATTERNS)
    const innerEdge = whiskerEdge(overlays, row, datum.seriesName, overlayScale, barEnd, isNegative ? 1 : -1, LABEL_COVERING_PATTERNS)
    const hasOverlay = outerEdge !== undefined
    const overlayEnd = Math.min(width, outerEdge ?? barEnd)
    const outsideFrom = isNegative ? Math.max(0, overlayEnd) : overlayEnd
    // The category names sit left of the plot, so a negative value stays inside it.
    const fitsPast = (from: number) => isNegative
      ? from - VALUE_LABEL_GAP - labelInk >= 0
      : from + VALUE_LABEL_GAP + labelInk <= width + margin.right
    const canRender = (placement: 'inside' | 'outside') => shouldRenderValueLabel({
      text: labelText,
      placement,
      orientation: 'horizontal',
      barWidth,
      barHeight: y1.bandwidth(),
    })
    const fitsOutside = fitsPast(outsideFrom)
    const sitsOnOverlay = hasOverlay && !fitsOutside && !canRender('inside') && fitsPast(barEnd)
    const prefersInside = !hasOverlay && valueLabelPos === ValueLabelPosition.Auto && barWidth > INSIDE_LABEL_MIN_BAR && canRender('inside')
    const isForcedInside = !fitsOutside && !sitsOnOverlay
    const isInside = valueLabelPos === ValueLabelPosition.Inside || prefersInside || isForcedInside
    const clearEnd = innerEdge ?? barEnd
    const clearRoom = (clearEnd - zero) * outward
    const fitsClear = clearRoom >= labelInk + 2 * VALUE_LABEL_GAP
    const insideFrom = fitsClear ? clearEnd : barEnd
    const pastFrom = sitsOnOverlay ? barEnd : outsideFrom

    if (!canRender(isInside ? 'inside' : 'outside')) {
      return
    }

    const direction = isInside ? -outward : outward
    const labelFrom = isInside ? insideFrom : pastFrom
    const tx = labelFrom + direction * VALUE_LABEL_GAP
    const anchor = direction < 0 ? 'end' : 'start'
    const fill = isInside ? insideLabelFill(datum, seriesColor) : 'currentColor'
    if (!isInside && !isNegative) {
      valueLabelEnds.set(`${datum.label}\0${datum.seriesName}`, tx + labelInk)
    }

    const label = vlGroup.append('text')
      .attr('class', 'bc-value-label')
      .attr('data-series', datum.seriesName)
      .attr('x', tx)
      .attr('y', cy)
      .attr('text-anchor', anchor)
      .attr('dominant-baseline', 'central')
      .attr('font-size', '11px')
      .attr('fill', fill)
      .text(labelText)

    const isCovered = isInside ? hasOverlay && !fitsClear : sitsOnOverlay
    if (isCovered) {
      const cue = cueFor(datum)
      const barColor = colorOverrides.get(datum.seriesName) ?? cue.color ?? seriesColor
      const isOnBar = isInside && !cue.faded
      const outline = isOnBar ? barColor : resolveBackgroundColor(container)
      label
        .attr('stroke', outline)
        .attr('stroke-width', VALUE_LABEL_OUTLINE)
        .attr('stroke-linejoin', 'round')
        .attr('paint-order', 'stroke')
    }
  })

  const directRows = sortedLabels.map(label => data.labels.indexOf(label))
  const barValue = (overlay: ResolvedOverlay, row: number) => series.find(s => s.name === overlay.bar)?.values[row] ?? 0
  const labelEnd = (overlay: ResolvedOverlay, row: number) => valueLabelEnds.get(`${data.labels[row]}\0${overlay.bar}`)
  drawOverlayDirectLabelGroup(chartArea, labelPlan.direct, sortedLabels, directRows, clearingGeometry(geometryFor, barValue, labelEnd))

  if (showLegend && legendTitles.length > 0) {
    const legendColors = legendNames.map((name) => {
      const idx = allSeries.findIndex(s => s.name === name)
      return resolveSeriesColor(name, idx, colors, overrides)
    })

    let xPos = 0
    let yPos = 0
    if (legendPos === 'top') {
      yPos = -(legendSize.height + 10)
    }
    else if (legendPos === 'bottom') {
      yPos = height + 25
    }
    else if (legendPos === 'left') {
      xPos = -(legendSize.width + 10)
    }
    else if (legendPos === 'right') {
      xPos = width + 10
    }
    const placement = { position: legendPos, anchor: legendAnchor, width, height, x: xPos, y: yPos, inset: { left: margin.left, right: margin.right } }
    drawOverlayLegend(chartArea, keyEntries, placement, { names: legendNames, colors: legendColors })
  }
}
