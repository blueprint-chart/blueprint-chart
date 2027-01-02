import * as d3 from 'd3'
import type { ChartData, ChartOptions, Margin } from '../../types'
import { needAsset, settleAssets } from '../../../render/assets'
import { applyChartAccessibility, buildChartAccessibility } from '../../../render/chart-a11y'
import { getSceneTransition } from '../../../transitions'
import { contentSize, createCanvas, DEFAULT_HEIGHT, MIN_PLOT_SHARE } from '../../canvas/canvas'
import { ensureClipPath } from '../../clip-path-helper'
import { contrastTextColor, resolveBackgroundColor } from '../../contrast'
import { createFrame, keepFooterRoom, keepSourceRoom, updateSourceLine } from '../../frame/frame'
import { setRenderTransition } from '../../motion'
import { measureTextWidth, truncateToWidth, wrapToWidth } from '../../text-measure'
import { getCachedChart, setCachedChart } from '../../transition-cache'
import { enableKeyboardNavigation, keepMapFocus, mapParts, type MapContainer } from './a11y'
import { addAnnotationList, ANNOTATION_GROUPS_SELECTOR, annotationRoom, clearAnnotationList, fitAnnotationList, FREE_ANNOTATION_SELECTOR, fullListHeight, limitAnnotationList } from './annotations'
import { creditFrame, mapCreditOf } from './attribution'
import { findBasemapEntry, forgetFailedBasemap, isNamePending, isUnlisted, loadBasemap, peekMapBasemap, type Basemap } from './basemaps'
import { loadCatalog } from './catalog'
import { layersOf, parseLonLat, readMapConfig, type MapConfig, type MapView } from './config'
import { findMapLegend, isExplorable, orderedMapLayers, type LegendContext, type MapContext } from './context'
import { withoutDistantParts } from './distant-parts'
import { emphasizeHighlights } from './emphasis'
import { centerFailure, MAP_RETRY_EVENT, NOTICE_FONT_PX, NOTICE_LINE_PX, RELOAD_ADVICE } from './failure'
import { mapInk } from './ink'
import { labelSize, MAP_BACKGROUND, reserveBoxes } from './labels'
import { withoutLeftOff } from './left-off'
import { clearLegends, floatingLegendBox, layoutLegends, minLegendHeight, raiseLegends } from './legend'
import { mainLand, namedPlaces, withoutAntarctica, type DataExtent } from './main-land'
import { MARKER_GROUPS_SELECTOR, markerBoxes, markerReaches } from './markers'
import { findRegion } from './match'
import { toPlanarConfig } from './planar'
import { applyView, canDraw, createProjection, framedHeight, hasFixedView, isMovable, shrinkView, viewTarget, zoomOf } from './projection'
import { applyReaderView, CONTROLS_ROW_HEIGHT, controlsRowBelow, forgetReader, getReaderView, isNarrow, needsControlsRow, placeControls, readerTransform, trackReader } from './interaction'
import { afterJoin, describeRows, matchRows, REGION_SELECTOR, removeTooltips } from './regions'
import { SHAPE_GROUPS_SELECTOR } from './shapes'
import { fitMarks } from './symbol-room'
import { clusterTolerance, isPlacedByCoordinates, limitSymbolSizes, SYMBOL_GROUP_SELECTOR, symbolPoints, symbolReaches } from './symbols'
import { groundPoint, tiltMatrix, tiltPoint } from './tilt'
import { RELIEF_SELECTOR } from './tiles/relief'
import { coversMovedView, hasTileGround, TILES_SELECTOR } from './tiles/tile-layer'
import { aimProjection, holdGround, interpolateView, isLinked, isSameInset, isSameView, lastShot, rememberShot, viewOf, type Shot, type ShotView } from './view-tween'
import { isInsetShown, isOverInset, placeInset, toLonLat, type PlacedInset } from './inset'
import './patterns'
import './scale-bar'
import './tiles/buildings'

