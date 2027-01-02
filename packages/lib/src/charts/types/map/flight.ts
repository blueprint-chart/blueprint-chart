import * as d3 from 'd3'
import { getSceneTransition } from '../../../transitions'
import { ANNOTATION_GROUPS_SELECTOR } from './annotations'
import type { Basemap } from './basemaps'
import type { MapContext } from './context'
import { chooseProjection } from './framing'
import { placeControls } from './interaction'
import { makeRoomForLegends } from './legend-room'
import { MARKER_GROUPS_SELECTOR } from './markers'
import { clipOverlayToPlot, clipPlane, clipPlaneToPlot, movingCorners } from './plot-clip'
import { createProject } from './plot-context'
import { REGION_SELECTOR } from './regions'
import { findLook, type PriorLook } from './scene-fade'
import { SHAPE_GROUPS_SELECTOR } from './shapes'
import type { MapStage } from './stage'
import { SYMBOL_GROUP_SELECTOR } from './symbols'
import { tiltMatrix } from './tilt'
import { RELIEF_SELECTOR } from './tiles/relief'
import { TILES_SELECTOR } from './tiles/tile-layer'
import { aimProjection, holdGround, interpolateView, isLinked, isSameInset, isSameView, lastShot, rememberShot, type Shot, type ShotView } from './view-tween'

const PLANE_MARKS_SELECTOR = `${REGION_SELECTOR}, ${SHAPE_GROUPS_SELECTOR}`
/** The relief may also be a part of the tiles, which then move it. */
const GROUND_SELECTOR = [TILES_SELECTOR, RELIEF_SELECTOR].map(name => `.bc-map__plane > ${name}`).join()
export const INSET_SELECTOR = '.bc-map__inset'
const OVERLAY_MARKS_SELECTOR = `${SYMBOL_GROUP_SELECTOR}, ${MARKER_GROUPS_SELECTOR}, ${ANNOTATION_GROUPS_SELECTOR}`

/** Elements of the previous scene, which move to the new plot to be animated. */
export interface PriorMarks {
  plane: Element[]
  overlay: Element[]
  /** Tiles and relief, only held while the view moves. */
  ground: Element[]
  shot?: Shot
  look?: PriorLook
}

interface Flight {
  from: Shot
  to: Shot
  stage: MapStage
  ctx: MapContext
  basemap: Basemap
  ground: Element[]
  /** Draws the map again once the scene change is over. */
  land: (stage: MapStage) => void
}

export const NO_PRIOR_MARKS: PriorMarks = { plane: [], overlay: [], ground: [] }

/** Where the map takes off from. Undefined when there is no scene change, or none that changes the drawing, the view or the plot. */
export function takeOffShot({ container, transition }: MapContext, target: Shot, { shot }: PriorMarks): Shot | undefined {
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
export function pin({ overlay }: MapContext, selector: string): void {
  const parts = overlay.querySelectorAll(selector)
  overlay.after(...parts)
}

/**
 * Moves the map to the view just drawn, and the plot into the room its legends leave,
 * on the clock of the scene change, then draws the map again.
 * Only the plot moves when the map turns into another drawing: its marks have their own tween.
 */
export function fly({ from, to, stage, ctx, basemap, ground, land }: Flight): void {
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

export function findMarks(container: HTMLElement): PriorMarks {
  const plane = [...container.querySelectorAll(PLANE_MARKS_SELECTOR)]
  const overlay = [...container.querySelectorAll(OVERLAY_MARKS_SELECTOR)]
  const ground = [...container.querySelectorAll(GROUND_SELECTOR)]
  const shot = lastShot(container)
  const look = findLook(container)
  return { plane, overlay, ground, shot, look }
}
