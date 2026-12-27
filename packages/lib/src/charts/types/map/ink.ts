import type { Ink } from '../../plugins/annotations'
import { columnValues } from './columns'
import { layersOf } from './config'
import type { MapContext } from './context'
import { highlightedIds } from './emphasis'
import { MAP_BACKGROUND, TEXT_FILL } from './labels'
import { isMovable, reachesZoom } from './projection'
import { clippedRegion, contains, projectedRings } from './region-labels'
import { regionData, textProp } from './regions'
import { labelFill } from './tile-labels'
import { groundPoint } from './tilt'
import { MIN_ZOOM, tileStyle } from './tiles/tile-layer'

type Point = [number, number]

interface Ground {
  rings: Point[][]
  /** Undefined when it follows the theme of the page. */
  fill: string | undefined
}

const PAGE_INK: Ink = { color: TEXT_FILL, halo: MAP_BACKGROUND }

/** Undefined where no tiles are drawn. */
function tileInk(ctx: MapContext): Ink | undefined {
  const { projection, width, height } = ctx
  const style = tileStyle(ctx)
  const hasTiles = isMovable(projection) && reachesZoom(projection, [width, height], MIN_ZOOM)
  return style && hasTiles ? { color: style.labelColor, halo: style.background } : undefined
}

/** Colors of a text that reads over the tiles, or over the page without them. */
export function mapInk(ctx: MapContext): Ink {
  return tileInk(ctx) ?? PAGE_INK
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
  const highlighted = highlightedIds(ctx)
  const noDataColor = textProp(layer, 'noDataColor')
  return features.flatMap((feature, index) => {
    const { id, color } = regions[index]
    const isShown = !clipRegion || feature === clipRegion
    const isFaded = highlighted.size > 0 && !highlighted.has(id)
    const fill = color ?? noDataColor
    return isShown && !isFaded ? [{ rings: projectedRings(ctx, feature.geometry), fill }] : []
  })
}

/** Finds the colors that suit what is under a point of the overlay. Undefined where those of the page do. */
export function groundInk(ctx: MapContext): (point: Point) => Ink | undefined {
  const { config, width, height } = ctx
  const grounds = coloredGrounds(ctx)
  const defaultInk = tileInk(ctx)
  return (point) => {
    const place = groundPoint(point, config.view.tilt, [width, height])
    const ground = grounds.find(({ rings }) => contains(rings, place))
    if (!ground) {
      return defaultInk
    }
    const { fill } = ground
    return fill ? { color: labelFill(fill), halo: fill } : undefined
  }
}
