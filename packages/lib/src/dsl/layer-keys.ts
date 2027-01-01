import { listPalettes } from '../charts/palettes'
import { SCALE_KINDS, STEPS_KINDS } from '../charts/types/map/color-scale'
import { CLUSTER_RANGE, DASH_STYLES, INSET_CORNERS, INSET_SIZE_RANGE, LABEL_POSITIONS, MARKER_STYLES, PATTERN_TYPES, PROJECTION_NAMES, REGION_LABELS, SYMBOL_PLACEMENTS } from '../charts/types/map/config'
import { listMarkerIcons } from '../charts/types/map/marker-icons'
import { MATCH_KEYS } from '../charts/types/map/match'
import { SHAPE_NAMES } from '../charts/types/map/symbol-shapes'
import { LON_LAT_RULE, NUMBER_FORMAT_RULE, NUMBER_RULE, NUMBERS_RULE, POSITIVE_NUMBERS_RULE, rangeRule, type ValueRule } from './value-rules'

export const LAYER_KINDS = ['regions', 'symbols', 'marker', 'area', 'path', 'inset', 'geometry', 'pattern'] as const

export type LayerKind = (typeof LAYER_KINDS)[number]

export interface LayerKeySpec {
  /** As in the maps reference. */
  type: 'text' | 'column' | 'color' | 'number' | 'numbers' | 'boolean'
  choices?: readonly string[]
  range?: [number, number]
  rule?: ValueRule
  /** Of the issue when the value is not one of the choices. */
  code?: string
}

const TEXT: LayerKeySpec = { type: 'text' }
const COLUMN: LayerKeySpec = { type: 'column' }
const COLOR: LayerKeySpec = { type: 'color' }
const BOOLEAN: LayerKeySpec = { type: 'boolean', choices: ['true', 'false'] }
const NUMBERS: LayerKeySpec = { type: 'numbers', rule: NUMBERS_RULE }
const NUMBER_FORMAT: LayerKeySpec = { type: 'text', rule: NUMBER_FORMAT_RULE }

function choice(choices: readonly string[]): LayerKeySpec {
  return { type: 'text', choices }
}

function numberIn(range: [number, number], code = 'invalid-number'): LayerKeySpec {
  return { type: 'number', range, rule: rangeRule(code, range) }
}

const FROM_ZERO: [number, number] = [0, Infinity]
const FROM_ONE: [number, number] = [1, Infinity]
const PALETTE_NAMES = listPalettes().map(({ name }) => name)
const MATCH_KEY = choice(['auto', ...MATCH_KEYS])
const OPACITY = numberIn([0, 1])
const STROKE_WIDTH = numberIn(FROM_ZERO)

const COLOR_SCALE_SPECS = {
  scale: choice(SCALE_KINDS),
  steps: choice(STEPS_KINDS),
  classes: numberIn(FROM_ONE),
  breaks: NUMBERS,
  palette: choice(PALETTE_NAMES),
}

/** Every property key each layer block accepts, with what its value can be. */
export const LAYER_KEY_SPECS: Record<LayerKind, Record<string, LayerKeySpec>> = {
  regions: {
    ...COLOR_SCALE_SPECS,
    key: MATCH_KEY,
    value: COLUMN,
    midpoint: { type: 'number', rule: NUMBER_RULE },
    sharedScale: BOOLEAN,
    noDataColor: COLOR,
    stroke: COLOR,
    strokeWidth: STROKE_WIDTH,
    labels: choice([...REGION_LABELS, 'none']),
    pattern: COLUMN,
    legendTitle: TEXT,
    numberFormat: NUMBER_FORMAT,
    visible: BOOLEAN,
  },
  symbols: {
    ...COLOR_SCALE_SPECS,
    at: choice(SYMBOL_PLACEMENTS),
    key: MATCH_KEY,
    lon: COLUMN,
    lat: COLUMN,
    place: COLUMN,
    size: COLUMN,
    maxSize: numberIn(FROM_ZERO, 'invalid-max-size'),
    color: COLUMN,
    shape: choice(SHAPE_NAMES),
    angle: COLUMN,
    opacity: OPACITY,
    cluster: numberIn(CLUSTER_RANGE, 'invalid-cluster'),
    labels: choice(['name', 'none']),
    callouts: BOOLEAN,
    legendTitle: TEXT,
    sizeLegend: BOOLEAN,
    sizeLegendValues: { type: 'numbers', rule: POSITIVE_NUMBERS_RULE },
    numberFormat: NUMBER_FORMAT,
    visible: BOOLEAN,
  },
  marker: {
    at: { type: 'text', rule: LON_LAT_RULE },
    style: { type: 'text', choices: MARKER_STYLES, code: 'unknown-marker-style' },
    icon: choice(listMarkerIcons()),
    color: COLOR,
    size: numberIn(FROM_ONE),
    label: TEXT,
    labelPosition: choice(LABEL_POSITIONS),
    callout: BOOLEAN,
    visible: BOOLEAN,
  },
  area: {
    geometry: TEXT,
    fill: COLOR,
    opacity: OPACITY,
    stroke: COLOR,
    strokeWidth: STROKE_WIDTH,
    label: TEXT,
    visible: BOOLEAN,
  },
  path: {
    geometry: TEXT,
    stroke: COLOR,
    strokeWidth: STROKE_WIDTH,
    dash: choice(DASH_STYLES),
    label: TEXT,
    visible: BOOLEAN,
  },
  inset: {
    basemap: TEXT,
    projection: choice(PROJECTION_NAMES),
    position: choice(INSET_CORNERS),
    size: numberIn(INSET_SIZE_RANGE, 'invalid-inset-size'),
    fit: TEXT,
    visible: BOOLEAN,
  },
  geometry: {
    topojson: TEXT,
    visible: BOOLEAN,
  },
  pattern: {
    type: choice(PATTERN_TYPES),
    color: COLOR,
    visible: BOOLEAN,
  },
}

function keysOf(kind: LayerKind): [LayerKind, ReadonlySet<string>] {
  const keys = Object.keys(LAYER_KEY_SPECS[kind])
  return [kind, new Set(keys)]
}

/** Property keys each layer block accepts. */
export const LAYER_KEYS = Object.fromEntries(LAYER_KINDS.map(keysOf)) as Record<LayerKind, ReadonlySet<string>>

/** Layers that mean nothing without a quoted target: `marker "Paris" { ... }`. */
export const LAYERS_NEEDING_TARGET: ReadonlySet<LayerKind> = new Set<LayerKind>(['marker', 'geometry', 'pattern'])
