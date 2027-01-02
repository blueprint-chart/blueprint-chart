import type { ChartOptions, LayerConfig } from '../../types'
import { findBasemapEntry, isHosted, type ProjectionName } from './basemaps'

export const DEFAULT_BASEMAP = 'world-countries'
export const PROJECTION_NAMES = ['equal-earth', 'natural-earth', 'mercator', 'albers-usa', 'conic-conformal', 'conic-equal-area', 'orthographic'] as const satisfies readonly ProjectionName[]
export const MAP_CROPS = ['basemap', 'data'] as const
export const MAP_TILES = ['none', 'light', 'dark', 'minimal', 'terrain'] as const
export const MARKER_STYLES = ['dot', 'pin', 'icon', 'text'] as const
export const REGION_LABELS = ['name', 'value', 'both'] as const
export const SYMBOL_PLACEMENTS = ['lonlat', 'place'] as const
export const LABEL_POSITIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'C'] as const
export const DASH_STYLES = ['solid', 'dashed', 'dotted'] as const
export const PATTERN_TYPES = ['hatch', 'cross', 'dots'] as const
export const INSET_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const

export const DEFAULT_INSET_PROJECTION: ProjectionName = 'equal-earth'
export const ZOOM_RANGE: [number, number] = [0, 20]
export const TILT_RANGE: [number, number] = [0, 60]
export const CLUSTER_RANGE: [number, number] = [0, Infinity]
export const INSET_SIZE_RANGE: [number, number] = [1, 100]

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
  /** Whether the map names the data rows it leaves out. */
  rowNotice: boolean
  layers: LayerConfig[]
  /** Set by the renderer, which alone knows the ground of the map: its tiles once they are drawn, or else the page. */
  isDark?: boolean
  /** Set by the renderer. */
  isPageDark?: boolean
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

export function parseInRange(value: string | number | undefined, [min, max]: [number, number]): number | undefined {
  const number = parseNumber(value)
  if (number === undefined || number < min || number > max) {
    return undefined
  }
  return number
}

function parseTilt(value: string | number | undefined): number {
  const [min, max] = TILT_RANGE
  const tilt = parseNumber(value) ?? min
  return Math.min(Math.max(tilt, min), max)
}

function readMapView(options: ChartOptions): MapView {
  return {
    center: parseLonLat(options.center),
    zoom: parseInRange(options.zoom, ZOOM_RANGE),
    fit: options.fit || undefined,
    crop: parseChoice(options.crop, MAP_CROPS) ?? 'basemap',
    clip: options.clip || undefined,
    tilt: parseTilt(options.tilt),
  }
}

/** Street tiles and relief are made for mercator, so a hosted country follows them. */
function defaultProjection(basemap: string, tiles: MapConfig['tiles'], relief: boolean): ProjectionName {
  const entry = findBasemapEntry(basemap)
  const hasBackground = tiles !== 'none' || relief
  if (!entry || (isHosted(entry) && hasBackground)) {
    return 'mercator'
  }
  return entry.defaultProjection
}

export function readMapConfig(options: ChartOptions): MapConfig {
  const basemap = options.basemap || DEFAULT_BASEMAP
  const tiles = parseChoice(options.tiles, MAP_TILES) ?? 'none'
  const relief = options.relief ?? false
  return {
    basemap,
    projection: parseChoice(options.projection, PROJECTION_NAMES) ?? defaultProjection(basemap, tiles, relief),
    view: readMapView(options),
    tiles,
    relief,
    buildings: options.buildings ?? false,
    scaleBar: options.scaleBar ?? false,
    interactive: options.interactive ?? false,
    rowNotice: options.rowNotice ?? true,
    layers: options.layers ?? [],
  }
}

export function isVisible(layer: LayerConfig): boolean {
  return layer.props.visible !== 'false'
}

export function isPlacedByLonLat(layer: LayerConfig): boolean {
  return layer.props.at === 'lonlat'
}

/** Whether the symbols of a layer stand on the places the rows name, such as cities. */
export function isPlacedByName(layer: LayerConfig): boolean {
  return layer.props.at === 'place'
}

/** Visible layers of one kind, in document order. */
export function layersOf(config: Pick<MapConfig, 'layers'>, kind: string): LayerConfig[] {
  return config.layers.filter(layer => layer.kind === kind && isVisible(layer))
}

/** Whether the regions keep one color scale in all the scenes that ask for it. */
export function hasSharedScale(layers: LayerConfig[]): boolean {
  const [regions] = layersOf({ layers }, 'regions')
  return regions?.props.sharedScale === 'true'
}

/** The first visible inset, read like a small map of its own. */
export function readInsetConfig({ layers }: Pick<MapConfig, 'layers'>): MapConfig | undefined {
  const [inset] = layersOf({ layers }, 'inset')
  if (!inset) {
    return undefined
  }
  const { basemap, projection, fit } = inset.props
  const knownProjection = PROJECTION_NAMES.find(name => name === projection)
  return readMapConfig({
    basemap: String(basemap ?? ''),
    projection: knownProjection ?? DEFAULT_INSET_PROJECTION,
    fit: String(fit ?? ''),
    layers,
  })
}