const NO_MARGIN: Margin = { top: 0, right: 0, bottom: 0, left: 0 }
const NOTICE_INSET = 6
const NOTICE_HALO_WIDTH = 3
/** Of the height of the plot. */
const MAX_NOTICE_SHARE = 0.25
const MIN_NOTICE_LINES = 1
const PLANE_MARKS_SELECTOR = `${REGION_SELECTOR}, ${SHAPE_GROUPS_SELECTOR}`
/** The relief may also be a part of the tiles, which then move it. */
const GROUND_SELECTOR = [TILES_SELECTOR, RELIEF_SELECTOR].map(name => `.bc-map__plane > ${name}`).join()
const INSET_SELECTOR = '.bc-map__inset'
/** What the overlay holds that does not move with the ground. */
const FIXED_SELECTOR = `${INSET_SELECTOR}, .bc-map__scale-bar`
const OVERLAY_MARKS_SELECTOR = `${SYMBOL_GROUP_SELECTOR}, ${MARKER_GROUPS_SELECTOR}, ${ANNOTATION_GROUPS_SELECTOR}`
/** On a very small map, cut marks are better than hardly any map. */
const MIN_MARK_FIT_RATIO = 0.5
/** Shrinking the map brings more symbols into view and merges others into larger ones, which may then need more room. */
const MAX_FIT_PASSES = 5

/** What it takes to draw the plot again in place once an asset has arrived. */
interface MapStage {
  container: MapContainer
  svg: SVGSVGElement
  chartArea: SVGGElement
  width: number
  height: number
  /** What the frame already takes around the plot. */
  margin: Margin
  data: ChartData
  config: MapConfig
  options: ChartOptions
  drawCount: number
  /** Messages of the last draw, which the next one makes room for. */
  noticeLines: string[]
  /** Whether the list of annotations takes its room from the map. */
  hasListInside: boolean
  /** Whether the height follows the shape of the map. */
  hasFreeHeight: boolean
  /** While a scene change moves the view or the plot. The map is drawn again when it lands. */
  isFlying: boolean
}

type MapPlot = Pick<MapContext, 'plane' | 'overlay' | 'legend' | 'notice'>

/** The room the map gets beside its legends. */
interface PlotLayout {
  stage: MapStage
  legendContext: LegendContext
  inset: Margin
  hasLegendRoom: boolean
  notices: string[]
}

/** Elements of the previous scene, which move to the new plot to be animated. */
interface PriorMarks {
  plane: Element[]
  overlay: Element[]
  /** Tiles and relief, only held while the view moves. */
  ground: Element[]
  shot?: Shot
}

/** What a projection was fitted to. */
interface FramedMap {
  view: MapView
  target: GeoJSON.FeatureCollection
}

/** The map last drawn in a container, with the origin of its plot in the SVG. */
interface DrawnPlot {
  ctx: MapContext
  margin: Margin
  stage: MapStage
  /** Of the plane as it was drawn. */
  planeTransform: string
}

const NO_EXTENT: DataExtent = { regionIds: [], points: [] }
const NO_PRIOR_MARKS: PriorMarks = { plane: [], overlay: [], ground: [] }

const drawnPlots = new WeakMap<HTMLElement, DrawnPlot>()
/** Of the last render of each container, drawn or not. */
const lastStages = new WeakMap<HTMLElement, MapStage>()

function appendGroup(stage: MapStage, name: string): SVGGElement {
  const group = d3.select(stage.chartArea).append('g')
  return group.attr('class', `bc-map__${name}`).node()!
}

function shortenLines(lines: string[], lineWidth: number, maxLines: number): string[] {
  if (lines.length <= maxLines) {
    return lines
  }
  const whole = lines.slice(0, maxLines - 1)
  const rest = lines.slice(maxLines - 1).join(' ')
  const cut = truncateToWidth(rest, lineWidth, NOTICE_FONT_PX)
  return [...whole, cut]
}

function countMore(hiddenCount: number): string {
  return hiddenCount === 1 ? 'and 1 more message' : `and ${hiddenCount} more messages`
}

