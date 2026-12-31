import * as d3 from 'd3'
import { needAsset } from '../../../../render/assets'
import { containerId, ensureClipPath } from '../../../clip-path-helper'
import { loadBinaryAsset, mapSources, peekBinaryAsset } from '../asset-store'
import { registerMapLayer, type MapContext } from '../context'
import { paddedGround, reachesZoom } from '../projection'
import { coversView } from '../regions'
import { groundPoint, tiltPoint } from '../tilt'
import { groundAnchor } from '../view-tween'
import { imageCodec, type Pixels } from './image-codec'
import { MIN_ZOOM, TILES_SELECTOR, visibleBounds } from './tile-layer'
import { coveringTiles, latitudeAt, rowAt, tileBounds, tileCenter, tileZoom, type TileId } from './tile-math'

export type ReliefTone = 'light' | 'dark'

type Side = 'northWest' | 'north' | 'northEast' | 'west' | 'east' | 'southWest' | 'south' | 'southEast'

/** The tiles around one, as far as they are known. */
type Around<T> = Partial<Record<Side, T>>

interface Shade {
  tone: ReliefTone
  /** Where the edge follows the next tile. */
  sides: Side[]
  /** Undefined until the tile is shaded. Null when it cannot be. */
  href?: string | null
  /** How far the image goes past each edge, as a share of the tile. */
  overlap: number
  promise: Promise<void>
}

interface ShadedTile {
  tile: TileId
  href: string
  overlap: number
}

interface Strength {
  shadow: number
  light: number
}

const RELIEF_CLASS = 'bc-map__relief'
export const RELIEF_SELECTOR = `g.${RELIEF_CLASS}`
const RELIEF_ORDER = 2
const MAX_ZOOM = 12
const TRUE_SLOPE_ZOOM = 9
const EXAGGERATION_PER_ZOOM = 1.35
/** From further away, the rows around a whole degree are too large a part of the relief to be smoothed. */
const DEGREE_ZOOM = 9
/** Rows on each side of a whole degree whose heights are off. */
const DEGREE_REACH = 2
const LINE_SELECTOR = 'path[fill="none"]'
const CHANNELS = 4
/** Pixels of the next tiles to shade as well. Enlarging an image mixes up to two on each side. */
const BORDER = 2
const SIDES_BY_ROW: (Side | undefined)[][] = [
  ['northWest', 'north', 'northEast'],
  ['west', undefined, 'east'],
  ['southWest', 'south', 'southEast'],
]
const EARTH_CIRCUMFERENCE = 2 * Math.PI * 6378137
const RADIANS_PER_DEGREE = Math.PI / 180
/** What a light from the north-west, 45° high, adds along each axis. */
const LIGHT_ACROSS = 0.5
const LIGHT_UP = Math.SQRT1_2
/** Opacity of a slope the light does not reach, and of one twice as lit as flat ground. */
const STRENGTHS: Record<ReliefTone, Strength> = {
  light: { shadow: 0.55, light: 0.45 },
  dark: { shadow: 0.7, light: 0.5 },
}

/** Keyed by the raw asset, so a cleared asset store drops the shades too. */
const shades = new WeakMap<ArrayBuffer, Shade[]>()
const decodedTiles = new WeakMap<ArrayBuffer, Promise<Pixels>>()

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** In meters. The sea floor counts as flat, or it would show through the water. */
function elevationAt({ width, data }: Pixels, x: number, y: number): number {
  const start = (y * width + x) * CHANNELS
  const elevation = data[start] * 256 + data[start + 1] + data[start + 2] / 256 - 32768
  return Math.max(elevation, 0)
}

function setElevation({ width, data }: Pixels, x: number, y: number, elevation: number): void {
  const start = (y * width + x) * CHANNELS
  const value = elevation + 32768
  const whole = Math.floor(value)
  data[start] = Math.floor(whole / 256)
  data[start + 1] = whole % 256
  data[start + 2] = Math.floor((value - whole) * 256)
}

