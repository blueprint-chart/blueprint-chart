import type * as d3 from 'd3'
import type { ChartData, ChartOptions, LayerConfig } from '../../types'
import type { Basemap } from './basemaps'
import type { MapConfig } from './config'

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
  /** Projection plus tilt. Null when the point is clipped or not finite. Upright layers must use this, never `projection` directly. */
  project: (lonLat: [number, number]) => [number, number] | null
  basemap: Basemap | undefined
  data: ChartData
  config: MapConfig
  options: ChartOptions
  transition: boolean
  /** Adds one line to the on-map notice (missing data, offline, unsupported combination). */
  notice: (message: string) => void
}

export type MapLayerRenderer = (ctx: MapContext, layers: LayerConfig[]) => void

export interface MapLayerEntry {
  kind: string
  draw: MapLayerRenderer
  order: number
  always: boolean
}

const layerEntries = new Map<string, MapLayerEntry>()

/** Renderers run in ascending `order`, once per render, with all visible layers of their kind (possibly none when `always`). */
export function registerMapLayer(kind: string, draw: MapLayerRenderer, order: number, always = false): void {
  layerEntries.set(kind, { kind, draw, order, always })
}

export function orderedMapLayers(): MapLayerEntry[] {
  const entries = [...layerEntries.values()]
  return entries.sort((a, b) => a.order - b.order)
}