/** On a single line. */
function fitFirstMessage([first, ...others]: string[], lineWidth: number): string {
  const more = ` ${countMore(others.length)}`
  const room = lineWidth - measureTextWidth(more, NOTICE_FONT_PX)
  const shortened = truncateToWidth(first, room, NOTICE_FONT_PX)
  return `${shortened}${more}`
}

/** Shortens a message that is too long by itself, and counts the last ones when there are too many to show. */
function fitMessages(messages: string[], lineWidth: number, maxLines: number): string[] {
  const wrap = (message: string) => wrapToWidth(message, lineWidth, NOTICE_FONT_PX)
  const wrapped = messages.map(wrap)
  const lines = wrapped.flat()
  if (lines.length <= maxLines || messages.length === 1) {
    return shortenLines(lines, lineWidth, maxLines)
  }
  if (maxLines === 1) {
    return [fitFirstMessage(messages, lineWidth)]
  }
  const lineCounts = d3.cumsum(wrapped, ({ length }) => length)
  const fittingCount = d3.bisectRight(lineCounts, maxLines - 1)
  const shownCount = Math.max(fittingCount, 1)
  const shownLines = wrapped.slice(0, shownCount).flat()
  const shortened = shortenLines(shownLines, lineWidth, maxLines - 1)
  const more = countMore(messages.length - shownCount)
  return [...shortened, ...wrap(more)]
}

/** Without a map to cover, a message takes all the lines it needs. */
function maxNoticeLines({ height }: MapStage, hasMap: boolean): number {
  if (!hasMap) {
    return Infinity
  }
  const roomyLines = Math.floor(height * MAX_NOTICE_SHARE / NOTICE_LINE_PX)
  return Math.max(roomyLines, MIN_NOTICE_LINES)
}

/** Room at the bottom of the plot, down to its edge. */
function noticeRoom({ noticeLines }: Pick<MapStage, 'noticeLines'>): number {
  return noticeLines.length > 0 ? noticeLines.length * NOTICE_LINE_PX + NOTICE_INSET : 0
}

/** Added with the first message, so that a map with nothing to report carries no empty notice. */
function createNotice(stage: MapStage, legend: SVGGElement, maxLines: number): MapContext['notice'] {
  const text = d3.create('svg:text')
    .attr('class', 'bc-map__notice')
    .attr('font-size', `${NOTICE_FONT_PX}px`)
    .attr('fill', 'var(--bc-text-color, #555)')
    .attr('stroke', MAP_BACKGROUND)
    .attr('stroke-width', NOTICE_HALO_WIDTH)
    .attr('stroke-linejoin', 'round')
    .attr('paint-order', 'stroke')
  const bottom = stage.height - NOTICE_INSET
  const lineWidth = stage.width - 2 * NOTICE_INSET
  const messages = new Set<string>()
  return (message) => {
    messages.add(message)
    const lines = fitMessages([...messages], lineWidth, maxLines)
    legend.after(text.node()!)
    text.selectAll('tspan')
      .data(lines)
      .join('tspan')
      .classed('bc-map__notice__advice', line => line === RELOAD_ADVICE)
      .attr('x', NOTICE_INSET)
      .attr('dy', (_, index) => index === 0 ? 0 : NOTICE_LINE_PX)
      .text(line => line)
    text.attr('y', bottom - (lines.length - 1) * NOTICE_LINE_PX)
  }
}

/** A `highlight` with a color is a colorize, which maps do not draw. */
function noticeColors(ctx: MapContext): void {
  const colorizes = ctx.options.colorizes ?? []
  const targets = colorizes.map(({ target }) => target)
  const messages = describeRows(targets, 'not drawn on maps', 'color')
  messages.forEach(ctx.notice)
}

/** Tiles keep their own colors whatever the theme of the page, but may turn out not to load. */
function inkNotice(ctx: MapContext): void {
  if (!ctx.plane.querySelector(TILES_SELECTOR)) {
    return
  }
  const { color, halo } = mapInk(ctx)
  d3.select(ctx.svg)
    .select('.bc-map__notice')
    .attr('fill', color)
    .attr('stroke', halo)
}

