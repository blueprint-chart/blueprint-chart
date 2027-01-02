import type { ChartOptions } from '../../types'
import { contentSize, DEFAULT_HEIGHT, MIN_PLOT_SHARE } from '../../canvas/canvas'
import { fitAnnotationList, fullListHeight, limitAnnotationList } from './annotations'
import type { Basemap } from './basemaps'
import type { MapConfig } from './config'
import type { MapContext } from './context'
import { chooseProjection, frameMap } from './framing'
import { CONTROLS_ROW_HEIGHT, getReaderView, isNarrow, needsControlsRow } from './interaction'
import { minLegendHeight } from './legend'
import { layOutPlot } from './legend-room'
import { noticeRoom } from './notices'
import { createContext } from './plot-context'
import { framedHeight } from './projection'
import { appendGroup, canReaderMove, type MapStage } from './stage'

/** Leaves no room above and below a map wider than its frame. Measured in the tallest frame, or each draw would shorten the last one. */
export function fitHeight(stage: MapStage, basemap: Basemap): void {
  if (!stage.hasFreeHeight) {
    return
  }
  const tallestStage = makeRoomForControls({ ...stage, height: DEFAULT_HEIGHT })
  const controlsHeight = DEFAULT_HEIGHT - tallestStage.height
  const { stage: plotStage, legendContext, inset } = layOutPlot(tallestStage, basemap)
  legendContext.legend.remove()
  const ignore = () => {}
  const projection = chooseProjection(plotStage.config, basemap, ignore)
  const { view, target } = frameMap(projection, plotStage, basemap, ignore)
  const messagesHeight = basemap.entry.planar ? noticeRoom(stage) : 0
  const mapHeight = framedHeight(projection, view, target) + messagesHeight
  const plotHeight = Math.min(mapHeight, plotStage.height)
  const minHeight = Math.max(minLegendHeight(legendContext), DEFAULT_HEIGHT * MIN_PLOT_SHARE)
  const height = Math.max(inset.top + plotHeight + inset.bottom, minHeight)
  stage.height = Math.ceil(height) + controlsHeight
  stage.svg.setAttribute('height', String(stage.height))
}

/** The map as it would be framed, without drawing it. */
function frameOnly(stage: MapStage, basemap: Basemap): MapContext {
  const { stage: plotStage, legendContext } = layOutPlot(stage, basemap)
  const { legend } = legendContext
  const plane = appendGroup(stage, 'plane')
  const overlay = appendGroup(stage, 'overlay')
  // The browser only measures texts that are in the page.
  const ctx = createContext(plotStage, { plane, overlay, legend, notice: () => {} }, basemap, false)
  legend.remove()
  plane.remove()
  overlay.remove()
  return ctx
}

function shortenStage(stage: MapStage, listHeight: number): MapStage {
  const { height, margin } = stage
  const totalHeight = margin.top + height + margin.bottom
  const minHeight = Math.min(height, totalHeight * MIN_PLOT_SHARE)
  return { ...stage, height: Math.max(height - listHeight, minHeight) }
}

/** The author may be the only one with buttons, whose map keeps the room it will be published with. */
export function makeRoomForControls(stage: MapStage): MapStage {
  // A height that follows the map grows by the row, which then takes nothing from the map.
  const needsRow = stage.hasFreeHeight ? isNarrow(stage) : needsControlsRow(stage)
  if (!canReaderMove(stage) || !needsRow) {
    return stage
  }
  const height = stage.height - CONTROLS_ROW_HEIGHT
  const bottom = stage.margin.bottom + CONTROLS_ROW_HEIGHT
  return { ...stage, height, margin: { ...stage.margin, bottom } }
}

/** The room stays the same while the reader moves the map, whatever annotations come into view. */
export function makeRoomForList(stage: MapStage, basemap: Basemap): MapStage {
  if (!stage.hasListInside) {
    return stage
  }
  const { container, options } = stage
  limitAnnotationList(container)
  const shortestStage = shortenStage(stage, Infinity)
  const maxListHeight = stage.height - shortestStage.height
  if (canReaderMove(stage)) {
    const listHeight = fullListHeight({ ...stage, basemap })
    if (listHeight > maxListHeight) {
      limitAnnotationList(container, maxListHeight)
    }
    return shortenStage(stage, listHeight)
  }
  const { annotations, listHeight } = fitAnnotationList(container, options.annotations ?? [], maxListHeight, (room) => {
    const candidate = { ...stage, options: { ...options, annotations: room.annotations } }
    const shortened = shortenStage(candidate, room.listHeight)
    return frameOnly(shortened, basemap)
  })
  const fittedStage = { ...stage, options: { ...options, annotations } }
  const roomyStage = shortenStage(fittedStage, listHeight)
  // The author may bring more texts into view than the published map has room for.
  if (getReaderView(container)) {
    limitAnnotationList(container, stage.height - roomyStage.height)
  }
  return roomyStage
}

/**
 * Not when the page or the author sets a height, nor when the map fills its frame
 * whatever its shape. Scenes share one height, or the page would jump between them.
 */
export function canFollowShape(body: HTMLElement, { frame }: ChartOptions, { view, tiles }: MapConfig): boolean {
  const isConstrained = body.closest('.bc-frame--constrained') !== null
  const hasPageHeight = isConstrained || contentSize(body).height > 0
  const fillsFrame = view.center !== undefined || view.zoom !== undefined || view.tilt > 0 || tiles !== 'none'
  return frame !== null && !frame?.hasScenes && !hasPageHeight && !fillsFrame
}
