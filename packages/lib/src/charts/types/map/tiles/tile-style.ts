import * as d3 from 'd3'
import type { MAP_TILES } from '../config'

type TileStyleName = Exclude<typeof MAP_TILES[number], 'none'>
type Properties = Record<string, unknown>

export interface TileLabelStyle {
  /** Property that holds the text. */
  field: string
  size: number
  priority: number
  fontWeight?: number
  /** In px. */
  letterSpacing?: number
  isUppercase?: boolean
  /** What can move the name from its point. A region has no exact point, so that other names can move its own too. */
  movedBy?: 'markers' | 'anything'
  /** Instead of the usual color of the labels. */
  color?: string
}

export interface TileRule {
  /** Source layer, in the OpenMapTiles schema. */
  layer: string
  filter?: (properties: Properties) => boolean
  /** Zoom of the tiles, one less than the zoom of the map. */
  minzoom?: number
  fill?: string
  stroke?: string
  width?: number
  /** From a pale hairline at country scale to its full width and color at city scale. */
  growsWithZoom?: boolean
  dash?: string
  label?: TileLabelStyle
}

export interface TileStyle {
  name: string
  background: string
  /** The background as a plain color, to mix with others. */
  ground: string
  labelColor: string
  /** Of the buildings in 3D. */
  roof: string
  wall: string
  /** Of the inset. */
  land: string
  frame: string
  /** From the lowest to the highest. */
  rules: TileRule[]
}

interface Palette {
  background: string
  water: string
  grass: string
  wood: string
  bare: string
  building: string
  roof: string
  wall: string
  roadMajor: string
  roadMinor: string
  rail: string
  boundary: string
  label: string
  labelMuted: string
}

const LIGHT: Palette = {
  background: '#f6f5f2',
  water: '#c9dbe6',
  grass: '#e6ecdd',
  wood: '#dbe5d0',
  bare: '#efece4',
  building: '#ebe9e4',
  roof: '#e3e0d9',
  wall: '#c4bfb4',
  roadMajor: '#beb8ac',
  roadMinor: '#d3cec5',
  rail: '#c5c1bb',
  boundary: '#a39d94',
  label: '#5b5750',
  labelMuted: '#736e66',
}

const DARK: Palette = {
  background: '#1f2124',
  water: '#10161c',
  grass: '#232a25',
  wood: '#222b24',
  bare: '#26272a',
  building: '#2a2c30',
  roof: '#3f4248',
  wall: '#2b2d32',
  roadMajor: '#4a4d53',
  roadMinor: '#33363b',
  rail: '#3a3d42',
  boundary: '#777b82',
  label: '#c3c6cb',
  labelMuted: '#979ba2',
}

const MINIMAL: Palette = {
  ...LIGHT,
  background: '#fafafa',
  water: '#e1e6ea',
  roadMajor: '#e0e0e0',
  boundary: '#b5b5b5',
  label: '#6b6b6b',
  labelMuted: '#737373',
}

const TERRAIN: Palette = {
  background: '#f3efe2',
  water: '#a9cfe0',
  grass: '#d3e2b4',
  wood: '#b2cf98',
  bare: '#e6dcc3',
  building: '#ddd3c0',
  roof: '#ddd3c0',
  wall: '#b9ab90',
  roadMajor: '#c9a877',
  roadMinor: '#dccfb4',
  rail: '#b5aa98',
  boundary: '#8a7d68',
  label: '#4d4637',
  labelMuted: '#6f6652',
}

const LABEL_FIELD = 'name:latin'
/** Zooms of the map, unlike those of the rules. */
const COUNTRY_ZOOM = 6.5
const CITY_ZOOM = 10
const HAIRLINE_WIDTH = 0.5
const HAIRLINE_OPACITY = 0.5

function hasClass(...names: string[]): TileRule['filter'] {
  return ({ class: name }) => names.includes(String(name))
}

function isSurfaceRail({ class: name, brunnel }: Properties): boolean {
  return name === 'rail' && brunnel !== 'tunnel'
}

function isLandBoundary(minLevel: number, maxLevel: number): TileRule['filter'] {
  return ({ admin_level: level, maritime }) => {
    const isListed = Number(level) >= minLevel && Number(level) <= maxLevel
    return isListed && Number(maritime ?? 0) === 0
  }
}

/** Lets a theme override each color of the tiles. The lighter tone follows the color of the labels, unless it has its own. */
function toVariables(palette: Palette): Palette {
  const entries = Object.entries(palette).map(([role, color]) => {
    const name = role.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
    return [role, `var(--bc-map-tiles-${name}, ${color})`]
  })
  const labelMuted = `var(--bc-map-tiles-label-muted, var(--bc-map-tiles-label, ${palette.labelMuted}))`
  return { ...Object.fromEntries(entries), labelMuted }
}