function readNotice(container: HTMLElement): string[] {
  const lines = [...container.querySelectorAll('.bc-map__notice tspan')]
  return lines.map(line => line.textContent ?? '')
}

function notFoundMessage(region: string): string {
  return `Region "${region}" not found`
}

function outsideMessage(subject: string): string {
  return `${subject} is outside this view`
}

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

function createProject(path: d3.GeoPath, { config, width, height }: Pick<MapStage, 'config' | 'width' | 'height'>): MapContext['project'] {
  const { tilt } = config.view
  return (lonLat) => {
    // Unlike the projection itself, a path honours the clipping of the far side of the globe.
    const point = path.centroid({ type: 'Point', coordinates: lonLat })
    return point.every(Number.isFinite) ? tiltPoint(point, tilt, [width, height]) : null
  }
}

/** The view without the framing that resolves to nothing on this basemap. */
function resolveView(view: MapView, basemap: Basemap, { regionIds, points }: DataExtent, notice: MapContext['notice']): MapView {
  const hasExtent = regionIds.length > 0 || points.length > 0
  const crop = hasExtent ? view.crop : 'basemap'
  const clipRegion = view.clip && findRegion(view.clip, basemap.features)
  const clip = clipRegion ? view.clip : undefined
  if (view.fit && !findRegion(view.fit, basemap.features)) {
    notice(notFoundMessage(view.fit))
    return { ...view, crop, clip, fit: undefined }
  }
  return { ...view, crop, clip }
}

/** Nothing when the view shows the whole basemap. */
function framedName({ fit, crop, clip }: MapView): string | undefined {
  if (fit) {
    return `Region "${fit}"`
  }
  if (crop === 'data') {
    return 'The data'
  }
  return clip && `Region "${clip}"`
}

/** The markers on the distant parts of the regions, which the frame leaves out by itself. */
function distantMarkers(config: MapConfig, { features }: Basemap, regionIds: string[]): [number, number][] {
  const matched = features.filter(({ properties }) => regionIds.includes(properties.id))
  const trimmed = matched.filter(region => withoutDistantParts(region) !== region)
  const isLeftOut = (lonLat: [number, number]) => trimmed.some((region) => {
    const framed = withoutDistantParts(region)
    return d3.geoContains(region, lonLat) && !d3.geoContains(framed, lonLat)
  })
  const positions = layersOf(config, 'marker').map(({ props }) => parseLonLat(props.at))
  return positions.filter(lonLat => lonLat !== undefined).filter(isLeftOut)
}

function dataExtent(stage: MapStage, basemap: Basemap): DataExtent {
  const { config } = stage
  const source = { ...stage, basemap }
  const symbolLayers = layersOf(config, 'symbols')
  const points = symbolLayers.flatMap(layer => symbolPoints(source, layer))
  const regionLayers = [...layersOf(config, 'regions'), ...symbolLayers.filter(layer => !isPlacedByCoordinates(layer))]
  // The rows of a map with nothing but coordinates name places, not regions.
  if (points.length > 0 && regionLayers.length === 0) {
    return { regionIds: [], points }
  }
  const { rowByRegion } = matchRows(source, regionLayers[0])
  const regionIds = [...rowByRegion.keys()]
  const markers = distantMarkers(config, basemap, regionIds)
  return { regionIds, points: [...points, ...markers] }
}

/** What `crop = "data"` frames. */
function croppedExtent(stage: MapStage, basemap: Basemap): DataExtent {
  return stage.config.view.crop === 'data' ? dataExtent(stage, basemap) : NO_EXTENT
}

/** The places with something of their own, which stay on the map however far they are. */
function ownPlaces(stage: MapStage, basemap: Basemap): DataExtent {
  const data = dataExtent(stage, basemap)
  const named = namedPlaces(stage.config, stage.options, basemap)
  return { regionIds: [...data.regionIds, ...named.regionIds], points: [...data.points, ...named.points] }
}

