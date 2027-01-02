import * as d3 from 'd3'
import { needAsset } from '../../../../render/assets'
import { loadBinaryAsset, mapSources, peekAsset, peekBinaryAsset } from '../asset-store'
import { MAP_TILES } from '../config'
import { isExplorable, registerMapLayer, type MapContext } from '../context'
import { RELOAD_ADVICE } from '../failure'
import { labelInk } from '../ink'
import { authoredZoom } from '../interaction'
import { drawLabels, labelSize, namedPlaces, overlaps, type LabelBox, type LabelCandidate } from '../labels'
import { markerRooms } from '../markers'
import { placeMatcher } from '../named-places'
import { isMovable, paddedGround, reachesZoom, zoomOf } from '../projection'
import { clippedRegion } from '../region-labels'
import type { SymbolExtent } from '../symbol-shapes'
import { groundRect } from '../tilt'
import { groundAnchor } from '../view-tween'
import { coveringTiles, tileZoom, type LonLatBounds, type TileId } from './tile-math'
import { decodeTile, loadTileSource, sourceMaxZoom, tileUrl, type TileFeatures } from './tile-source'
import { lineStyle, TILE_STYLES, type TileLabelStyle, type TileRule, type TileStyle } from './tile-style'

type Point = [number, number]

interface DrawnTiles {
  /** Of the tiles, which is lower than that of the map. */
  zoom: number
  tiles: TileFeatures[]
}

const TILES_CLASS = 'bc-map__tiles'
export const TILES_SELECTOR = `g.${TILES_CLASS}`
const PLACES_CLASS = 'bc-map__place'
export const BUILDINGS_CLASS = 'bc-map__buildings'
const TILES_ORDER = 0
/** After every other label, which places then make room for. */
const PLACES_ORDER = 50
/** Below, the regions of a basemap say more than the tiles. */
export const MIN_ZOOM = 3
/** The view is probed at the corners of a grid of so many cells a side. */
const PROBE_CELLS = 16
const PROBE_TOLERANCE_PX = 0.5
export const BUILDINGS_MIN_ZOOM = 14
/** The first tiles to hold buildings. */
export const BUILDINGS_TILE_ZOOM = 13
const MAX_BUILDINGS_TILES = 48
const PATH_DIGITS = 1
const HALO_WIDTH = 3
/** Wider than a space, for two names not to read as one. */
const NAME_GAP = 6
/** From a marker to the name it moves. */
const MARKER_OFFSET = 3
/** From the point of a region to its name once moved. */
const REGION_OFFSET = 14
/** Two places with the same name nearer than this are one: tiles overlap, and some cities are also regions. */
const SAME_PLACE_DISTANCE = 60
const FALLBACK_FIELD = 'name'
/** A rank never makes up for a lower priority. */
const PRIORITY_STEP = 1000

const NO_TILES: DrawnTiles = { zoom: 0, tiles: [] }

/** Keyed by the raw asset, so a cleared asset store drops the features too. Null for a tile that cannot be read. */
const decodedTiles = new WeakMap<ArrayBuffer, TileFeatures | null>()

export function tileStyle({ config }: MapContext): TileStyle | undefined {
  return config.tiles === 'none' ? undefined : TILE_STYLES[config.tiles]
}

/** Undefined off the map, such as around the globe, where some projections invert to a place shown elsewhere. */
function placeAt(projection: d3.GeoProjection, point: Point): Point | undefined {
  const lonLat = projection.invert?.(point)
  const back = lonLat?.every(Number.isFinite) && projection(lonLat)
  if (!lonLat || !back) {
    return undefined
  }
  const drift = Math.hypot(back[0] - point[0], back[1] - point[1])
  return drift < PROBE_TOLERANCE_PX ? lonLat : undefined
}

/** A grid of places in view. */
export function visiblePlaces({ projection, width, height, config }: MapContext): Point[] {
  const ground = groundRect(config.view.tilt, [width, height])
  const steps = d3.range(PROBE_CELLS + 1).map(step => step / PROBE_CELLS)
  const probes = d3.cross(steps, steps, (x, y): Point => [x * ground.width, ground.y + y * ground.height])
  const places = probes.map(probe => placeAt(projection, probe))
  return places.filter(place => place !== undefined)
}

export function visibleBounds(ctx: MapContext): LonLatBounds | undefined {
  const coordinates = visiblePlaces(ctx)
  return coordinates.length > 0 ? d3.geoBounds({ type: 'MultiPoint', coordinates }) : undefined
}

function hasTilesOf(bounds: LonLatBounds, drawn: TileId[]): boolean {
  if (drawn.length === 0) {
    return true
  }
  const needed = coveringTiles(bounds, drawn[0].z, Infinity)
  return needed.every(({ x, y }) => drawn.some(tile => tile.x === x && tile.y === y))
}

