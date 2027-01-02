import * as d3 from 'd3'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import type { Basemap } from './basemaps'
import type { MapConfig } from './config'
import type { PlacedInset } from './inset'
import type { TileId } from './tiles/tile-math'

export interface MapContext {
  container: HTMLElement
  svg: SVGSVGElement
  /** Ground layers: regions, tiles, relief, areas, paths. */
  plane: SVGGElement
  /** Upright layers: symbols, markers, labels, buildings. */
  overlay: SVGGElement
  legend: SVGGElement
  width: number
  height: number
  projection: d3.GeoProjection
  path: d3.GeoPath
  /** What the reader's moves add to a map whose projection cannot be moved. The plane is drawn with it. */
  readerTransform: d3.ZoomTransform
  /** Projection plus tilt and reader transform. Null when the point is clipped or not finite. Upright layers must use this, never `projection` directly. */
  project: (lonLat: [number, number]) => [number, number] | null
  basemap: Basemap | undefined
  data: ChartData
  config: MapConfig
  options: ChartOptions
  transition: boolean
  /** Adds one message to the on-map notice (missing data, offline, unsupported combination). */
  notice: (message: string) => void
  /** Room the notice takes at the bottom of the map. */
  noticeHeight: number
  /** Set by the tiles layer, unless the zoom or the projection leaves the tiles out. */
  hasTiles?: boolean
  /** Set by the relief layer, unless something keeps the relief from being seen. */
  hasRelief?: boolean
  /** The tiles in view when the map was drawn. */
  tileIds?: TileId[]
  reliefTileIds?: TileId[]
  /** Only set when there is an inset to draw. */
  inset?: PlacedInset
  /** Too narrow for a column of buttons beside its content. */
  isNarrow?: boolean
  /** Where the zoom buttons are in the SVG, when they have their own row below the map. */
  controlsRow?: [number, number]
  /**
   * Only set while a scene change moves the view: what to redraw on each frame.
   * Labels, annotations and tiles wait for the map to be drawn again at the end.
   */
  flight?: FrameUpdate[]
  /** While a scene change turns the map into another drawing. Labels wait for the end, as during a flight. */
  isTurning?: boolean
}

/** Gets the map as the camera sees it at a time from 0 to 1. */
export type FrameUpdate = (frame: MapContext, time: number) => void

/** What a legend can use: it is drawn first, so that the map is projected into the room it leaves. */
export type LegendContext = Pick<MapContext, 'svg' | 'legend' | 'width' | 'height' | 'basemap' | 'data' | 'config' | 'options'> & {
  /** Only known when a legend that depends on where the marks are is drawn again. */
  project?: MapContext['project']
}

/** Whether a reader can move through the marks. An export and a thumbnail are pictures, unless the latter has controls. */
export function isExplorable({ svg, config, options }: Pick<MapContext, 'svg' | 'config' | 'options'>): boolean {
  const isExport = svg.closest('[data-bc-static]') !== null
  const isThumbnail = options.frame === null && !config.interactive
  return !isExport && !isThumbnail
}

export type MapLayerRenderer = (ctx: MapContext, layers: LayerConfig[]) => void
export type MapLegendRenderer = (ctx: LegendContext, layers: LayerConfig[]) => void

export interface MapLayerEntry {
  kind: string
  draw: MapLayerRenderer
  order: number
  always: boolean
}

const layerEntries = new Map<string, MapLayerEntry>()
const legendRenderers = new Map<string, MapLegendRenderer>()

/** Renderers run in ascending `order`, once per render, with all visible layers of their kind (possibly none when `always`). */
export function registerMapLayer(kind: string, draw: MapLayerRenderer, order: number, always = false): void {
  layerEntries.set(kind, { kind, draw, order, always })
}

/** Draws the legend of the visible layers of one kind. Legends stack in the order of the layers. */
export function registerMapLegend(kind: string, draw: MapLegendRenderer): void {
  legendRenderers.set(kind, draw)
}

/** The group of a layer, new or carried over from the previous scene, above what the other layers have drawn so far. */
export function raiseLayerGroup(parent: SVGGElement, name: string, isEmpty: boolean): SVGGElement | undefined {
  const carried = parent.querySelector<SVGGElement>(`g.${name}`)
  if (!carried && isEmpty) {
    return undefined
  }
  const created = d3.create<SVGGElement>('svg:g').attr('class', name).attr('pointer-events', 'none')
  const group = carried ?? created.node()!
  parent.append(group)
  return group
}

export function findMapLegend(kind: string): MapLegendRenderer | undefined {
  return legendRenderers.get(kind)
}

export function orderedMapLayers(): MapLayerEntry[] {
  const entries = [...layerEntries.values()]
  return entries.sort((a, b) => a.order - b.order)
}
