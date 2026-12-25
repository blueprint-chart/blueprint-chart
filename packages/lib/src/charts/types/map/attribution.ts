import type { FrameOptions } from '../../types'
import { findBasemapEntry, type Basemap } from './basemaps'
import { isPlacedByName, layersOf, type MapConfig } from './config'

const SOURCE_SEPARATOR = ' · '
const GAZETTEER_ATTRIBUTION = 'GeoNames'
const TILES_ATTRIBUTION = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap'

/**
 * Who to credit for the map itself, in order of use. A basemap that is not
 * loaded yet counts: the frame is drawn once, before the geometry arrives.
 */
export function mapAttribution(config: MapConfig, basemap: Basemap | undefined): string[] {
  const entry = basemap?.entry ?? findBasemapEntry(config.basemap)
  const credits = entry?.attribution ? [entry.attribution] : []
  if (entry?.planar) {
    return credits
  }
  if (config.tiles !== 'none') {
    credits.push(TILES_ATTRIBUTION)
  }
  if (layersOf(config, 'symbols').some(isPlacedByName)) {
    credits.push(GAZETTEER_ATTRIBUTION)
  }
  return credits
}

export function withAttribution(source: string | undefined, credits: string[]): string {
  const uniqueCredits = [...new Set(credits)]
  const mapCredit = uniqueCredits.length > 0 ? `Map: ${uniqueCredits.join(', ')}` : ''
  const parts = [source, mapCredit].filter(Boolean)
  return parts.join(SOURCE_SEPARATOR)
}

/** `null` stays `null`: it asks for no frame at all. */
export function creditFrame(frame: FrameOptions | null | undefined, config: MapConfig): FrameOptions | null {
  if (frame === null) {
    return null
  }
  const credits = mapAttribution(config, undefined)
  const mapCredit = withAttribution(undefined, credits)
  return { ...frame, mapCredit }
}