/** The source squeezes the heights against the whole degrees of latitude, then jumps, which would draw a line. */
function smoothWholeDegree(pixels: Pixels, tile: TileId): void {
  if (tile.z < DEGREE_ZOOM) {
    return
  }
  const [, [, north]] = tileBounds(tile)
  const degree = Math.floor(north)
  const row = rowAt(degree, 2 ** tile.z) - tile.y
  const line = Math.round(row * pixels.height)
  const above = line - DEGREE_REACH - 1
  const below = line + DEGREE_REACH
  if (above < 0 || below >= pixels.height) {
    return
  }
  for (let x = 0; x < pixels.width; x += 1) {
    const start = elevationAt(pixels, x, above)
    const end = elevationAt(pixels, x, below)
    const rise = (end - start) / (below - above)
    for (let y = above + 1; y < below; y += 1) {
      const elevation = start + rise * (y - above)
      setElevation(pixels, x, y, elevation)
    }
  }
}

/** Past an edge is the next tile. Undefined when that one is out of reach. */
function elevationNear(tile: Pixels, around: Around<Pixels>, x: number, y: number): number | undefined {
  const column = Math.floor(x / tile.width)
  const row = Math.floor(y / tile.height)
  const side = SIDES_BY_ROW[row + 1][column + 1]
  const source = side ? around[side] : tile
  return source && elevationAt(source, x - column * tile.width, y - row * tile.height)
}

function risePerPixel(before: number | undefined, here: number, after: number | undefined): number {
  const rise = (after ?? here) - (before ?? here)
  const isBetween = before !== undefined && after !== undefined
  return isBetween ? rise / 2 : rise
}

/** The rise per pixel to the east and to the south. Out of reach, it is the one of the nearest pixel of the tile. */
function riseAt(tile: Pixels, around: Around<Pixels>, x: number, y: number): [number, number] {
  const here = elevationNear(tile, around, x, y)
  if (here === undefined) {
    const nearestX = clamp(x, 0, tile.width - 1)
    const nearestY = clamp(y, 0, tile.height - 1)
    return riseAt(tile, around, nearestX, nearestY)
  }
  const west = elevationNear(tile, around, x - 1, y)
  const east = elevationNear(tile, around, x + 1, y)
  const north = elevationNear(tile, around, x, y - 1)
  const south = elevationNear(tile, around, x, y + 1)
  return [risePerPixel(west, here, east), risePerPixel(north, here, south)]
}

/** How much more light than flat ground a slope gets, from -1 for none at all. */
function relativeLight(eastward: number, southward: number): number {
  const length = Math.hypot(eastward, southward, 1)
  const light = (LIGHT_ACROSS * (eastward + southward) + LIGHT_UP) / length
  return Math.max(light, 0) / LIGHT_UP - 1
}

/** Hillshade with light from the north-west (azimuth 315°, altitude 45°). Output alpha encodes the shade; flat ground is fully transparent. The border is added on each side. */
export function hillshade(elevation: Pixels, metersPerPixelAt: (row: number) => number, tone: ReliefTone, around: Around<Pixels> = {}, border = 0): Pixels {
  const width = elevation.width + 2 * border
  const height = elevation.height + 2 * border
  const strength = STRENGTHS[tone]
  const data = new Uint8ClampedArray(width * height * CHANNELS)
  for (let y = 0; y < height; y += 1) {
    const metersPerPixel = metersPerPixelAt(y - border)
    for (let x = 0; x < width; x += 1) {
      const [eastward, southward] = riseAt(elevation, around, x - border, y - border)
      const light = relativeLight(eastward / metersPerPixel, southward / metersPerPixel)
      const isLit = light > 0
      const opacity = isLit ? light * strength.light : -light * strength.shadow
      const start = (y * width + x) * CHANNELS
      data.fill(isLit ? 255 : 0, start, start + CHANNELS - 1)
      data[start + CHANNELS - 1] = opacity * 255
    }
  }
  return { width, height, data }
}

function reliefUrl({ z, x, y }: TileId): string {
  const { reliefTemplate } = mapSources()
  return reliefTemplate
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y))
}

/** From afar a pixel averages whole valleys, which flattens the mountains. */
function exaggeration({ z }: TileId): number {
  const missingZooms = Math.max(TRUE_SLOPE_ZOOM - z, 0)
  return EXAGGERATION_PER_ZOOM ** missingZooms
}

function tilesAround({ z, x, y }: TileId): Record<Side, TileId> {
  const tileCount = 2 ** z
  const west = (x + tileCount - 1) % tileCount
  const east = (x + 1) % tileCount
  const north = y - 1
  const south = y + 1
  return {
    northWest: { z, x: west, y: north },
    north: { z, x, y: north },
    northEast: { z, x: east, y: north },
    west: { z, x: west, y },
    east: { z, x: east, y },
    southWest: { z, x: west, y: south },
    south: { z, x, y: south },
    southEast: { z, x: east, y: south },
  }
}

