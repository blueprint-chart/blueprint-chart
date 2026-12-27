import * as d3 from 'd3'
import { needAsset } from '../../../../render/assets'
import { ensureClipPath } from '../../../clip-path-helper'
import { loadBinaryAsset, mapSources, peekBinaryAsset } from '../asset-store'
import { registerMapLayer, type MapContext } from '../context'
import { reachesZoom } from '../projection'
import { coversLand } from '../regions'
import { groundPoint, groundRect, tiltPoint } from '../tilt'
import { groundAnchor } from '../view-tween'
import { imageCodec, type Pixels } from './image-codec'
import { MIN_ZOOM, TILES_SELECTOR, visibleBounds } from './tile-layer'
import { coveringTiles, tileCenter, tileZoom, type TileId } from './tile-math'

export type ReliefTone = 'light' | 'dark'

/** Undefined until the tile is shaded. Null when it cannot be. */
type Shade = string | null | undefined

interface ShadedTile {
  tile: TileId
  href: string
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
const LINE_SELECTOR = 'path[fill="none"]'
const CHANNELS = 4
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
const shades = new WeakMap<ArrayBuffer, Map<ReliefTone, Shade>>()

/** In meters. The sea floor counts as flat, or it would show through the water. */
function readElevations({ width, height, data }: Pixels): Float64Array {
  const elevations = new Float64Array(width * height)
  return elevations.map((_, index) => {
    const start = index * CHANNELS
    const elevation = data[start] * 256 + data[start + 1] + data[start + 2] / 256 - 32768
    return Math.max(elevation, 0)
  })
}

/** The pixels before and after one, or itself at an edge: the next tile is out of reach. */
function neighbours(position: number, count: number): [number, number] {
  return [Math.max(position - 1, 0), Math.min(position + 1, count - 1)]
}

/** The rise per pixel to the east and to the south. */
function riseAt(elevations: Float64Array, { width, height }: Pixels, x: number, y: number): [number, number] {
  const [west, east] = neighbours(x, width)
  const [north, south] = neighbours(y, height)
  const eastward = elevations[y * width + east] - elevations[y * width + west]
  const southward = elevations[south * width + x] - elevations[north * width + x]
  return [eastward / Math.max(east - west, 1), southward / Math.max(south - north, 1)]
}

/** How much more light than flat ground a slope gets, from -1 for none at all. */
function relativeLight(eastward: number, southward: number): number {
  const length = Math.hypot(eastward, southward, 1)
  const light = (LIGHT_ACROSS * (eastward + southward) + LIGHT_UP) / length
  return Math.max(light, 0) / LIGHT_UP - 1
}

/** Hillshade with light from the north-west (azimuth 315°, altitude 45°). Output alpha encodes the shade; flat ground is fully transparent. */
export function hillshade(elevation: Pixels, metersPerPixel: number, tone: ReliefTone): Pixels {
  const { width, height } = elevation
  const elevations = readElevations(elevation)
  const strength = STRENGTHS[tone]
  const data = new Uint8ClampedArray(width * height * CHANNELS)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [eastward, southward] = riseAt(elevations, elevation, x, y)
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

async function shadeTile(png: ArrayBuffer, tile: TileId, tone: ReliefTone): Promise<string> {
  const codec = imageCodec()
  const elevation = await codec.decode(png)
  const [, latitude] = tileCenter(tile)
  const tileMeters = EARTH_CIRCUMFERENCE * Math.cos(latitude * RADIANS_PER_DEGREE) / 2 ** tile.z
  const metersPerPixel = tileMeters / elevation.width
  const shade = hillshade(elevation, metersPerPixel / exaggeration(tile), tone)
  return codec.encode(shade)
}

async function shadeSafely(png: ArrayBuffer, tile: TileId, tone: ReliefTone): Promise<string | null> {
  try {
    return await shadeTile(png, tile, tone)
  }
  catch (error) {
    console.warn('[blueprint-chart] Could not shade a relief tile.', error)
    return null
  }
}

function peekShade(url: string, tone: ReliefTone): Shade {
  const state = peekBinaryAsset(url)
  if (state.status === 'error') {
    return null
  }
  return state.status === 'ready' ? shades.get(state.value)?.get(tone) : undefined
}

async function loadShade(url: string, tile: TileId, tone: ReliefTone): Promise<void> {
  const png = await loadBinaryAsset(url)
  const shade = await shadeSafely(png, tile, tone)
  const shadesByTone = shades.get(png) ?? new Map<ReliefTone, Shade>()
  shadesByTone.set(tone, shade)
  shades.set(png, shadesByTone)
}

/** Undefined when the tile is not ready yet, or could not be loaded or read. */
function readTile(ctx: MapContext, tile: TileId): ShadedTile | undefined {
  const tone = ctx.config.tiles === 'dark' ? 'dark' : 'light'
  const url = reliefUrl(tile)
  const href = peekShade(url, tone)
  if (href === undefined) {
    needAsset(ctx.container, loadShade(url, tile, tone))
    return undefined
  }
  if (href === null) {
    ctx.notice('Some relief tiles could not be loaded')
    return undefined
  }
  return { tile, href }
}

/** Why the relief is left out of the map, if it is. */
export function reliefIssue(ctx: MapContext): string | undefined {
  const { projection, config, width, height } = ctx
  if (config.projection !== 'mercator') {
    return 'Relief needs the mercator projection'
  }
  if (!reachesZoom(projection, [width, height], MIN_ZOOM)) {
    return `Relief needs a zoom of ${MIN_ZOOM} or more`
  }
  return coversLand(ctx) ? 'Colored regions hide the relief' : undefined
}

function visibleTiles(ctx: MapContext): TileId[] {
  const issue = reliefIssue(ctx)
  if (issue) {
    ctx.notice(issue)
    return []
  }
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

function drawImage(group: SVGGElement, ctx: MapContext, { tile, href }: ShadedTile): void {
  const { projection } = ctx
  const [centerX, centerY] = projection(tileCenter(tile))!
  const half = projection.scale() * Math.PI / 2 ** tile.z
  const [left, top] = snapToPixel([centerX - half, centerY - half], ctx)
  const [right, bottom] = snapToPixel([centerX + half, centerY + half], ctx)
  d3.select(group)
    .append('image')
    .attr('href', href)
    .attr('x', left)
    .attr('y', top)
    .attr('width', right - left)
    .attr('height', bottom - top)
    .attr('preserveAspectRatio', 'none')
}

function drawRelief(ctx: MapContext): void {
  if (!ctx.config.relief) {
    return
  }
  const tiles = visibleTiles(ctx).map(tile => readTile(ctx, tile))
  const shaded = tiles.filter(tile => tile !== undefined)
  if (shaded.length === 0 || ctx.flight) {
    return
  }
  const { svg, container, config, width, height } = ctx
  const group = insertGroup(ctx)
  const ground = groundRect(config.view.tilt, [width, height])
  const id = ensureClipPath(svg, container, 'map-relief', ground)
  group.setAttribute('clip-path', `url(#${id})`)
  shaded.forEach(tile => drawImage(group, ctx, tile))
}

registerMapLayer('relief', drawRelief, RELIEF_ORDER, true)