/** Whether the tiles and the relief already drawn are enough for where the projection has moved since. */
export function coversMovedView(ctx: MapContext): boolean {
  const { tileIds = [], reliefTileIds = [] } = ctx
  if (tileIds.length === 0 && reliefTileIds.length === 0) {
    return true
  }
  const bounds = visibleBounds(ctx)
  return bounds !== undefined && [tileIds, reliefTileIds].every(drawn => hasTilesOf(bounds, drawn))
}

function reportUnknownStyle({ options, notice }: MapContext): void {
  const { tiles } = options
  const isKnown = MAP_TILES.some(name => name === tiles)
  if (tiles && !isKnown) {
    notice(`Background tiles "${tiles}" not found`)
  }
}

function farMessage(ctx: MapContext): string {
  const need = `Background tiles need a zoom of ${MIN_ZOOM} or more`
  const isAutomatic = ctx.config.view.zoom === undefined
  const isTooNarrow = isAutomatic && authoredZoom(ctx) < MIN_ZOOM
  return isTooNarrow ? `${need}. Without a set zoom, it depends on the width of the map` : need
}

/** Large tilted maps fall back to tiles without buildings, unless they may ask for more of them. */
function tilesWithBuildings(bounds: LonLatBounds, zoom: number, tiles: TileId[]): TileId[] {
  const isCoarser = tiles.length > 0 && tiles[0].z < BUILDINGS_TILE_ZOOM
  if (zoom < BUILDINGS_TILE_ZOOM || !isCoarser) {
    return tiles
  }
  const detailedTiles = coveringTiles(bounds, BUILDINGS_TILE_ZOOM, MAX_BUILDINGS_TILES)
  return detailedTiles[0].z === BUILDINGS_TILE_ZOOM ? detailedTiles : tiles
}

function visibleTiles(ctx: MapContext): TileId[] {
  const { projection, config, width, height } = ctx
  // The composite US projection moves Alaska and Hawaii over what the tiles show there.
  if (!isMovable(projection)) {
    ctx.notice('Background tiles cannot be drawn with the albers-usa projection')
    return []
  }
  if (!reachesZoom(projection, [width, height], MIN_ZOOM)) {
    const message = farMessage(ctx)
    ctx.notice(message)
    return []
  }
  ctx.hasTiles = true
  const bounds = visibleBounds(ctx)
  if (!bounds) {
    return []
  }
  const zoom = tileZoom(projection.scale(), sourceMaxZoom())
  const tiles = coveringTiles(bounds, zoom)
  const hasBuildings = config.buildings && reachesZoom(projection, [width, height], BUILDINGS_MIN_ZOOM)
  return hasBuildings ? tilesWithBuildings(bounds, zoom, tiles) : tiles
}

function decodeSafely(buffer: ArrayBuffer, tile: TileId): TileFeatures | null {
  try {
    return decodeTile(buffer, tile)
  }
  catch (error) {
    console.warn('[blueprint-chart]', error)
    return null
  }
}

function decodeOnce(buffer: ArrayBuffer, tile: TileId): TileFeatures | null {
  const known = decodedTiles.get(buffer)
  if (known !== undefined) {
    return known
  }
  const features = decodeSafely(buffer, tile)
  decodedTiles.set(buffer, features)
  return features
}

/** Undefined when the tile is still loading, or could not be loaded or read. */
function readTile(ctx: MapContext, tile: TileId): TileFeatures | undefined {
  const url = tileUrl(tile)!
  const state = peekBinaryAsset(url)
  if (state.status === 'idle' || state.status === 'loading') {
    needAsset(ctx.container, loadBinaryAsset(url))
    return undefined
  }
  const features = state.status === 'ready' ? decodeOnce(state.value, tile) : null
  if (!features) {
    ctx.notice('Some map tiles could not be loaded')
    return undefined
  }
  return features
}

function reportUnavailable(ctx: MapContext): void {
  ctx.notice('Detailed basemap unavailable')
  // There is no page to reload in a picture.
  if (isExplorable(ctx)) {
    ctx.notice(RELOAD_ADVICE)
  }
}

/** The tiles in view that are ready. Asks for the others. */
export function readTiles(ctx: MapContext): DrawnTiles {
  const tileIds = visibleTiles(ctx)
  ctx.tileIds = tileIds
  const [first, ...others] = tileIds
  if (!first) {
    return NO_TILES
  }
  const { tileJsonUrl } = mapSources()
  const { status } = peekAsset(tileJsonUrl)
  if (status === 'idle' || status === 'loading') {
    needAsset(ctx.container, loadTileSource())
    return NO_TILES
  }
  if (!tileUrl(first)) {
    reportUnavailable(ctx)
    return NO_TILES
  }
  const tiles = [first, ...others].map(tile => readTile(ctx, tile))
  return { zoom: first.z, tiles: tiles.filter(tile => tile !== undefined) }
}

