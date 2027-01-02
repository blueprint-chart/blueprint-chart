import * as d3 from 'd3'
import type { Ink } from '../../plugins/annotations'
import { columnValues } from './columns'
import { layersOf } from './config'
import type { MapContext } from './context'
import { highlightedRegionIds } from './emphasis'
import { MAP_BACKGROUND, TEXT_FILL } from './labels'
import { markerData } from './markers'
import { alphaOf, clippedRegion, contains, mixColors, projectedRings } from './region-labels'
import { noDataFillOf, regionData } from './regions'
import { shapeIds } from './shapes'
import { allSymbols } from './symbols'
import { labelFill } from './tile-labels'
import { groundPoint } from './tilt'
import { TILES_SELECTOR, tileStyle } from './tiles/tile-layer'
import type { TileStyle } from './tiles/tile-style'

type Point = [number, number]

interface Bounds {
  left: number
  right: number
  top: number
  bottom: number
}

interface Ground {
  rings: Point[][]
  bounds: Bounds
  fill: string
}

const PAGE_INK: Ink = { color: TEXT_FILL, halo: MAP_BACKGROUND }

/** Undefined where no tiles are drawn. */
export function drawnTileStyle(ctx: MapContext): TileStyle | undefined {
  const hasTiles = ctx.plane.querySelector(TILES_SELECTOR) !== null
  return hasTiles ? tileStyle(ctx) : undefined
}

function tileInk(ctx: MapContext): Ink | undefined {
  const style = drawnTileStyle(ctx)
  return style && { color: style.labelColor, halo: style.background }
}

/** Colors of a text that reads over the tiles, or over the page without them. */
export function mapInk(ctx: MapContext): Ink {
  return tileInk(ctx) ?? PAGE_INK
}

/** Finds what the fill of a region looks like over the map. The page follows the theme, so it cannot be mixed here: the color that shows the most stands for the result. */
export function fillOverMap(ctx: MapContext): (fill: string) => string {
  const style = drawnTileStyle(ctx)
  if (style) {
    return fill => mixColors(style.ground, fill, 1)
  }
  return fill => alphaOf(fill) > 0.5 ? fill : MAP_BACKGROUND
}

/** Whether a highlight fades the marks it does not target. Known before anything is drawn, unlike the marks themselves. */
function hasHighlight(ctx: MapContext, regionIds: Set<string>): boolean {
  const { highlights = [] } = ctx.options
  if (regionIds.size > 0) {
    return true
  }
  if (highlights.length === 0) {
    return false
  }
  const markerIds = markerData(ctx).markers.map(({ id }) => id)
  const symbolIds = allSymbols(ctx).flatMap(({ memberIds }) => memberIds)
  const ids = new Set([...markerIds, ...symbolIds, ...shapeIds(ctx)])
  return highlights.some(({ target }) => ids.has(target))
}

/** The regions that cover the tiles: without data to color them, they let the tiles through. */
function coloredGrounds(ctx: MapContext): Ground[] {
  const [layer] = layersOf(ctx.config, 'regions')
  if (!layer || !columnValues(ctx.data, layer.props.value)) {
    return []
  }
  const { regions } = regionData(ctx, layer)
  const features = ctx.basemap?.features ?? []
  const clipRegion = clippedRegion(ctx)
  const highlighted = highlightedRegionIds(ctx)
  const isFading = hasHighlight(ctx, highlighted)
  const noDataFill = noDataFillOf(ctx, layer)
  const visibleFill = fillOverMap(ctx)
  return features.flatMap((feature, index) => {
    const { id, color } = regions[index]
    const isShown = !clipRegion || feature === clipRegion
    const isFaded = isFading && !highlighted.has(id)
    const regionFill = color ?? noDataFill
    const fill = visibleFill(regionFill)
    const isVisible = alphaOf(regionFill) > 0 && fill !== MAP_BACKGROUND
    if (!isShown || isFaded || !isVisible) {
      return []
    }
    const rings = projectedRings(ctx, feature.geometry)
    return [{ rings, fill, bounds: boundsOf(rings) }]
  })
}

function boundsOf(rings: Point[][]): Bounds {
  const points = rings.flat()
  const [left = 0, right = 0] = d3.extent(points, ([x]) => x)
  const [top = 0, bottom = 0] = d3.extent(points, ([, y]) => y)
  return { left, right, top, bottom }
}

/** Much faster to rule out a region by its bounds than by its outline. */
function isOver({ rings, bounds }: Ground, [x, y]: Point): boolean {
  const { left, right, top, bottom } = bounds
  const isNearby = x >= left && x <= right && y >= top && y <= bottom
  return isNearby && contains(rings, [x, y])
}

/** Finds the colors that suit what is under a point of the overlay. Undefined where those of the page do. */
export function groundInk(ctx: MapContext): (point: Point) => Ink | undefined {
  const { config, width, height, readerTransform } = ctx
  const defaultInk = tileInk(ctx)
  let grounds: Ground[] | undefined
  return (point) => {
    grounds ??= coloredGrounds(ctx)
    const authoredPoint = readerTransform.invert(point)
    const place = groundPoint(authoredPoint, config.view.tilt, [width, height])
    const ground = grounds.find(candidate => isOver(candidate, place))
    return ground ? { color: labelFill(ground.fill), halo: ground.fill } : defaultInk
  }
}

/** The same for labels, which need colors everywhere. */
export function labelInk(ctx: MapContext): (point: Point) => Ink {
  const inkAt = groundInk(ctx)
  return point => inkAt(point) ?? PAGE_INK
}