/** The sides with another tile in view, which is asked for anyway. */
function sharedSides(tile: TileId, tiles: TileId[]): Side[] {
  const around = tilesAround(tile)
  const sides = Object.keys(around) as Side[]
  return sides.filter((side) => {
    const { x, y } = around[side]
    return tiles.some(other => other.x === x && other.y === y)
  })
}

async function decodeTile(png: ArrayBuffer, tile: TileId): Promise<Pixels> {
  const pixels = await imageCodec().decode(png)
  smoothWholeDegree(pixels, tile)
  return pixels
}

function decodeOnce(png: ArrayBuffer, tile: TileId): Promise<Pixels> {
  const known = decodedTiles.get(png)
  if (known) {
    return known
  }
  const decoded = decodeTile(png, tile)
  decodedTiles.set(png, decoded)
  return decoded
}

/** Undefined when it could not be loaded or read, which its own shade tells about. */
async function loadPixels(tile: TileId): Promise<Pixels | undefined> {
  try {
    const url = reliefUrl(tile)
    const png = await loadBinaryAsset(url)
    return await decodeOnce(png, tile)
  }
  catch {
    return undefined
  }
}

async function loadAround(tile: TileId, sides: Side[]): Promise<Around<Pixels>> {
  const around = tilesAround(tile)
  const entries = sides.map(async side => [side, await loadPixels(around[side])])
  const loaded = await Promise.all(entries)
  return Object.fromEntries(loaded)
}

async function shadeTile(png: ArrayBuffer, tile: TileId, { tone, sides }: Shade): Promise<Pick<Shade, 'href' | 'overlap'>> {
  const elevation = await decodeOnce(png, tile)
  const around = await loadAround(tile, sides)
  const tileCount = 2 ** tile.z
  const equatorMeters = EARTH_CIRCUMFERENCE / tileCount / elevation.width
  const metersPerPixelAt = (row: number) => {
    const latitude = latitudeAt(tile.y + (row + 0.5) / elevation.height, tileCount)
    const metersPerPixel = equatorMeters * Math.cos(latitude * RADIANS_PER_DEGREE)
    return metersPerPixel / exaggeration(tile)
  }
  const border = Math.min(BORDER, elevation.width - 1)
  const shaded = hillshade(elevation, metersPerPixelAt, tone, around, border)
  const href = await imageCodec().encode(shaded)
  return { href, overlap: border / elevation.width }
}

function findShade(known: Shade[], tone: ReliefTone, sides: Side[]): Shade | undefined {
  return known.find(shade => shade.tone === tone && sides.every(side => shade.sides.includes(side)))
}

async function fillShade(shade: Shade, png: ArrayBuffer, tile: TileId): Promise<void> {
  try {
    const shaded = await shadeTile(png, tile, shade)
    Object.assign(shade, shaded)
  }
  catch (error) {
    console.warn('[blueprint-chart] Could not shade a relief tile.', error)
    shade.href = null
  }
}

async function loadShade(tile: TileId, tone: ReliefTone, sides: Side[]): Promise<void> {
  const url = reliefUrl(tile)
  const png = await loadBinaryAsset(url)
  const known = shades.get(png) ?? []
  shades.set(png, known)
  const started = findShade(known, tone, sides)
  if (started) {
    return started.promise
  }
  const shade = { tone, sides } as Shade
  shade.promise = fillShade(shade, png, tile)
  known.push(shade)
  return shade.promise
}

/** Undefined when the tile is not ready yet, or could not be loaded or read. */
function readTile(ctx: MapContext, tile: TileId, sides: Side[]): ShadedTile | undefined {
  const tone = ctx.config.tiles === 'dark' ? 'dark' : 'light'
  const url = reliefUrl(tile)
  const state = peekBinaryAsset(url)
  const known = state.status === 'ready' ? shades.get(state.value) ?? [] : []
  const shade = findShade(known, tone, sides)
  if (state.status === 'error' || shade?.href === null) {
    ctx.notice('Some relief tiles could not be loaded')
    return undefined
  }
  if (shade?.href) {
    return { tile, href: shade.href, overlap: shade.overlap }
  }
  needAsset(ctx.container, loadShade(tile, tone, sides))
  // Better a seam for a moment than a hole.
  const usable = known.filter(other => other.tone === tone && other.href)
  const previous = usable.at(-1)
  return previous?.href ? { tile, href: previous.href, overlap: previous.overlap } : undefined
}