/** Whether there are tiles under the map: its own, or those of the previous scene, held while the camera moves. */
export function hasTileGround(ctx: MapContext): boolean {
  if (ctx.config.tiles === 'none') {
    return false
  }
  const { tiles } = readTiles(ctx)
  const holdsTiles = ctx.plane.querySelector(TILES_SELECTOR) !== null
  return tiles.length > 0 || (ctx.hasTiles === true && holdsTiles)
}

function featuresOf({ layer, filter, minzoom = 0 }: TileRule, { zoom, tiles }: DrawnTiles): GeoJSON.Feature[] {
  if (zoom < minzoom) {
    return []
  }
  const features = tiles.flatMap(tile => tile[layer] ?? [])
  return filter ? features.filter(({ properties }) => filter(properties ?? {})) : features
}

/** The held tiles may only cover a part of the map: their background goes on around them, under the regions. */
function drawBackdrop({ plane, flight }: MapContext): void {
  const background = plane.querySelector(`${TILES_SELECTOR} > rect`)
  if (!background) {
    return
  }
  const backdrop = d3.select(plane)
    .insert('rect', ':first-child')
    .attr('class', 'bc-map__backdrop')
    .attr('pointer-events', 'none')
    .attr('fill', background.getAttribute('fill'))
  flight?.push(({ config, width, height }) => {
    const ground = groundRect(config.view.tilt, [width, height])
    backdrop
      .attr('y', ground.y)
      .attr('width', ground.width)
      .attr('height', ground.height)
  })
}

function drawTiles(ctx: MapContext): void {
  reportUnknownStyle(ctx)
  const style = tileStyle(ctx)
  const drawn = style ? readTiles(ctx) : NO_TILES
  // While the camera moves, the tiles are only asked for: those of the previous scene are held until then.
  if (ctx.flight) {
    if (ctx.hasTiles) {
      drawBackdrop(ctx)
    }
    return
  }
  if (!style || drawn.tiles.length === 0) {
    return
  }
  const { plane, projection, width, height, config } = ctx
  const ground = paddedGround(config.view.tilt, [width, height])
  // The regions of the previous scene may already be there.
  const group = d3.select(plane)
    .insert('g', ':first-child')
    .datum(groundAnchor(ctx))
    .attr('class', TILES_CLASS)
    .attr('pointer-events', 'none')
  group.append('rect')
    .attr('x', ground.x)
    .attr('y', ground.y)
    .attr('width', ground.width)
    .attr('height', ground.height)
    .attr('fill', style.background)
  const path = d3.geoPath(projection).digits(PATH_DIGITS)
  const zoom = zoomOf(projection)
  for (const rule of style.rules.filter(({ label }) => !label)) {
    // Some layers also hold the points their areas are named at.
    const features = featuresOf(rule, drawn).filter(({ geometry }) => !geometry.type.endsWith('Point'))
    const outline = path({ type: 'FeatureCollection', features })
    const line = rule.stroke ? lineStyle(rule, zoom) : undefined
    if (outline) {
      group.append('path')
        .datum({ width: line?.width, dash: rule.dash })
        .attr('d', outline)
        .attr('fill', rule.fill ?? 'none')
        .attr('stroke', rule.stroke ?? null)
        .attr('stroke-width', line?.width ?? null)
        .attr('stroke-opacity', line?.opacity ?? null)
        .attr('stroke-dasharray', rule.dash ?? null)
        .attr('stroke-linejoin', rule.stroke ? 'round' : null)
    }
  }
}

/** How far the boxes go around a point, with the gap a name needs on its sides. */
function extentAround([x, y]: Point, markers: LabelBox[], labels: LabelBox[]): SymbolExtent {
  const boxes = [...markers, ...labels]
  const tops = boxes.map(box => y - box.y)
  const bottoms = boxes.map(box => box.y + box.height - y)
  // A long label would send the name too far to the side.
  const sides = markers.flatMap(box => [x - box.x, box.x + box.width - x])
  return { top: Math.max(0, ...tops), bottom: Math.max(0, ...bottoms), halfWidth: Math.max(0, ...sides) + NAME_GAP }
}

/** Moves a name off the markers, never off other names: nothing would show that it is no longer at its place. */
function moveOffMarkers(ctx: MapContext, candidate: LabelCandidate): LabelCandidate {
  const { anchor, text, fontSize, fontWeight, letterSpacing } = candidate
  const [x, y] = anchor
  const { width, height } = labelSize(text, fontSize, fontWeight, letterSpacing)
  const box = { x: x - width / 2, y: y - height / 2, width, height }
  const isInTheWay = (room: LabelBox) => overlaps(box, room, NAME_GAP)
  const rooms = markerRooms(ctx)
  const markers = rooms.markers.filter(isInTheWay)
  const labels = rooms.labels.filter(isInTheWay)
  if (markers.length + labels.length === 0) {
    return candidate
  }
  const extent = extentAround(anchor, markers, labels)
  const isNearerAbove = extent.top <= extent.bottom
  const positions: LabelCandidate['positions'] = isNearerAbove ? ['N', 'S', 'E', 'W'] : ['S', 'N', 'E', 'W']
  return { ...candidate, positions, extent, offset: MARKER_OFFSET }
}

