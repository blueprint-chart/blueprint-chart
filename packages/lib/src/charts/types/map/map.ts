import * as d3 from 'd3'
import type { ChartData, ChartOptions, Margin } from '../../types'
import { needAsset, settleAssets } from '../../../render/assets'
import { createCanvas } from '../../canvas/canvas'
import { ensureClipPath } from '../../clip-path-helper'
import { createFrame } from '../../frame/frame'
import { setRenderTransition } from '../../motion'
import { setCachedChart } from '../../transition-cache'
import { creditFrame } from './attribution'
import { loadBasemap, peekMapBasemap, type Basemap, type RegionFeature } from './basemaps'
import { layersOf, readMapConfig, type MapConfig } from './config'
import { orderedMapLayers, type MapContext } from './context'
import { resolveLegendPosition } from './legend'
import { toPlanarConfig } from './planar'
import { applyView, createProjection } from './projection'
import { REGION_SELECTOR, regionsLegendInset } from './regions'

const NO_MARGIN: Margin = { top: 0, right: 0, bottom: 0, left: 0 }
const NOTICE_FONT_PX = 11
const NOTICE_LINE_PX = 15
const NOTICE_INSET = 6

/** What it takes to draw the plot again in place once an asset has arrived. */
interface MapStage {
  container: HTMLElement
  svg: SVGSVGElement
  chartArea: SVGGElement
  width: number
  height: number
  /** What the frame already takes around the plot. */
  margin: Margin
  data: ChartData
  config: MapConfig
  options: ChartOptions
}

type MapPlot = Pick<MapContext, 'plane' | 'overlay' | 'legend' | 'notice'>

function appendGroup(stage: MapStage, name: string): SVGGElement {
  const group = d3.select(stage.chartArea).append('g')
  return group.attr('class', `bc-map__${name}`).node()!
}

function appendNotice(stage: MapStage): MapContext['notice'] {
  const text = d3.select(stage.chartArea)
    .append('text')
    .attr('class', 'bc-map__notice')
    .attr('font-size', `${NOTICE_FONT_PX}px`)
    .attr('fill', 'var(--bc-text-color, #555)')
  const bottom = stage.height - NOTICE_INSET
  let lineCount = 0
  return (message) => {
    text.append('tspan')
      .attr('x', NOTICE_INSET)
      .attr('dy', lineCount === 0 ? 0 : NOTICE_LINE_PX)
      .text(message)
    text.attr('y', bottom - lineCount * NOTICE_LINE_PX)
    lineCount += 1
  }
}

function resetPlot(stage: MapStage): MapPlot {
  const { chartArea, margin } = stage
  chartArea.replaceChildren()
  chartArea.setAttribute('transform', `translate(${margin.left},${margin.top})`)
  return {
    plane: appendGroup(stage, 'plane'),
    overlay: appendGroup(stage, 'overlay'),
    legend: appendGroup(stage, 'legend'),
    notice: appendNotice(stage),
  }
}

function createProject(path: d3.GeoPath): MapContext['project'] {
  return (lonLat) => {
    // Unlike the projection itself, a path honours the clipping of the far side of the globe.
    const point = path.centroid({ type: 'Point', coordinates: lonLat })
    return point.every(Number.isFinite) ? point : null
  }
}

function createContext(stage: MapStage, plot: MapPlot, basemap: Basemap, transition: boolean): MapContext {
  const { container, svg, width, height, data, config, options } = stage
  const collection: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: basemap.features }
  const projection = createProjection(config.projection, basemap.entry.planar)
  applyView(projection, config.view, [width, height], collection)
  const path = d3.geoPath(projection)
  const project = createProject(path)
  return { container, svg, ...plot, width, height, projection, path, project, basemap, data, config, options, transition }
}

/** Shrinks the plot out of the way of the legend, which sits in the room left around it. */
function makeRoomForLegend(stage: MapStage, basemap: Basemap): MapStage {
  const inset = regionsLegendInset({ ...stage, basemap }, [stage.width, stage.height])
  const width = stage.width - inset.left - inset.right
  const height = stage.height - inset.top - inset.bottom
  const left = stage.margin.left + inset.left
  const top = stage.margin.top + inset.top
  return { ...stage, width, height, margin: { ...stage.margin, left, top } }
}

