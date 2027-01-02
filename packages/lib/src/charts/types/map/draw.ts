import * as d3 from 'd3'
import { needAsset, settleAssets } from '../../../render/assets'
import { applyChartAccessibility, buildChartAccessibility } from '../../../render/chart-a11y'
import { getSceneTransition } from '../../../transitions'
import { keepFooterRoom, keepSourceRoom, updateSourceLine } from '../../frame/frame'
import { setRenderTransition } from '../../motion'
import { enableKeyboardNavigation, keepMapFocus, mapParts } from './a11y'
import { clearAnnotationList } from './annotations'
import { mapCreditOf } from './attribution'
import { findBasemapEntry, forgetFailedBasemap, isNamePending, isUnlisted, loadBasemap, peekMapBasemap } from './basemaps'
import { loadCatalog } from './catalog'
import { layersOf } from './config'
import { isExplorable, orderedMapLayers, type MapContext } from './context'
import { emphasizeHighlights } from './emphasis'
import { centerFailure, MAP_RETRY_EVENT } from './failure'
import { findMarks, fly, NO_PRIOR_MARKS, takeOffShot, type PriorMarks } from './flight'
import { shownBasemap } from './framing'
import { isInsetShown } from './inset'
import { controlsRowBelow, isNarrow } from './interaction'
import { raiseLegends } from './legend'
import { hasClusters, layOutPlot, redrawLegends, reserveLegend } from './legend-room'
import { createNotice, inkNotice, maxNoticeLines, noticeColors, readNotice, reserveNotice } from './notices'
import { clipOverlayToPlot, clipPlane, clipPlaneToPlot, isPartOfMap } from './plot-clip'
import { createContext, moveToReader } from './plot-context'
import { fitHeight, makeRoomForControls, makeRoomForList } from './plot-room'
import { isMovable } from './projection'
import { afterJoin } from './regions'
import { appendGroup, canReaderMove, drawnPlots, lastStages, type MapPlot, type MapStage } from './stage'
import { hasTileGround, TILES_SELECTOR } from './tiles/tile-layer'
import { isLinked, rememberShot, viewOf, type Shot } from './view-tween'

function resetPlot(stage: MapStage, drawnLegend?: SVGGElement): MapPlot {
  const { chartArea, margin } = stage
  chartArea.replaceChildren()
  clearAnnotationList(stage.container)
  chartArea.setAttribute('transform', `translate(${margin.left},${margin.top})`)
  const plane = appendGroup(stage, 'plane')
  const overlay = appendGroup(stage, 'overlay')
  const legend = drawnLegend ?? appendGroup(stage, 'legend')
  chartArea.append(legend)
  const maxLines = maxNoticeLines(stage, drawnLegend !== undefined)
  return { plane, overlay, legend, notice: createNotice(stage, legend, maxLines) }
}

/** Whether the colors of the map must suit something dark: its tiles, or the page where none are drawn. */
function isGroundDark(ctx: MapContext): boolean {
  const { tiles, isPageDark = false } = ctx.config
  return hasTileGround(ctx) ? tiles === 'dark' : isPageDark
}

function drawLayers(ctx: MapContext): void {
  for (const { kind, draw, always } of orderedMapLayers()) {
    const layers = layersOf(ctx.config, kind)
    if (always || layers.length > 0) {
      draw(ctx, layers)
    }
  }
}

/** The frame is drawn before anyone knows what the map can show. */
function creditDrawn(stage: MapStage, ctx: MapContext): void {
  const { container, options } = stage
  const { config, basemap, plane, projection, hasRelief: relief = false } = ctx
  // Those of the previous scene stay while the camera moves.
  const hasTiles = ctx.hasTiles || plane.querySelector(TILES_SELECTOR) !== null
  const tiles = hasTiles ? config.tiles : 'none'
  const layers = isInsetShown(ctx) ? config.layers : config.layers.filter(({ kind }) => kind !== 'inset')
  const mapCredit = mapCreditOf({ ...config, tiles, relief, layers }, basemap)
  if (mapCredit === container.bcMapCredit) {
    return
  }
  container.bcMapCredit = mapCredit
  if (options.frame !== null) {
    if (options.frame?.hasScenes) {
      keepSourceRoom(container)
    }
    else if (canReaderMove(stage) && isMovable(projection)) {
      keepFooterRoom(container)
    }
    updateSourceLine(container, { ...options.frame, mapCredit })
  }
}

