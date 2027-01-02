import type { Margin } from '../../types'
import type { Basemap } from './basemaps'
import { layersOf, type MapConfig } from './config'
import { findMapLegend, orderedMapLayers, type LegendContext, type MapContext } from './context'
import { reserveBoxes } from './labels'
import { clearLegends, floatingLegendBox, layoutLegends } from './legend'
import { toPlanarConfig } from './planar'
import { appendGroup, type MapStage } from './stage'
import { clusterTolerance, limitSymbolSizes } from './symbols'

/** The room the map gets beside its legends. */
interface PlotLayout {
  stage: MapStage
  legendContext: LegendContext
  inset: Margin
  hasLegendRoom: boolean
  notices: string[]
}

function hasClusters(config: MapConfig): boolean {
  const symbolLayers = layersOf(config, 'symbols')
  return symbolLayers.some(layer => clusterTolerance(layer) > 0)
}

function drawLegends(ctx: LegendContext): void {
  if (ctx.options.legend === false) {
    return
  }
  for (const { kind } of orderedMapLayers()) {
    const layers = layersOf(ctx.config, kind)
    if (layers.length > 0) {
      findMapLegend(kind)?.(ctx, layers)
    }
  }
}

/** How large the clusters are depends on the projection, which itself depends on the room the legends take. */
export function redrawClusterLegends(ctx: LegendContext, reserved: Margin): void {
  if (!hasClusters(ctx.config)) {
    return
  }
  clearLegends(ctx)
  drawLegends(ctx)
  const needed = layoutLegends(ctx)
  const sides = ['top', 'right', 'bottom', 'left'] as const
  const isWithoutRoom = sides.some(side => needed[side] > 0 && reserved[side] === 0)
  if (isWithoutRoom) {
    clearLegends(ctx)
  }
}

/** Shrinks the plot out of the way of the legends, which sit in the room left around it. */
export function makeRoomForLegends(stage: MapStage, inset: Margin): MapStage {
  const width = stage.width - inset.left - inset.right
  const height = stage.height - inset.top - inset.bottom
  const left = stage.margin.left + inset.left
  const top = stage.margin.top + inset.top
  return { ...stage, width, height, margin: { ...stage.margin, left, top } }
}

export function layOutPlot(stage: MapStage, basemap: Basemap): PlotLayout {
  const { config, notices } = basemap.entry.planar ? toPlanarConfig(stage.config) : { config: stage.config, notices: [] }
  const drawableConfig = limitSymbolSizes(config, stage.width, stage.height)
  const placeableStage = { ...stage, config: drawableConfig }
  const legend = appendGroup(stage, 'legend')
  const legendContext: LegendContext = { ...placeableStage, legend, basemap }
  drawLegends(legendContext)
  const inset = layoutLegends(legendContext)
  const plotStage = makeRoomForLegends(placeableStage, inset)
  const hasLegendRoom = plotStage.width < stage.width || plotStage.height < stage.height
  return { stage: plotStage, legendContext, inset, hasLegendRoom, notices }
}

export function reserveLegend(ctx: MapContext): void {
  const box = floatingLegendBox(ctx, ctx.noticeHeight)
  if (box) {
    reserveBoxes(ctx, [box])
  }
}
