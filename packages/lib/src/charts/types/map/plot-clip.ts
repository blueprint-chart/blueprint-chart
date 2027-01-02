import { ensureClipPath } from '../../clip-path-helper'
import type { Basemap } from './basemaps'
import type { MapContext } from './context'
import { framedName } from './framing'
import { getReaderView } from './interaction'
import { findRegion } from './match'
import { notFoundMessage, outsideMessage } from './notices'
import { canDraw, hasFixedView } from './projection'
import { groundPoint } from './tilt'

/** Whether the map goes on past the edges of its plot. Labels and symbols may stand on the edges of a whole one. */
export function isPartOfMap({ container, projection, config }: MapContext): boolean {
  const { view } = config
  const isFramed = hasFixedView(projection, view) || framedName(view) !== undefined
  return isFramed || getReaderView(container) !== undefined
}

export function plotCorners({ width, height }: MapContext): [number, number][] {
  return [[0, 0], [width, height]]
}

/** The part of a moving plot that is already in its final place, so that it never runs under a new legend. */
export function movingCorners({ width, height }: MapContext, final: MapContext, [moveX, moveY]: [number, number]): [number, number][] {
  const left = Math.max(0, -moveX)
  const top = Math.max(0, -moveY)
  const right = Math.min(width, final.width - moveX)
  const bottom = Math.min(height, final.height - moveY)
  return [[left, top], [right, bottom]]
}

/** An overflowing overlay would run under the legend, or under the footer of a map of a fixed height. */
export function clipOverlayToPlot(ctx: MapContext, corners = plotCorners(ctx)): void {
  const { svg, container, overlay } = ctx
  const [[left, top], [right, bottom]] = corners
  const plotId = ensureClipPath(svg, container, 'map-plot', { x: left, y: top, width: right - left, height: bottom - top })
  overlay.setAttribute('clip-path', `url(#${plotId})`)
}

/** The part of the ground that shows in the plot. */
export function clipGround(ctx: MapContext, corners: [number, number][]): string {
  const { svg, container, width, height, config, readerTransform } = ctx
  // The plane transforms its clip path too.
  const [[left, top], [right, bottom]] = corners.map(corner => readerTransform.invert(corner))
  const [, groundTop] = groundPoint([left, top], config.view.tilt, [width, height])
  const [, groundBottom] = groundPoint([left, bottom], config.view.tilt, [width, height])
  return ensureClipPath(svg, container, 'map-ground', { x: left, y: groundTop, width: right - left, height: groundBottom - groundTop })
}

export function clipPlaneToPlot(ctx: MapContext, corners = plotCorners(ctx)): void {
  const { svg, plane } = ctx
  const groundId = clipGround(ctx, corners)
  // A plane already clipped to a region needs both: the plot clips its clip path.
  const regionClip = plane.getAttribute('clip-path')?.slice('url('.length, -1)
  const target = regionClip ? svg.querySelector(regionClip) : plane
  target?.setAttribute('clip-path', `url(#${groundId})`)
}

export function clipPlane(ctx: MapContext, basemap: Basemap): void {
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
