import * as d3 from 'd3'
import type { ChartData, ChartOptions, Margin } from '../../types'
import type { MapContainer } from './a11y'
import type { MapConfig } from './config'
import type { MapContext } from './context'

/** What it takes to draw the plot again in place once an asset has arrived. */
export interface MapStage {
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

export type MapPlot = Pick<MapContext, 'plane' | 'overlay' | 'legend' | 'notice'>

/** The map last drawn in a container, with the origin of its plot in the SVG. */
interface DrawnPlot {
  ctx: MapContext
  margin: Margin
  stage: MapStage
  /** Of the plane as it was drawn. */
  planeTransform: string
}

export const drawnPlots = new WeakMap<HTMLElement, DrawnPlot>()
/** Of the last render of each container, drawn or not. */
export const lastStages = new WeakMap<HTMLElement, MapStage>()

export function appendGroup(stage: MapStage, name: string): SVGGElement {
  const group = d3.select(stage.chartArea).append('g')
  return group.attr('class', `bc-map__${name}`).node()!
}

/** A thumbnail and an export are pictures: nobody can move them. */
export function isInteractive({ container, config }: MapStage): boolean {
  const isPicture = container.dataset.bcStatic !== undefined
  return config.interactive && !isPicture
}

/** Not when only the author can, in the editor. */
export function canReaderMove(stage: MapStage): boolean {
  const isAuthoring = stage.container.dataset.bcAuthoring !== undefined
  return isInteractive(stage) && !isAuthoring
}
