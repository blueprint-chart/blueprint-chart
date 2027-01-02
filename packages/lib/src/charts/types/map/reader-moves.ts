import * as d3 from 'd3'
import { getSceneTransition } from '../../../transitions'
import { getCachedChart } from '../../transition-cache'
import { FREE_ANNOTATION_SELECTOR } from './annotations'
import { redrawForReader } from './draw'
import { INSET_SELECTOR, pin } from './flight'
import { isOverInset, toLonLat } from './inset'
import { forgetReader, readerTransform, trackReader } from './interaction'
import { clipGround, clipOverlayToPlot, plotCorners } from './plot-clip'
import { removeTooltips } from './regions'
import { drawnPlots, isInteractive, type MapStage } from './stage'
import { groundPoint } from './tilt'
import { coversMovedView } from './tiles/tile-layer'

/** What the overlay holds that does not move with the ground. */
const FIXED_SELECTOR = `${INSET_SELECTOR}, .bc-map__scale-bar`

/** Moves the drawn map in its plot, much faster than a redraw with thousands of regions. Not during a scene change, which a redraw stops. */
function slideForReader(stage: MapStage, [x, y]: [number, number]): boolean {
  const { container, isFlying } = stage
  const drawn = drawnPlots.get(container)
  if (drawn?.stage !== stage || isFlying || getSceneTransition(container).state !== 'idle') {
    return false
  }
  const { ctx, planeTransform } = drawn
  if (!coversMovedView(ctx)) {
    return false
  }
  const corners = plotCorners(ctx).map(([left, top]): [number, number] => [left - x, top - y])
  // The marks move away from under the pointer without a mouseleave.
  removeTooltips(container)
  pin(ctx, FIXED_SELECTOR)
  ctx.plane.setAttribute('transform', `translate(${x},${y}) ${planeTransform}`)
  ctx.overlay.setAttribute('transform', `translate(${x},${y})`)
  ctx.overlay.querySelectorAll(FREE_ANNOTATION_SELECTOR).forEach(text => text.setAttribute('transform', `translate(${-x},${-y})`))
  clipGround(ctx, corners)
  clipOverlayToPlot(ctx, corners)
  return true
}

/** A transition leads to another scene, which starts from its own view. */
export function prepareReader(stage: MapStage, transition: boolean): void {
  const { container, svg, config, options } = stage
  const interactive = isInteractive(stage)
  const wasMap = getCachedChart(container)?.chartType === 'map'
  if (transition || !wasMap || !interactive) {
    forgetReader(container)
  }
  if (interactive) {
    const authoredKey = JSON.stringify([options.sceneIndex, config.basemap, config.projection, config.view])
    trackReader(container, svg, authoredKey, {
      redraw: () => redrawForReader(stage),
      slide: shift => slideForReader(stage, shift),
    })
  }
}

/** Lon/lat under a client pixel of a rendered map container, or undefined outside the map, over its inset and while a scene change moves the view or the plot. */
export function mapLonLatAt(container: HTMLElement, clientX: number, clientY: number): [number, number] | undefined {
  const drawn = drawnPlots.get(container)
  if (!drawn || drawn.stage.isFlying || !container.contains(drawn.ctx.svg) || drawn.ctx.basemap?.entry.planar) {
    return undefined
  }
  const { ctx, margin } = drawn
  const { svg, projection, config, width, height } = ctx
  const [svgX, svgY] = d3.pointer({ clientX, clientY }, svg)
  const x = svgX - margin.left
  const y = svgY - margin.top
  const isInPlot = x >= 0 && x <= width && y >= 0 && y <= height
  if (!isInPlot || isOverInset(ctx, [x, y])) {
    return undefined
  }
  const point = readerTransform(container).invert([x, y])
  const ground = groundPoint(point, config.view.tilt, [width, height])
  return toLonLat(projection, ground)
}