/** Marks keep their element, so that the scene change goes unnoticed by what holds them. */
function land(stage: MapStage): void {
  const marks = findMarks(stage.container)
  redraw(stage, marks)
}

function drawFailure(stage: MapStage, message: string): void {
  const { container, chartArea, width, height, config } = stage
  const { notice } = resetPlot(stage)
  notice(message)
  const entry = findBasemapEntry(config.basemap)
  if (!entry || isUnlisted(entry)) {
    return
  }
  if (isNamePending(entry)) {
    needAsset(container, loadCatalog())
  }
  const retry = isExplorable(stage) ? () => retryMap(container) : undefined
  centerFailure(chartArea, [width, height], retry)
}

function drawPlot(stage: MapStage, transition: boolean, prior: PriorMarks): void {
  drawnPlots.delete(stage.container)
  const { basemap: basemapId } = stage.config
  const state = peekMapBasemap(stage.config)
  if (state.status === 'error') {
    drawFailure(stage, state.error)
    return
  }
  if (state.status !== 'ready') {
    const { notice } = resetPlot(stage)
    needAsset(stage.container, loadBasemap(basemapId))
    notice('Loading map…')
    return
  }
  const basemap = shownBasemap(stage, state.value)
  fitHeight(stage, basemap)
  const mapStage = makeRoomForControls(stage)
  const roomyStage = makeRoomForList(mapStage, basemap)
  const { stage: plotStage, legendContext, inset, hasLegendRoom, notices } = layOutPlot(roomyStage, basemap)
  const plot = resetPlot(plotStage, legendContext.legend)
  notices.forEach(plot.notice)
  const ctx = createContext(plotStage, plot, basemap, transition)
  ctx.isNarrow = isNarrow(stage)
  if (mapStage !== stage) {
    const { left, top } = stage.margin
    ctx.controlsRow = controlsRowBelow([left + stage.width, top + roomyStage.height])
  }
  moveToReader(ctx, plotStage, basemap)
  const planeTransform = ctx.plane.getAttribute('transform')!
  drawnPlots.set(stage.container, { ctx, margin: plotStage.margin, stage, planeTransform })
  const roomBelow = stage.height - roomyStage.height
  const shot: Shot = { view: viewOf(ctx), inset: { ...inset, bottom: inset.bottom + roomBelow } }
  const start = takeOffShot(ctx, shot, prior)
  const isFlight = isLinked(start?.view, shot.view)
  const ground = isFlight ? prior.ground : []
  if (isFlight) {
    ctx.flight = []
    ctx.plane.append(...ground)
  }
  const { config } = ctx
  const isDark = isGroundDark(ctx)
  const hasNewGround = isDark !== config.isDark
  config.isDark = isDark
  if (hasNewGround || hasClusters(config)) {
    redrawLegends({ ...legendContext, config, project: ctx.project }, inset)
  }
  ctx.isTurning = start !== undefined && !isFlight
  stage.isFlying = start !== undefined
  rememberShot(ctx, start ?? shot)
  ctx.plane.append(...prior.plane)
  ctx.overlay.append(...prior.overlay)
  clipPlane(ctx, basemap)
  clipPlaneToPlot(ctx)
  if (hasLegendRoom || isPartOfMap(ctx)) {
    clipOverlayToPlot(ctx)
  }
  reserveNotice(ctx, stage.noticeLines)
  reserveLegend(ctx)
  drawLayers(ctx)
  noticeColors(ctx)
  inkNotice(ctx)
  raiseLegends(ctx, ctx.noticeHeight)
  stage.container.bcMapParts = mapParts(ctx)
  creditDrawn(stage, ctx)
  afterJoin(ctx, () => {
    emphasizeHighlights(ctx)
    if (isExplorable(ctx)) {
      enableKeyboardNavigation(ctx)
    }
  })
  if (start) {
    // Last, once every mark has entered and started its own tween.
    afterJoin(ctx, () => fly({ from: start, to: shot, stage, ctx, basemap, ground, land }))
  }
}

