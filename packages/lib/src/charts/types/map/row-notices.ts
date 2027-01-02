import type { ChartData, ChartOptions } from '../../types'
import { geometryName, loadBasemap, peekMapBasemap } from './basemaps'
import { isPlacedByName, layersOf, readMapConfig, type MapConfig } from './config'
import { loadGazetteer } from './gazetteer'
import { withoutLeftOff } from './left-off'
import { toPlanarConfig } from './planar'
import { regionRowNotices, type RegionSource } from './regions'
import { symbolRowNotices } from './symbols'

/** A file that fails to load is no error here: the map has its own message for it. */
async function loadPlaces(config: MapConfig): Promise<void> {
  const isHosted = geometryName(config.basemap) === undefined
  const isNamingPlaces = layersOf(config, 'symbols').some(isPlacedByName)
  await Promise.allSettled([
    isHosted && loadBasemap(config.basemap),
    isNamingPlaces && loadGazetteer(),
  ])
}

/** What a map says about the data rows it leaves out, even when `rowNotice` hides it from readers. */
export async function loadRowNotices(data: ChartData, options: ChartOptions): Promise<string[]> {
  const authoredConfig = readMapConfig(options)
  await loadPlaces(authoredConfig)
  const state = peekMapBasemap(authoredConfig)
  if (state.status !== 'ready') {
    return []
  }
  const basemap = state.value
  const config = basemap.entry.planar ? toPlanarConfig(authoredConfig).config : authoredConfig
  const mappedData = withoutLeftOff(data, options.leaveOff)
  const source: RegionSource = { data: mappedData, options, config, basemap }
  const [regionsLayer] = layersOf(config, 'regions')
  const regionNotices = regionsLayer ? regionRowNotices(source, regionsLayer) : []
  const symbolNotices = layersOf(config, 'symbols').flatMap(layer => symbolRowNotices(source, layer))
  return [...new Set([...regionNotices, ...symbolNotices])]
}
