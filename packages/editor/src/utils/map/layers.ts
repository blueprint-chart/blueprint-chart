import type { Component } from 'vue'
import type { LayerConfig } from '@blueprint-chart/lib'
import IPhMapPin from '~icons/ph/map-pin'
import IPhMapTrifold from '~icons/ph/map-trifold'
import IPhPath from '~icons/ph/path'
import IPhPictureInPicture from '~icons/ph/picture-in-picture'
import IPhPolygon from '~icons/ph/polygon'
import IPhShapes from '~icons/ph/shapes'

export type LayerProps = LayerConfig['props']

export interface LayerKindEntry {
  kind: string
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

const REGIONS: LayerKindEntry = { kind: 'regions', label: 'Regions', icon: IPhMapTrifold, isUnique: true }
const AREA: LayerKindEntry = { kind: 'area', label: 'Highlighted area', icon: IPhPolygon, isUnique: false }
const PATH: LayerKindEntry = { kind: 'path', label: 'Line', icon: IPhPath, isUnique: false }
const SYMBOLS: LayerKindEntry = { kind: 'symbols', label: 'Symbols', icon: IPhShapes, isUnique: true }
const MARKER: LayerKindEntry = { kind: 'marker', label: 'Marker', icon: IPhMapPin, isUnique: false }
const INSET: LayerKindEntry = { kind: 'inset', label: 'Inset', icon: IPhPictureInPicture, isUnique: true }

/** From back to front, whatever their order in the chart. */
const DRAWING_ORDER = [REGIONS, AREA, PATH, SYMBOLS, MARKER, INSET]

/** The layers the panel can add and edit. */
export const EDITABLE_KINDS = [REGIONS, SYMBOLS, AREA, PATH, INSET]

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

/** Also true for a number still being typed, such as "0.", and for no text at all. */
export function isNumberText(value: string | number): boolean {
  return /^(\d+\.?\d*|\.\d+)?$/.test(String(value))
}

/** Keeps the text of a number still being typed. */
export function toNumberProp(value: string | number, max: number): string | number {
  const number = Number(value)
  if (number > max) {
    return max
  }
  const isComplete = String(number) === String(value)
  return isComplete ? number : value
}