/** Not on a globe, which shows a whole side of the world, nor around a center or a zoom, which are chosen for the whole basemap. */
function framesMainLand({ config }: MapStage, { entry }: Basemap): boolean {
  const { center, zoom } = config.view
  const isAimed = center !== undefined || zoom !== undefined
  return entry.mainBox !== undefined && config.projection !== 'orthographic' && !isAimed
}

/** An author who sets the view chooses what it shows, and so does a reader who moves the map. */
function shownBasemap(stage: MapStage, basemap: Basemap): Basemap {
  const { view } = stage.config
  const readerView = getReaderView(stage.container)
  const hasOwnView = [view.fit, view.clip, readerView].some(value => value !== undefined)
  if (hasOwnView || !framesMainLand(stage, basemap)) {
    return basemap
  }
  const places = ownPlaces(stage, basemap)
  return withoutAntarctica(basemap, places)
}

/** The same for the same places, in any order. */
function nameExtent(stage: MapStage, basemap: Basemap): string {
  const { regionIds, points } = croppedExtent(stage, basemap)
  const places = [...regionIds, ...points.map(String)]
  return JSON.stringify(places.sort())
}

function frameMap(projection: d3.GeoProjection, stage: MapStage, basemap: Basemap, notice: MapContext['notice']): FramedMap {
  const { config, width, height } = stage
  // The codes of the tiles would not read under the messages, which may be taller than a tiny plot.
  const maxRoom = basemap.entry.planar ? height / 2 : 0
  const room = Math.min(noticeRoom(stage), maxRoom)
  const size: [number, number] = [width, height - room]
  const extent = croppedExtent(stage, basemap)
  const view = resolveView(config.view, basemap, extent, notice)
  const subject = framedName(view)
  const target = subject || !framesMainLand(stage, basemap)
    ? viewTarget(basemap, view, extent.regionIds, extent.points)
    : mainLand(basemap, ownPlaces(stage, basemap))
  const isDrawn = target.features.every(feature => canDraw(projection, basemap, feature))
  if (!subject || isDrawn) {
    applyView(projection, view, size, target)
    return { view, target }
  }
  notice(outsideMessage(subject))
  const wholeView: MapView = { ...view, fit: undefined, crop: 'basemap', clip: undefined }
  const wholeBasemap = viewTarget(basemap, wholeView, [], [])
  applyView(projection, wholeView, size, wholeBasemap)
  return { view: wholeView, target: wholeBasemap }
}

/** The projection asked for, unless it cannot draw any region of the basemap. */
function chooseProjection({ projection: name }: MapConfig, basemap: Basemap, notice: MapContext['notice']): d3.GeoProjection {
  const { entry, features } = basemap
  const projection = createProjection(name, entry.planar)
  const isDrawn = features.some(feature => canDraw(projection, basemap, feature))
  if (isDrawn || features.length === 0) {
    return projection
  }
  notice(outsideMessage('The basemap'))
  return createProjection(entry.defaultProjection, entry.planar)
}

