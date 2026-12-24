import type { ChartOptions, LayerConfig } from '../../types'
import { findBasemapEntry, type ProjectionName } from './basemaps'

export const DEFAULT_BASEMAP = 'world-countries'
export const PROJECTION_NAMES = ['equal-earth', 'natural-earth', 'mercator', 'albers-usa', 'conic-conformal', 'orthographic'] as const satisfies readonly ProjectionName[]
export const MAP_CROPS = ['basemap', 'data'] as const
export const MAP_TILES = ['none', 'light', 'dark', 'minimal', 'terrain'] as const

const FALLBACK_PROJECTION: ProjectionName = 'mercator'
const MIN_ZOOM = 0
const MAX_ZOOM = 22

export interface MapView {
  center?: [number, number]
  zoom?: number
  fit?: string
  crop: typeof MAP_CROPS[number]
  clip?: string
  tilt: number
}

export interface MapConfig {
  basemap: string
  projection: ProjectionName
  view: MapView
  tiles: typeof MAP_TILES[number]
  relief: boolean
  buildings: boolean
  scaleBar: boolean
  interactive: boolean
  layers: LayerConfig[]
}

function parseNumber(value: string | number | undefined): number | undefined {
  const text = String(value ?? '').trim()
  if (!text) {
    return undefined
  }
  const number = Number(text)
  return Number.isFinite(number) ? number : undefined
}

function parseChoice<T extends string>(value: string | undefined, choices: readonly T[]): T | undefined {
  return choices.find(choice => choice === value)
}

export function parseLonLat(value: string | number | undefined): [number, number] | undefined {
  const parts = String(value ?? '').split(',')
  const [lon, lat] = parts.map(parseNumber)
  if (parts.length !== 2 || lon === undefined || lat === undefined) {
    return undefined
  }
  const onEarth = Math.abs(lon) <= 180 && Math.abs(lat) <= 90
  return onEarth ? [lon, lat] : undefined
}

function parseZoom(value: string | number | undefined): number | undefined {
  const zoom = parseNumber(value)
  if (zoom === undefined || zoom < MIN_ZOOM || zoom > MAX_ZOOM) {
    return undefined
  }
  return zoom
}

function readMapView(options: ChartOptions): MapView {
  return {
    center: parseLonLat(options.center),
    zoom: parseZoom(options.zoom),
    fit: options.fit || undefined,
    crop: parseChoice(options.crop, MAP_CROPS) ?? 'basemap',
    clip: options.clip || undefined,
    tilt: parseNumber(options.tilt) ?? 0,
  }
}

export function readMapConfig(options: ChartOptions): MapConfig {
  const basemap = options.basemap || DEFAULT_BASEMAP
  const defaultProjection = findBasemapEntry(basemap)?.defaultProjection ?? FALLBACK_PROJECTION
  return {
    basemap,
    projection: parseChoice(options.projection, PROJECTION_NAMES) ?? defaultProjection,
    view: readMapView(options),
    tiles: parseChoice(options.tiles, MAP_TILES) ?? 'none',
    relief: options.relief ?? false,
    buildings: options.buildings ?? false,
    scaleBar: options.scaleBar ?? false,
    interactive: options.interactive ?? false,
    layers: options.layers ?? [],
  }
}

export function isVisible(layer: LayerConfig): boolean {
  return layer.props.visible !== 'false'
}

/** Visible layers of one kind, in document order. */
export function layersOf(config: Pick<MapConfig, 'layers'>, kind: string): LayerConfig[] {
  return config.layers.filter(layer => layer.kind === kind && isVisible(layer))
}
