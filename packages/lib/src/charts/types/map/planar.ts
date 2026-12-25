import type { LayerConfig } from '../../types'
import { isVisible, type MapConfig } from './config'

interface PlanarConfig {
  config: MapConfig
  /** One message per kind of thing left out. */
  notices: string[]
}

const COORDINATE_PLACEMENTS = ['lonlat', 'place']

function coordinateNeed({ kind, props }: LayerConfig): string | undefined {
  if (kind === 'marker') {
    return 'Markers need'
  }
  if (kind === 'inset') {
    return 'Insets need'
  }
  if (kind === 'path') {
    return 'Paths need'
  }
  if (kind === 'area' && props.geometry) {
    return 'Areas with a geometry need'
  }
  const isPlacedByCoordinates = COORDINATE_PLACEMENTS.includes(String(props.at))
  return kind === 'symbols' && isPlacedByCoordinates ? 'Symbols placed by coordinates need' : undefined
}

/** A planar basemap has no longitude or latitude, so what needs them is left out. */
export function toPlanarConfig(config: MapConfig): PlanarConfig {
  const shown = config.layers.filter(isVisible)
  const needs = shown.map(coordinateNeed)
  if (config.relief) {
    needs.push('Relief needs')
  }
  if (config.buildings) {
    needs.push('Buildings need')
  }
  if (config.view.tilt > 0) {
    needs.push('Tilt needs')
  }
  const uniqueNeeds = new Set(needs.filter(need => need !== undefined))
  const notices = [...uniqueNeeds].map(need => `${need} a geographic basemap`)
  const layers = config.layers.filter(layer => !coordinateNeed(layer))
  const view = { ...config.view, tilt: 0 }
  return { config: { ...config, view, layers, tiles: 'none', relief: false, buildings: false }, notices }
}