function hasClusters(config: MapConfig): boolean {
  const symbolLayers = layersOf(config, 'symbols')
  return symbolLayers.some(layer => clusterTolerance(layer) > 0)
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

/** Zoom of the framed map, had the author not set any. */
function findFitZoom(projection: d3.GeoProjection, stage: MapStage, basemap: Basemap): number {
  const { config } = stage
  if (config.view.zoom === undefined) {
    return zoomOf(projection)
  }
  const ignore = () => {}
  const view = { ...config.view, zoom: undefined }
  const fitted = chooseProjection(config, basemap, ignore)
  frameMap(fitted, { ...stage, config: { ...config, view } }, basemap, ignore)
  return zoomOf(fitted)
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
function createContext(stage: MapStage, plot: MapPlot, basemap: Basemap, transition: boolean): MapContext {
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

function moveToReader(ctx: MapContext, stage: MapStage, basemap: Basemap): void {
  const { left, top } = stage.margin
  applyReaderView(ctx, {
    origin: [left, top],
    fitZoom: () => findFitZoom(ctx.projection, stage, basemap),
    framedData: () => nameExtent(stage, basemap),
  })
  zoomPlot(ctx)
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

/** Whether the colors of the map must suit something dark: its tiles, or the page where none are drawn. */
function isGroundDark(ctx: MapContext): boolean {
  const { tiles, isPageDark = false } = ctx.config
  return hasTileGround(ctx) ? tiles === 'dark' : isPageDark
}

/** The size of the clusters and the ground of the map depend on the projection, which itself depends on the room the legends take. */
function redrawLegends(ctx: LegendContext, reserved: Margin): void {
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
function makeRoomForLegends(stage: MapStage, inset: Margin): MapStage {
  const width = stage.width - inset.left - inset.right
  const height = stage.height - inset.top - inset.bottom
  const left = stage.margin.left + inset.left
  const top = stage.margin.top + inset.top
  return { ...stage, width, height, margin: { ...stage.margin, left, top } }
}

function layOutPlot(stage: MapStage, basemap: Basemap): PlotLayout {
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

/** Leaves no room above and below a map wider than its frame. Measured in the tallest frame, or each draw would shorten the last one. */
function fitHeight(stage: MapStage, basemap: Basemap): void {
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
function makeRoomForControls(stage: MapStage): MapStage {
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
function makeRoomForList(stage: MapStage, basemap: Basemap): MapStage {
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

/** Whether the map goes on past the edges of its plot. Labels and symbols may stand on the edges of a whole one. */
function isPartOfMap({ container, projection, config }: MapContext): boolean {
  const { view } = config
  const isFramed = hasFixedView(projection, view) || framedName(view) !== undefined
  return isFramed || getReaderView(container) !== undefined
}

function plotCorners({ width, height }: MapContext): [number, number][] {
  return [[0, 0], [width, height]]
}

/** The part of a moving plot that is already in its final place, so that it never runs under a new legend. */
function movingCorners({ width, height }: MapContext, final: MapContext, [moveX, moveY]: [number, number]): [number, number][] {
  const left = Math.max(0, -moveX)
  const top = Math.max(0, -moveY)
  const right = Math.min(width, final.width - moveX)
  const bottom = Math.min(height, final.height - moveY)
  return [[left, top], [right, bottom]]
}

/** An overflowing overlay would run under the legend, or under the footer of a map of a fixed height. */
function clipOverlayToPlot(ctx: MapContext, corners = plotCorners(ctx)): void {
  const { svg, container, overlay } = ctx
  const [[left, top], [right, bottom]] = corners
  const plotId = ensureClipPath(svg, container, 'map-plot', { x: left, y: top, width: right - left, height: bottom - top })
  overlay.setAttribute('clip-path', `url(#${plotId})`)
}

/** The part of the ground that shows in the plot. */
function clipGround(ctx: MapContext, corners: [number, number][]): string {
  const { svg, container, width, height, config, readerTransform } = ctx
  // The plane transforms its clip path too.
  const [[left, top], [right, bottom]] = corners.map(corner => readerTransform.invert(corner))
  const [, groundTop] = groundPoint([left, top], config.view.tilt, [width, height])
  const [, groundBottom] = groundPoint([left, bottom], config.view.tilt, [width, height])
  return ensureClipPath(svg, container, 'map-ground', { x: left, y: groundTop, width: right - left, height: groundBottom - groundTop })
}

function clipPlaneToPlot(ctx: MapContext, corners = plotCorners(ctx)): void {
  const { svg, plane } = ctx
  const groundId = clipGround(ctx, corners)
  // A plane already clipped to a region needs both: the plot clips its clip path.
  const regionClip = plane.getAttribute('clip-path')?.slice('url('.length, -1)
  const target = regionClip ? svg.querySelector(regionClip) : plane
  target?.setAttribute('clip-path', `url(#${groundId})`)
}

function clipPlane(ctx: MapContext, basemap: Basemap): void {
  const { clip } = ctx.config.view
  if (!clip) {
    return
  }
  const region = findRegion(clip, basemap.features)
  if (!region) {
    ctx.notice(notFoundMessage(clip))
    return
  }
  const isDrawn = canDraw(ctx.projection, basemap, region)
  const outline = isDrawn && ctx.path(region)
  const hasMoved = getReaderView(ctx.container) !== undefined || ctx.flight !== undefined
  const isOutOfSight = isDrawn && hasMoved
  if (!outline && !isOutOfSight) {
    ctx.notice(outsideMessage(`Region "${clip}"`))
    return
  }
  const id = ensureClipPath(ctx.svg, ctx.container, 'map-region', { d: outline || '' })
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

function reserveNotice(ctx: MapContext, lines: string[]): void {
  if (lines.length === 0) {
    return
  }
  const { width } = labelSize(lines.join('\n'), NOTICE_FONT_PX)
  const height = noticeRoom({ noticeLines: lines })
  reserveBoxes(ctx, [{ x: NOTICE_INSET, y: ctx.height - height, width, height }])
}

function reserveLegend(ctx: MapContext): void {
  const box = floatingLegendBox(ctx, ctx.noticeHeight)
  if (box) {
    reserveBoxes(ctx, [box])
  }
}

/** Where the map takes off from. Undefined when there is no scene change, or none that changes the drawing, the view or the plot. */
function takeOffShot({ container, transition }: MapContext, target: Shot, { shot }: PriorMarks): Shot | undefined {
  const isSceneChange = transition && getSceneTransition(container).state === 'committing'
  if (!isSceneChange || !shot) {
    return undefined
  }
  const hasNewView = !isLinked(shot.view, target.view) || !isSameView(shot.view!, target.view!)
  const isMoving = hasNewView || !isSameInset(shot.inset, target.inset)
  return isMoving ? shot : undefined
}

/** The map in another view. The projection is moved, so it must not be the one of the context. */
function createFrameContext(ctx: MapContext, projection: d3.GeoProjection, view: ShotView): MapContext {
  const { width, height } = ctx
  const { tilt } = view
  aimProjection(projection, view, [width, height])
  const path = d3.geoPath(projection)
  const config = { ...ctx.config, view: { ...ctx.config.view, tilt } }
  const project = createProject(path, { config, width, height })
  return { ...ctx, projection, path, project, config, notice: () => {} }
}

/** Out of the overlay, which moves with the plot or the ground. */
function pin({ overlay }: MapContext, selector: string): void {
  const parts = overlay.querySelectorAll(selector)
  overlay.after(...parts)
}

/**
 * Moves the map to the view just drawn, and the plot into the room its legends leave,
 * on the clock of the scene change, then draws the map again.
 * Only the plot moves when the map turns into another drawing: its marks have their own tween.
 */
function flyFrom(from: Shot, to: Shot, stage: MapStage, ctx: MapContext, basemap: Basemap, ground: Element[]): void {
  const { container, svg, plane, overlay, config } = ctx
  const viewAt = interpolateView(from.view, to.view, [ctx.width, ctx.height])
  const insetAt = d3.interpolateObject(from.inset, to.inset)
  const projection = chooseProjection(config, basemap, () => {})
  const showFrame = (time: number) => {
    const view = viewAt?.(time)
    // The interpolator gives the same object each time.
    const inset = { ...insetAt(time) }
    const { width, height, margin } = makeRoomForLegends(stage, inset)
    const move: [number, number] = [inset.left - to.inset.left, inset.top - to.inset.top]
    const plot = { ...ctx, width, height }
    const frame = view ? createFrameContext(plot, projection, view) : plot
    const corners = movingCorners(frame, ctx, move)
    plane.setAttribute('transform', tiltMatrix(frame.config.view.tilt, [width, height], move))
    overlay.setAttribute('transform', `translate(${move})`)
    plane.removeAttribute('clip-path')
    clipPlane(frame, basemap)
    clipPlaneToPlot(frame, corners)
    clipOverlayToPlot(frame, corners)
    holdGround(frame, ground)
    placeControls(frame, [margin.left, margin.top])
    ctx.flight?.forEach(update => update(frame, time))
    rememberShot(ctx, { view, inset })
  }
  const { activeTransition } = getSceneTransition(container)
  if (!activeTransition) {
    land(stage)
    return
  }
  pin(ctx, INSET_SELECTOR)
  showFrame(0)
  d3.select(svg)
    .transition(activeTransition)
    .tween('camera', () => showFrame)
    .on('end', () => land(stage))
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
    afterJoin(ctx, () => flyFrom(start, shot, stage, ctx, basemap, ground))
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

function redrawForReader(stage: MapStage): void {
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

function drawMap(stage: MapStage, transition = false, prior = NO_PRIOR_MARKS): void {
  stage.drawCount += 1
  setRenderTransition(transition)
  drawAroundNotice(stage, transition, prior)
  void redrawWhenSettled(stage)
}

function findMarks(container: HTMLElement): PriorMarks {
  const plane = [...container.querySelectorAll(PLANE_MARKS_SELECTOR)]
  const overlay = [...container.querySelectorAll(OVERLAY_MARKS_SELECTOR)]
  const ground = [...container.querySelectorAll(GROUND_SELECTOR)]
  return { plane, overlay, ground, shot: lastShot(container) }
}

/** A thumbnail and an export are pictures: nobody can move them. */
function isInteractive({ container, config }: MapStage): boolean {
  const isPicture = container.dataset.bcStatic !== undefined
  return config.interactive && !isPicture
}

/** Not when only the author can, in the editor. */
function canReaderMove(stage: MapStage): boolean {
  const isAuthoring = stage.container.dataset.bcAuthoring !== undefined
  return isInteractive(stage) && !isAuthoring
}

/** Ignores the theme of a frameless map, which does not get its class: only the surface tells. */
function isPageDark(svg: SVGSVGElement, { frame, theme }: ChartOptions): boolean {
  if (frame !== null && theme === 'dark') {
    return true
  }
  const ground = resolveBackgroundColor(svg)
  return contrastTextColor(ground) === '#fff'
}

/** A transition leads to another scene, which starts from its own view. */
function prepareReader(stage: MapStage, transition: boolean): void {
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

/**
 * Not when the page or the author sets a height, nor when the map fills its frame
 * whatever its shape. Scenes share one height, or the page would jump between them.
 */
function canFollowShape(body: HTMLElement, { frame }: ChartOptions, { view, tiles }: MapConfig): boolean {
  const isConstrained = body.closest('.bc-frame--constrained') !== null
  const hasPageHeight = isConstrained || contentSize(body).height > 0
  const fillsFrame = view.center !== undefined || view.zoom !== undefined || view.tilt > 0 || tiles !== 'none'
  return frame !== null && !frame?.hasScenes && !hasPageHeight && !fillsFrame
}

export function render(
  container: MapContainer,
  data: ChartData,
  options: ChartOptions = {},
  transition = false,
): void {
  const prior = transition ? findMarks(container) : NO_PRIOR_MARKS
  const noticeLines = readNotice(container)
  container.replaceChildren()
  delete container.bcMapParts
  const config = readMapConfig(options)
  const frame = creditFrame(options.frame, config)
  const { body } = createFrame(container, frame)
  container.bcMapCredit = frame?.mapCredit
  const hasListInside = frame !== null && addAnnotationList(container, body, options.annotations)
  const hasFreeHeight = canFollowShape(body, options, config)
  const canvas = createCanvas(body, NO_MARGIN)
  canvas.svg.classList.add('bc-map')
  config.isPageDark = isPageDark(canvas.svg, options)
  config.isDark = config.isPageDark
  const mappedData = withoutLeftOff(data, options.leaveOff)
  const stage: MapStage = { container, ...canvas, data: mappedData, config, options, drawCount: 0, noticeLines, hasListInside, hasFreeHeight, isFlying: false }
  if (isExplorable(stage)) {
    canvas.svg.setAttribute('role', 'group')
  }
  lastStages.set(container, stage)
  prepareReader(stage, transition)
  drawMap(stage, transition, prior)
  setCachedChart(container, { chartType: 'map' })
}
