import type { FrameOptions } from '../../types'
import { mapSources } from './asset-store'
import { findBasemapEntry, type Basemap } from './basemaps'
import { isPlacedByName, layersOf, readInsetConfig, type MapConfig } from './config'

const SOURCE_SEPARATOR = ' · '
const GAZETTEER_ATTRIBUTION = 'GeoNames'

/** An inset on a planar basemap is not drawn. */
function insetCredits(config: MapConfig): string[] {
  const inset = readInsetConfig(config)
  const entry = inset && findBasemapEntry(inset.basemap)
  return entry?.attribution && !entry.planar ? [entry.attribution] : []
}

/**
 * Who to credit for the map itself, in order of use. A basemap that is not
 * loaded yet counts: the frame is drawn once, before the geometry arrives.
 */
export function mapAttribution(config: MapConfig, basemap: Basemap | undefined): string[] {
  const entry = basemap?.entry ?? findBasemapEntry(config.basemap)
  const mainCredits = entry?.attribution ? [entry.attribution] : []
  if (entry?.planar) {
    return mainCredits
  }
  const credits = [...mainCredits, ...insetCredits(config)]
  if (config.tiles !== 'none') {
    credits.push(mapSources().tileAttribution)
  }
  if (config.relief && config.projection === 'mercator') {
    credits.push(mapSources().reliefAttribution)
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

export function mapCreditOf(config: MapConfig, basemap?: Basemap): string {
  const credits = mapAttribution(config, basemap)
  return withAttribution(undefined, credits)
}

/** `null` stays `null`: it asks for no frame at all. */
export function creditFrame(frame: FrameOptions | null | undefined, config: MapConfig): FrameOptions | null {
  if (frame === null) {
    return null
  }
  const mapCredit = mapCreditOf(config)
  return { ...frame, mapCredit }
}
