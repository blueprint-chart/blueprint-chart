import * as d3 from 'd3'
import { contrastTextColor } from '../../contrast'
import { measureTextWidth } from '../../text-measure'
import type { RegionFeature } from './basemaps'
import type { MapContext } from './context'
import type { LabelBox } from './labels'

/** For the land and no-data fills, whose colors follow the theme. */
const THEMED_LABEL_FILL = 'var(--bc-map-tile-label, #333)'
/** Font size relative to the side of a square with the area of the tile. */
const FONT_SHARE = 0.42
/** The codes are capitals: they are not as tall as a line of text. Relative to the font size. */
export const CAPITAL_HEIGHT = 0.75

/** A color that reads over a region. */
export function labelFill(regionFill: string): string {
  return regionFill.startsWith('var(') ? THEMED_LABEL_FILL : contrastTextColor(regionFill)
}

export function tileCode({ properties }: RegionFeature): string {
  return properties.iso2 ?? properties.id
}

function codeFontSize({ path }: MapContext, tile: RegionFeature): number {
  const side = Math.sqrt(path.area(tile))
  return side * FONT_SHARE
}

/** The room the code of a tile takes in the overlay. */
export function tileCodeBox(ctx: MapContext, tile: RegionFeature): LabelBox {
  const { path, readerTransform } = ctx
  const fontSize = codeFontSize(ctx, tile) * readerTransform.k
  const width = measureTextWidth(tileCode(tile), fontSize)
  const height = fontSize * CAPITAL_HEIGHT
  const centroid = path.centroid(tile)
  const [x, y] = readerTransform.apply(centroid)
  return { x: x - width / 2, y: y - height / 2, width, height }
}

/** Writes its code on each tile of a planar basemap, which it grows with. `fills` follows the order of the features. */
export function drawTileLabels(ctx: MapContext, fills: string[]): void {
  if (!ctx.basemap?.entry.planar || ctx.flight || ctx.isTurning) {
    return
  }
  d3.select(ctx.overlay)
    .append('g')
    .attr('class', 'bc-map__tile-labels')
    .attr('transform', String(ctx.readerTransform))
    .attr('clip-path', ctx.plane.getAttribute('clip-path'))
    .selectAll('text')
    .data(ctx.basemap.features)
    .join('text')
    .attr('class', 'bc-map__tile-label')
    .attr('data-emphasis-id', tile => tile.properties.id)
    .attr('x', tile => ctx.path.centroid(tile)[0])
    .attr('y', tile => ctx.path.centroid(tile)[1])
    .attr('dy', '0.35em')
    .attr('text-anchor', 'middle')
    .attr('font-size', tile => `${codeFontSize(ctx, tile)}px`)
    .attr('fill', (_, index) => labelFill(fills[index]))
    .attr('pointer-events', 'none')
    .text(tileCode)
}
