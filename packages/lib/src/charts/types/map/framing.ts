import * as d3 from 'd3'
import type { Basemap } from './basemaps'
import { layersOf, parseLonLat, type MapConfig, type MapView } from './config'
import type { MapContext } from './context'
import { withoutDistantParts } from './distant-parts'
import { getReaderView } from './interaction'
import { mainLand, namedPlaces, withoutAntarctica, type DataExtent } from './main-land'
import { findRegion } from './match'
import { notFoundMessage, noticeRoom, outsideMessage } from './notices'
import { applyView, canDraw, createProjection, viewTarget, zoomOf } from './projection'
import { matchRows } from './regions'
import type { MapStage } from './stage'
import { isPlacedByCoordinates, symbolPoints } from './symbols'

/** What a projection was fitted to. */
interface FramedMap {
  view: MapView
  target: GeoJSON.FeatureCollection
}

const NO_EXTENT: DataExtent = { regionIds: [], points: [] }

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
export function framedName({ fit, crop, clip }: MapView): string | undefined {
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
export function shownBasemap(stage: MapStage, basemap: Basemap): Basemap {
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
export function nameExtent(stage: MapStage, basemap: Basemap): string {
  const { regionIds, points } = croppedExtent(stage, basemap)
  const places = [...regionIds, ...points.map(String)]
  return JSON.stringify(places.sort())
}

export function frameMap(projection: d3.GeoProjection, stage: MapStage, basemap: Basemap, notice: MapContext['notice']): FramedMap {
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
export function chooseProjection({ projection: name }: MapConfig, basemap: Basemap, notice: MapContext['notice']): d3.GeoProjection {
  const { entry, features } = basemap
  const projection = createProjection(name, entry.planar)
  const isDrawn = features.some(feature => canDraw(projection, basemap, feature))
  if (isDrawn || features.length === 0) {
    return projection
  }
  notice(outsideMessage('The basemap'))
  return createProjection(entry.defaultProjection, entry.planar)
}

/** Zoom of the framed map, had the author not set any. */
export function findFitZoom(projection: d3.GeoProjection, stage: MapStage, basemap: Basemap): number {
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