/** Draws the map again without moving its marks, once the scene change is over. */
function landWithScene(stage: MapStage): void {
  const { activeTransition } = getSceneTransition(stage.container)
  if (!activeTransition) {
    land(stage)
    return
  }
  d3.select(stage.svg)
    .transition(activeTransition)
    .on('end', () => land(stage))
}

/** Which messages there are is only known once every layer is drawn: new ones take a second draw to make room for. */
function drawAroundNotice(stage: MapStage, transition: boolean, prior: PriorMarks): void {
  const { container, noticeLines } = stage
  drawPlot(stage, transition, prior)
  const lines = readNotice(container)
  const hasRoom = String(lines) === String(noticeLines)
  if (hasRoom || !drawnPlots.has(container)) {
    return
  }
  stage.noticeLines = lines
  if (stage.isFlying) {
    return
  }
  if (getSceneTransition(container).state === 'committing') {
    afterJoin(stage, () => landWithScene(stage))
    return
  }
  drawPlot(stage, false, prior)
}

/**
 * False once a newer render replaced the plot. Also false in the Node backend,
 * which only exposes its document while it renders and draws again by itself.
 */
function isOnPage(svg: SVGSVGElement): boolean {
  return svg.isConnected && svg.ownerDocument === globalThis.document
}

/** What the map shows may depend on assets that arrive after the render. */
function describeStage({ container, svg, data, options }: MapStage): void {
  const accessibility = buildChartAccessibility('map', options.frame, data, undefined, undefined, container.bcMapParts)
  applyChartAccessibility(svg, accessibility)
}

/**
 * Redraws the plot only: the frame around it carries the theme and the scene
 * player, which are set after the renderer returns.
 */
function redraw(stage: MapStage, prior = NO_PRIOR_MARKS): void {
  if (!isOnPage(stage.svg)) {
    return
  }
  try {
    keepMapFocus(stage.container, () => drawMap(stage, false, prior))
    describeStage(stage)
  }
  catch (error) {
    console.warn('[blueprint-chart] Could not draw the map.', error)
    const { notice } = resetPlot(stage)
    notice('Could not draw the map')
  }
}

/** Of the draws waiting for the same assets, only the latest needs another one. */
async function redrawWhenSettled(stage: MapStage): Promise<void> {
  const { drawCount } = stage
  const wasPending = await settleAssets(stage.container)
  if (wasPending && stage.drawCount === drawCount && !stage.isFlying) {
    redraw(stage)
  }
}

export function redrawForReader(stage: MapStage): void {
  if (!isOnPage(stage.svg)) {
    return
  }
  getSceneTransition(stage.container).interrupt()
  redraw(stage)
}

/** Asks again for the files that did not load, then draws the last map of the container with them. */
export function retryMap(container: HTMLElement): void {
  const stage = lastStages.get(container)
  const basemap = stage?.config.basemap ?? ''
  forgetFailedBasemap(basemap)
  container.dispatchEvent(new CustomEvent(MAP_RETRY_EVENT, { bubbles: true }))
  if (stage) {
    redrawForReader(stage)
  }
}

export function drawMap(stage: MapStage, transition = false, prior = NO_PRIOR_MARKS): void {
  stage.drawCount += 1
  setRenderTransition(transition)
  drawAroundNotice(stage, transition, prior)
  void redrawWhenSettled(stage)
}