/** How a line is drawn at a zoom of the map. */
export function lineStyle({ width = 1, growsWithZoom }: TileRule, zoom: number): { width: number, opacity?: number } {
  if (!growsWithZoom) {
    return { width }
  }
  const zooms = [COUNTRY_ZOOM, CITY_ZOOM]
  const widthAt = d3.scaleLinear(zooms, [HAIRLINE_WIDTH, width]).clamp(true)
  const opacityAt = d3.scaleLinear(zooms, [HAIRLINE_OPACITY, 1]).clamp(true)
  return { width: widthAt(zoom), opacity: opacityAt(zoom) }
}

function landRules({ grass, wood, bare }: Palette): TileRule[] {
  return [
    { layer: 'landcover', filter: hasClass('sand', 'rock', 'ice'), fill: bare },
    { layer: 'landcover', filter: hasClass('grass', 'farmland', 'wetland'), fill: grass },
    { layer: 'landcover', filter: hasClass('wood'), fill: wood },
    { layer: 'landuse', filter: hasClass('cemetery', 'pitch', 'stadium'), minzoom: 11, fill: grass },
    { layer: 'park', minzoom: 6, fill: grass },
  ]
}

function waterRules({ water }: Palette): TileRule[] {
  return [
    { layer: 'water', fill: water },
    { layer: 'waterway', minzoom: 8, stroke: water, width: 1 },
  ]
}

function detailRules({ building, rail, roadMinor }: Palette): TileRule[] {
  return [
    { layer: 'building', minzoom: 13, fill: building },
    { layer: 'transportation', filter: hasClass('minor', 'service'), minzoom: 12, stroke: roadMinor, width: 1 },
    { layer: 'transportation', filter: isSurfaceRail, minzoom: 10, stroke: rail, width: 1, dash: '4,2' },
    { layer: 'transportation', filter: hasClass('secondary', 'tertiary'), minzoom: 10, stroke: roadMinor, width: 2 },
  ]
}

function mainRoadRules({ roadMajor }: Palette): TileRule[] {
  return [
    { layer: 'transportation', filter: hasClass('primary'), minzoom: 8, stroke: roadMajor, width: 1.5, growsWithZoom: true },
    { layer: 'transportation', filter: hasClass('trunk'), minzoom: 6, stroke: roadMajor, width: 2, growsWithZoom: true },
    { layer: 'transportation', filter: hasClass('motorway'), minzoom: 5, stroke: roadMajor, width: 2.5, growsWithZoom: true },
  ]
}

function boundaryRules({ boundary }: Palette): TileRule[] {
  return [
    { layer: 'boundary', filter: isLandBoundary(3, 4), minzoom: 4, stroke: boundary, width: 0.5, dash: '3,2' },
    { layer: 'boundary', filter: isLandBoundary(1, 2), stroke: boundary, width: 1 },
  ]
}

function placeRules({ labelMuted }: Palette): TileRule[] {
  const field = LABEL_FIELD
  const country: TileLabelStyle = { field, size: 11, priority: 6, letterSpacing: 1.5, isUppercase: true }
  const city: TileLabelStyle = { field, size: 12, priority: 5, fontWeight: 600, movedBy: 'markers' }
  const region: TileLabelStyle = { field, size: 11, priority: 4, letterSpacing: 0.5, color: labelMuted, movedBy: 'anything' }
  return [
    { layer: 'place', filter: hasClass('country'), label: country },
    { layer: 'place', filter: hasClass('city'), label: city },
    { layer: 'place', filter: hasClass('state', 'province'), minzoom: 5, label: region },
    { layer: 'place', filter: hasClass('town'), minzoom: 8, label: { field, size: 11, priority: 3 } },
    { layer: 'place', filter: hasClass('village'), minzoom: 10, label: { field, size: 10, priority: 2 } },
    { layer: 'place', filter: hasClass('suburb', 'quarter', 'neighbourhood'), minzoom: 12, label: { field, size: 10, priority: 1 } },
  ]
}

function createStyle(name: TileStyleName, palette: Palette, isDetailed = true): TileStyle {
  const colors = toVariables(palette)
  const rules = [
    ...(isDetailed ? landRules(colors) : []),
    ...waterRules(colors),
    ...(isDetailed ? detailRules(colors) : []),
    ...mainRoadRules(colors),
    ...boundaryRules(colors),
    ...placeRules(colors),
  ]
  const { background, label, roof, wall, boundary } = colors
  return {
    name,
    background,
    ground: palette.background,
    labelColor: label,
    roof,
    wall,
    land: roof,
    frame: boundary,
    rules,
  }
}

export const TILE_STYLES: Record<TileStyleName, TileStyle> = {
  light: createStyle('light', LIGHT),
  dark: createStyle('dark', DARK),
  minimal: createStyle('minimal', MINIMAL, false),
  terrain: createStyle('terrain', TERRAIN),
}