/** A zoomed map overflows its plot, which would run under the legend. */
function clipToPlot({ svg, container, plane, overlay, width, height }: MapContext): void {
  const id = ensureClipPath(svg, container, 'map-plot', { x: 0, y: 0, width, height })
  const plotClip = `url(#${id})`
  overlay.setAttribute('clip-path', plotClip)
  // A plane already clipped to a region needs both: the plot clips its clip path.
  const regionClip = plane.getAttribute('clip-path')?.slice('url('.length, -1)
  const target = regionClip ? svg.querySelector(regionClip) : plane
  target?.setAttribute('clip-path', plotClip)
}

function clipPlane(ctx: MapContext, features: RegionFeature[]): void {
  const { clip } = ctx.config.view
  if (!clip) {
    return
  }
  const region = features.find(({ properties }) => properties.id === clip || properties.name === clip)
  if (!region) {
    ctx.notice(`Region "${clip}" not found`)
    return
  }
  const outline = ctx.path(region)
  if (!outline) {
    ctx.notice(`Region "${clip}" is outside this view`)
    return
  }
  const id = ensureClipPath(ctx.svg, ctx.container, 'map-region', { d: outline })
  ctx.plane.setAttribute('clip-path', `url(#${id})`)
}

function drawLayers(ctx: MapContext): void {
  for (const { kind, draw, always } of orderedMapLayers()) {
    const layers = layersOf(ctx.config, kind)
    if (always || layers.length > 0) {
      draw(ctx, layers)
    }
  }
}

function leaveOutCoordinates(stage: MapStage, { notice }: MapPlot): MapStage {
  const { config, notices } = toPlanarConfig(stage.config)
  notices.forEach(notice)
  return { ...stage, config }
}

function drawPlot(stage: MapStage, transition: boolean, priorRegions: Element[]): void {
  const { basemap: basemapId } = stage.config
  const state = peekMapBasemap(stage.config)
  const plotStage = state.status === 'ready' ? makeRoomForLegend(stage, state.value) : stage
  const plot = resetPlot(plotStage)
  if (state.status === 'error') {
    plot.notice(state.error)
    return
  }
  if (state.status !== 'ready') {
    needAsset(stage.container, loadBasemap(basemapId))
    plot.notice('Loading map…')
    return
  }
  const { entry, features } = state.value
  const hasLegendRoom = plotStage.width < stage.width || plotStage.height < stage.height
  const placeableStage = entry.planar ? leaveOutCoordinates(plotStage, plot) : plotStage
  const ctx = createContext(placeableStage, plot, state.value, transition)
  ctx.plane.append(...priorRegions)
  clipPlane(ctx, features)
  if (hasLegendRoom) {
    clipToPlot(ctx)
  }
  drawLayers(ctx)
}

/**
 * False once a newer render replaced the plot. Also false in the Node backend,
 * which only exposes its document while it renders and draws again by itself.
 */
function isOnPage(svg: SVGSVGElement): boolean {
  return svg.isConnected && svg.ownerDocument === globalThis.document
}

/**
 * Redraws the plot only: the frame around it carries the theme, the accessible
 * name and the scene player, which are set after the renderer returns.
 */
async function redrawWhenSettled(stage: MapStage): Promise<void> {
  const wasPending = await settleAssets(stage.container)
  if (!wasPending || !isOnPage(stage.svg)) {
    return
  }
  try {
    drawMap(stage)
  }
  catch (error) {
    console.warn('[blueprint-chart] Could not draw the map.', error)
    const { notice } = resetPlot(stage)
    notice('Could not draw the map')
  }
}

function drawMap(stage: MapStage, transition = false, priorRegions: Element[] = []): void {
  setRenderTransition(transition)
  drawPlot(stage, transition, priorRegions)
  void redrawWhenSettled(stage)
}

export function render(
  container: HTMLElement,
  data: ChartData,
  options: ChartOptions = {},
  transition = false,
): void {
  const priorRegions = transition ? [...container.querySelectorAll(REGION_SELECTOR)] : []
  container.replaceChildren()
  const config = readMapConfig(options)
  const frame = creditFrame(options.frame, config)
  const { body } = createFrame(container, frame)
  const canvas = createCanvas(body, NO_MARGIN)
  canvas.svg.classList.add('bc-map')
  const legendPosition = resolveLegendPosition(options.legendPosition, canvas.width)
  const plotOptions = { ...options, legendPosition }
  drawMap({ container, ...canvas, data, config, options: plotOptions }, transition, priorRegions)
  setCachedChart(container, { chartType: 'map' })
}
