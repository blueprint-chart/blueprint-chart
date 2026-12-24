import * as d3 from 'd3'
import type { ChartData, ChartOptions, Margin } from '../../types'
import { needAsset, settleAssets } from '../../../render/assets'
import { featureJoin, getSceneTransition } from '../../../transitions'
import { createCanvas } from '../../canvas/canvas'
import { ensureClipPath } from '../../clip-path-helper'
import { createFrame } from '../../frame/frame'
import { setRenderTransition } from '../../motion'
import { setCachedChart } from '../../transition-cache'
import { loadBasemap, peekBasemap, type Basemap, type RegionFeature } from './basemaps'
import { layersOf, readMapConfig, type MapConfig } from './config'
import { orderedMapLayers, type MapContext } from './context'
import { applyView, createProjection } from './projection'

const NO_MARGIN: Margin = { top: 0, right: 0, bottom: 0, left: 0 }
const REGION_SELECTOR = 'path.bc-map__region'
const LAND_FILL = 'var(--bc-map-land, #e9e9e6)'
const BORDER_STROKE = 'var(--bc-map-border, #fff)'
const BORDER_WIDTH = 0.5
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
  data: ChartData
  config: MapConfig
  options: ChartOptions
}

type MapPlot = Pick<MapContext, 'plane' | 'overlay' | 'legend' | 'notice'>

interface RegionPath {
  id: string
  d: string
}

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
  stage.chartArea.replaceChildren()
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

function drawRegions(ctx: MapContext, features: RegionFeature[]): void {
  const regions = features.map((feature): RegionPath => {
    const outline = ctx.path(feature)
    return { id: feature.properties.id, d: outline ?? '' }
  })
  featureJoin<RegionPath>(getSceneTransition(ctx.container), {
    role: 'mark-per-category',
    parent: ctx.plane,
    selector: REGION_SELECTOR,
    data: regions,
    key: region => region.id,
    insert: enter => enter.append('path').attr('class', 'bc-map__region'),
    attrs: region => ({
      'data-region-id': region.id,
      'd': region.d,
      'fill': LAND_FILL,
      'stroke': BORDER_STROKE,
      'stroke-width': BORDER_WIDTH,
    }),
  })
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

function drawPlot(stage: MapStage, transition: boolean, priorRegions: Element[]): void {
  const plot = resetPlot(stage)
  const { basemap: basemapId } = stage.config
  const state = peekBasemap(basemapId)
  if (state.status === 'error') {
    plot.notice(state.error)
    return
  }
  if (state.status !== 'ready') {
    needAsset(stage.container, loadBasemap(basemapId))
    plot.notice('Loading map…')
    return
  }
  const { features } = state.value
  const ctx = createContext(stage, plot, state.value, transition)
  ctx.plane.append(...priorRegions)
  drawRegions(ctx, features)
  clipPlane(ctx, features)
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
  const { body } = createFrame(container, options.frame)
  const { svg, chartArea, width, height } = createCanvas(body, NO_MARGIN)
  svg.classList.add('bc-map')
  const config = readMapConfig(options)
  drawMap({ container, svg, chartArea, width, height, data, config, options }, transition, priorRegions)
  setCachedChart(container, { chartType: 'map' })
}
