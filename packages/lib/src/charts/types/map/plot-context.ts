import * as d3 from 'd3'
import { annotationRoom } from './annotations'
import type { Basemap } from './basemaps'
import { layersOf } from './config'
import type { MapContext } from './context'
import { NOTICE_LINE_PX } from './failure'
import { chooseProjection, findFitZoom, frameMap, nameExtent } from './framing'
import { placeInset, type PlacedInset } from './inset'
import { applyReaderView, readerTransform } from './interaction'
import { floatingLegendBox } from './legend'
import { markerBoxes, markerReaches } from './markers'
import { hasFixedView, shrinkView } from './projection'
import type { MapPlot, MapStage } from './stage'
import { fitMarks } from './symbol-room'
import { symbolReaches } from './symbols'
import { tiltMatrix, tiltPoint } from './tilt'

/** On a very small map, cut marks are better than hardly any map. */
const MIN_MARK_FIT_RATIO = 0.5
/** Shrinking the map brings more symbols into view and merges others into larger ones, which may then need more room. */
const MAX_FIT_PASSES = 5

export function createProject(path: d3.GeoPath, { config, width, height }: Pick<MapStage, 'config' | 'width' | 'height'>): MapContext['project'] {
  const { tilt } = config.view
  return (lonLat) => {
    // Unlike the projection itself, a path honours the clipping of the far side of the globe.
    const point = path.centroid({ type: 'Point', coordinates: lonLat })
    return point.every(Number.isFinite) ? tiltPoint(point, tilt, [width, height]) : null
  }
}

/** Shrinks a fitted map until the symbols and the markers in sight are whole. */
function makeRoomForMarks(ctx: MapContext): void {
  const { projection, config, width, height } = ctx
  if (hasFixedView(projection, config.view)) {
    return
  }
  let shrunk = 1
  for (let pass = 0; pass < MAX_FIT_PASSES; pass += 1) {
    const reaches = [...symbolReaches(ctx), ...markerReaches(ctx)]
    const fit = fitMarks(reaches, [width, height], MIN_MARK_FIT_RATIO / shrunk)
    if (!fit) {
      return
    }
    shrinkView(projection, fit, [width, height], config.view.tilt)
    shrunk *= fit.ratio
  }
}

/** Scales the ground, over its own transform, which it must not tilt. The upright marks only change place, to keep their size. */
function zoomPlot(ctx: MapContext): void {
  const { container, plane, project } = ctx
  const transform = readerTransform(container)
  if (transform === d3.zoomIdentity) {
    return
  }
  const ground = plane.getAttribute('transform')
  plane.setAttribute('transform', `${transform} ${ground}`)
  ctx.readerTransform = transform
  ctx.project = (lonLat) => {
    const point = project(lonLat)
    return point && transform.apply(point)
  }
}

function findInsetPlace(ctx: MapContext): PlacedInset | undefined {
  if (layersOf(ctx.config, 'inset').length === 0) {
    return undefined
  }
  const legend = floatingLegendBox(ctx, ctx.noticeHeight)
  const { boxes, lines } = annotationRoom(ctx)
  const marks = [...markerBoxes(ctx), ...boxes]
  return placeInset(ctx, legend, marks, lines)
}

/** The map on its authored view, wherever the reader moved it. */
export function createContext(stage: MapStage, plot: MapPlot, basemap: Basemap, transition: boolean): MapContext {
  const { container, svg, width, height, data, config, options, noticeLines } = stage
  const noticeHeight = noticeLines.length * NOTICE_LINE_PX
  const projection = chooseProjection(config, basemap, plot.notice)
  frameMap(projection, stage, basemap, plot.notice)
  const path = d3.geoPath(projection)
  const project = createProject(path, stage)
  const groundTransform = tiltMatrix(config.view.tilt, [width, height])
  plot.plane.setAttribute('transform', groundTransform)
  const ctx: MapContext = { container, svg, ...plot, noticeHeight, width, height, projection, path, project, readerTransform: d3.zoomIdentity, basemap, data, config, options, transition }
  makeRoomForMarks(ctx)
  // Before the reader moves the map, or the inset would change corner.
  ctx.inset = findInsetPlace(ctx)
  return ctx
}

export function moveToReader(ctx: MapContext, stage: MapStage, basemap: Basemap): void {
  const { left, top } = stage.margin
  applyReaderView(ctx, {
    origin: [left, top],
    fitZoom: () => findFitZoom(ctx.projection, stage, basemap),
    framedData: () => nameExtent(stage, basemap),
  })
  zoomPlot(ctx)
}