/** Why the relief is left out of the map, if it is. */
function reliefIssue(ctx: MapContext): string | undefined {
  const { projection, config, width, height } = ctx
  if (config.projection !== 'mercator') {
    return 'Relief needs the mercator projection'
  }
  if (!reachesZoom(projection, [width, height], MIN_ZOOM)) {
    return `Relief needs a zoom of ${MIN_ZOOM} or more`
  }
  return coversView(ctx) ? 'Colored regions hide the relief' : undefined
}

function visibleTiles(ctx: MapContext): TileId[] {
  const issue = reliefIssue(ctx)
  if (issue) {
    ctx.notice(issue)
    return []
  }
  ctx.hasRelief = true
  const { projection } = ctx
  const bounds = visibleBounds(ctx)
  const zoom = tileZoom(projection.scale(), MAX_ZOOM)
  return bounds ? coveringTiles(bounds, zoom) : []
}

/** Between the fills and the lines of the tiles, or alone on the ground, where the regions then find their place. */
function insertGroup(ctx: MapContext): SVGGElement {
  const { plane } = ctx
  const tiles = plane.querySelector(TILES_SELECTOR)
  const parent = tiles ?? plane
  const next = tiles ? tiles.querySelector(LINE_SELECTOR) : plane.firstChild
  const group = d3.create<SVGGElement>('svg:g')
    .datum(groundAnchor(ctx))
    .attr('class', RELIEF_CLASS)
    .attr('pointer-events', 'none')
    .node()!
  parent.insertBefore(group, next)
  return group
}

/** On whole pixels of the screen, or a line would show between two tiles. */
function snapToPixel(point: [number, number], { config, width, height }: MapContext): [number, number] {
  const { tilt } = config.view
  const [x, y] = tiltPoint(point, tilt, [width, height])
  return groundPoint([Math.round(x), Math.round(y)], tilt, [width, height])
}

/**
 * The image goes on under the next tiles, so that enlarging it smooths across the edge, and is cut there.
 * Between two pixels of the screen, each image covers a part of the pixel: blended normally, they would let the ground through.
 */
function drawImage(group: SVGGElement, ctx: MapContext, { tile, href, overlap }: ShadedTile, index: number): void {
  const { projection, container } = ctx
  const [centerX, centerY] = projection(tileCenter(tile))!
  const half = projection.scale() * Math.PI / 2 ** tile.z
  const [left, top] = snapToPixel([centerX - half, centerY - half], ctx)
  const [right, bottom] = snapToPixel([centerX + half, centerY + half], ctx)
  const width = right - left
  const height = bottom - top
  const id = containerId(container, `map-relief-${index}`, 'bc-clip')
  const scale = 1 + 2 * overlap
  const relief = d3.select(group)
  // Beside the image rather than in the defs, which are renewed while the group is held.
  relief.append('clipPath')
    .attr('id', id)
    .append('rect')
    .attr('x', left)
    .attr('y', top)
    .attr('width', width)
    .attr('height', height)
  relief
    .append('image')
    .attr('href', href)
    .attr('x', left - width * overlap)
    .attr('y', top - height * overlap)
    .attr('width', width * scale)
    .attr('height', height * scale)
    .attr('preserveAspectRatio', 'none')
    .attr('clip-path', `url(#${id})`)
    .attr('style', 'mix-blend-mode: plus-lighter')
}

function drawRelief(ctx: MapContext): void {
  if (!ctx.config.relief) {
    return
  }
  const tiles = visibleTiles(ctx)
  ctx.reliefTileIds = tiles
  const read = tiles.map(tile => readTile(ctx, tile, sharedSides(tile, tiles)))
  const shaded = read.filter(tile => tile !== undefined)
  if (shaded.length === 0 || ctx.flight) {
    return
  }
  const { svg, container, config, width, height } = ctx
  const group = insertGroup(ctx)
  const ground = paddedGround(config.view.tilt, [width, height])
  const id = ensureClipPath(svg, container, 'map-relief', ground)
  group.setAttribute('clip-path', `url(#${id})`)
  shaded.forEach((tile, index) => drawImage(group, ctx, tile, index))
}

registerMapLayer('relief', drawRelief, RELIEF_ORDER, true)