function areNear({ anchor: [ax, ay] }: LabelCandidate, { anchor: [bx, by] }: LabelCandidate): boolean {
  return Math.hypot(ax - bx, ay - by) < SAME_PLACE_DISTANCE
}

/** Keeps the most important of the candidates that name the same place. */
function withoutRepeats(candidates: LabelCandidate[]): LabelCandidate[] {
  const byPriority = d3.sort(candidates, ({ priority }) => -priority)
  const keptByName = new Map<string, LabelCandidate[]>()
  for (const candidate of byPriority) {
    const namesakes = keptByName.get(candidate.id) ?? []
    if (!namesakes.some(other => areNear(other, candidate))) {
      keptByName.set(candidate.id, [...namesakes, candidate])
    }
  }
  return [...keptByName.values()].flat()
}

/** Only the name of a place on the map can move, for those around the map to stay out. */
function movable(ctx: MapContext, candidate: LabelCandidate, { movedBy }: TileLabelStyle): LabelCandidate {
  const [x, y] = candidate.anchor
  const isOnMap = x >= 0 && x <= ctx.width && y >= 0 && y <= ctx.height
  if (!movedBy || !isOnMap) {
    return candidate
  }
  if (movedBy === 'markers') {
    return moveOffMarkers(ctx, candidate)
  }
  return { ...candidate, positions: ['C', 'N', 'S'], offset: REGION_OFFSET }
}

function placeCandidate(ctx: MapContext, place: GeoJSON.Feature, label: TileLabelStyle): LabelCandidate | undefined {
  const properties = place.properties ?? {}
  const name = String(properties[label.field] ?? properties[FALLBACK_FIELD] ?? '')
  const { coordinates } = place.geometry as GeoJSON.Point
  const anchor = ctx.project(coordinates as Point)
  if (!name || !anchor) {
    return undefined
  }
  const rank = Number(properties.rank ?? 0)
  const priority = label.priority * PRIORITY_STEP - rank
  const { size: fontSize, fontWeight, letterSpacing, isUppercase, color: tileColor } = label
  const text = isUppercase ? name.toUpperCase() : name
  const candidate: LabelCandidate = {
    id: name,
    text,
    anchor,
    priority,
    gap: NAME_GAP,
    callout: false,
    fontSize,
    fontWeight,
    letterSpacing,
    tileColor,
    haloWidth: HALO_WIDTH,
  }
  return movable(ctx, candidate, label)
}

function drawPlaces(ctx: MapContext): void {
  const style = tileStyle(ctx)
  const drawn = style ? readTiles(ctx) : NO_TILES
  if (!style || drawn.tiles.length === 0) {
    return
  }
  const clipRegion = clippedRegion(ctx)
  const matchers = namedPlaces(ctx).map(placeMatcher)
  const isShown = (feature: GeoJSON.Feature) => {
    const place = feature as GeoJSON.Feature<GeoJSON.Point>
    const { coordinates } = place.geometry
    const isInside = !clipRegion || d3.geoContains(clipRegion, coordinates as Point)
    return isInside && !matchers.some(isNamed => isNamed(place))
  }
  const candidates = style.rules.flatMap((rule) => {
    const { label } = rule
    const places = label ? featuresOf(rule, drawn).filter(isShown) : []
    return places.map(place => placeCandidate(ctx, place, label!))
  })
  const found = candidates.filter(candidate => candidate !== undefined)
  const named = withoutRepeats(found)
  const inkAt = labelInk(ctx)
  const placeInkAt = (point: Point, { tileColor }: LabelCandidate) => {
    const ink = inkAt(point)
    const isOnTiles = ink.color === style.labelColor
    return isOnTiles && tileColor ? { ...ink, color: tileColor } : ink
  }
  drawLabels(ctx, PLACES_CLASS, named, placeInkAt)
  const group = d3.select(ctx.overlay).select(`g.${PLACES_CLASS}`)
  group.lower()
  d3.select(ctx.overlay).select(`g.${BUILDINGS_CLASS}`).lower()
  // Like the streets, the places are the ground of the map: a highlight leaves them as they are.
  group.selectAll('[data-emphasis-id]').attr('data-emphasis-id', null)
}

registerMapLayer('tiles', drawTiles, TILES_ORDER, true)
registerMapLayer('places', drawPlaces, PLACES_ORDER, true)
