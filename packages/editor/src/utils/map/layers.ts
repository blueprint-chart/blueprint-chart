import type { Component } from 'vue'
import { LAYER_KINDS, type LayerConfig, type LayerKind } from '@blueprint-chart/lib'
import IPhMapPin from '~icons/ph/map-pin'
import IPhMapTrifold from '~icons/ph/map-trifold'
import IPhPath from '~icons/ph/path'
import IPhPictureInPicture from '~icons/ph/picture-in-picture'
import IPhPolygon from '~icons/ph/polygon'
import IPhShapes from '~icons/ph/shapes'

export type LayerProps = LayerConfig['props']

/** The other kinds draw nothing by themselves. */
export type ListedKind = Exclude<LayerKind, 'geometry' | 'pattern'>

export interface LayerKindEntry {
  kind: ListedKind
  label: string
  icon: Component
  /** The map draws a single layer of this kind. */
  isUnique: boolean
}

export interface ListedLayer extends LayerKindEntry {
  /** Position in the layers of the chart. */
  index: number
  name: string
  isVisible: boolean
}

/** From back to front, whatever their order in the chart. */
const ENTRIES: Record<ListedKind, LayerKindEntry> = {
  regions: { kind: 'regions', label: 'Regions', icon: IPhMapTrifold, isUnique: true },
  area: { kind: 'area', label: 'Highlighted area', icon: IPhPolygon, isUnique: false },
  path: { kind: 'path', label: 'Line', icon: IPhPath, isUnique: false },
  symbols: { kind: 'symbols', label: 'Symbols', icon: IPhShapes, isUnique: true },
  marker: { kind: 'marker', label: 'Marker', icon: IPhMapPin, isUnique: false },
  inset: { kind: 'inset', label: 'Inset', icon: IPhPictureInPicture, isUnique: true },
}

const DRAWING_ORDER = Object.values(ENTRIES)

function isAddable(kind: LayerKind): kind is ListedKind {
  return kind in ENTRIES && kind !== 'marker'
}

/** The layers the panel can add and edit. Markers have a section of their own. */
export const EDITABLE_KINDS = LAYER_KINDS.filter(isAddable).map(kind => ENTRIES[kind])

export function isEditable({ kind }: ListedLayer): boolean {
  return EDITABLE_KINDS.some(entry => entry.kind === kind)
}

function layerName({ target, props }: LayerConfig, label: string): string {
  const detail = target || props.label || props.geometry
  return detail ? `${label}: ${detail}` : label
}

/** Leaves out the blocks that draw nothing by themselves, such as an uploaded geometry. */
export function listLayers(layers: LayerConfig[]): ListedLayer[] {
  return DRAWING_ORDER.flatMap(entry => layers.flatMap((layer, index) => {
    if (layer.kind !== entry.kind) {
      return []
    }
    const name = layerName(layer, entry.label)
    const isVisible = layer.props.visible !== 'false'
    return [{ ...entry, index, name, isVisible }]
  }))
}

export function uniqueName(name: string, taken: (string | undefined)[], separator = '-'): string {
  let candidate = name
  for (let suffix = 2; taken.includes(candidate); suffix++) {
    candidate = `${name}${separator}${suffix}`
  }
  return candidate
}

/** An empty value goes back to the default, so its key is left out. */
export function withProp(props: LayerProps, key: string, value: string | number | undefined): LayerProps {
  const next = { ...props }
  if (value === undefined || value === '') {
    delete next[key]
  }
  else {
    next[key] = value
  }
  return next
}

/** Symbols can only be labelled by name. */
const SYMBOL_LABELS = new Map<unknown, string>([['both', 'name'], ['value', 'none']])

/** What symbols can keep from regions: the column, and the settings both kinds share. */
export function toSymbolsProps({ value, key, labels, legendTitle, numberFormat, visible }: LayerProps): LayerProps {
  const symbolLabels = SYMBOL_LABELS.get(labels) ?? labels
  const props = { size: value, key, labels: symbolLabels, legendTitle, numberFormat, visible }
  const written = Object.entries(props).filter(([, prop]) => prop !== undefined)
  return Object.fromEntries(written)
}

/** Also true for a number still being typed, such as "0.", and for no text at all. */
export function isNumberText(value: string | number, min = 0): boolean {
  const isWritten = /^(\d+\.?\d*|\.\d+)?$/.test(String(value))
  return value === '' || (isWritten && Number(value) >= min)
}

/** An emptied box stands for the default. */
export function toNumberProp(value: string | number, max: number): string | number {
  return value === '' ? '' : Math.min(Number(value), max)
}
