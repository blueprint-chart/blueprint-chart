import { addLeftOff, geometryName, inlineBasemap, leftOffLabels, loadBasemap, MAP_RETRY_EVENT, matchRows, parse, quoteDslString, serializeTableData, suggestRegions, validateChart } from '@blueprint-chart/lib'
import type { Basemap, MatchKey, MatchResult, RegionSuggestion } from '@blueprint-chart/lib'
import { parseBpcData } from '@/composables/useDataParser'
import { readRenderSnapshot } from '@/composables/useChartPreview'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useDataTable } from '@/stores/dataTable'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { resolveDataString } from '@/utils/chart/chartRender'
import { findDataSourceSceneIndex, resolveScene } from '@/utils/scenes'

type MatchStatus = 'loading' | 'ready' | 'error'

class MissingGeometryError extends Error {
  override name = 'MissingGeometryError'

  constructor(readonly geometry: string) {
    super(`Geometry "${geometry}" is not defined`)
  }
}

/** The data on the map: the active scene's, with the transforms applied. */
function useMappedData() {
  return computed(() => {
    const snapshot = readRenderSnapshot()
    const scene = resolveScene(snapshot.scenes, snapshot.activeIndex)
    return resolveDataString(snapshot, scene)
  })
}

export function useLoadedBasemap() {
  const { basemap: basemapId } = useMapBasemap()
  const { layers, getLayer } = useMapLayers()
  const status = shallowRef<MatchStatus>('loading')
  const basemap = shallowRef<Basemap>()
  const retryCount = shallowRef(0)
  const topojson = computed(() => getLayer('geometry', geometryName(basemapId.value))?.props.topojson)

  async function load(id: string): Promise<Basemap> {
    const name = geometryName(id)
    if (name === undefined) {
      return loadBasemap(id)
    }
    const inline = inlineBasemap({ layers: layers.value }, name)
    if (!inline) {
      throw new MissingGeometryError(name)
    }
    return inline
  }

  useEventListener(document, MAP_RETRY_EVENT, () => {
    if (status.value === 'error') {
      retryCount.value += 1
    }
  })

  watch([basemapId, topojson, retryCount], async ([id], _previous, onCleanup) => {
    let isStale = false
    onCleanup(() => {
      isStale = true
    })
    status.value = 'loading'
    basemap.value = undefined
    const loaded = await load(id).catch(() => undefined)
    if (!isStale) {
      basemap.value = loaded
      status.value = loaded ? 'ready' : 'error'
    }
  }, { immediate: true })

  return { status, basemap }
}

/** Renames rows where their labels are written: in the scene that brings the data, or in the data table. */
function useRowLabels() {
  const { scenes, activeIndex, update: updateScene } = useScenes()
  const { _base } = useChartConfig()
  const dataTable = useDataTable()

  const sceneIndex = computed(() => findDataSourceSceneIndex(scenes.value, activeIndex.value))
  const source = computed(() => {
    const sceneData = scenes.value[sceneIndex.value]?.data
    return sceneData === undefined
      ? { columns: dataTable.columns.value, rows: dataTable.rows.value }
      : parseBpcData(sceneData)
  })

  /** A transform can make another column the label, or write a label that is in no column. */
  function labelColumn(label: string): number {
    const { columns, rows } = source.value
    return columns.findIndex((_, column) => rows.some(row => row[column] === label))
  }

  function canRename(label: string): boolean {
    return labelColumn(label) !== -1
  }

  function renameRow(label: string, regionName: string) {
    const { columns, rows } = source.value
    const column = labelColumn(label)
    if (column === -1) {
      return
    }
    const renameCell = (cell: string, index: number) => index === column && cell === label ? regionName : cell
    const renamed = rows.map(row => row.map(renameCell))
    if (sceneIndex.value !== -1) {
      updateScene(sceneIndex.value, { data: serializeTableData(columns, renamed) })
      return
    }
    dataTable.rows.value = renamed
    _base.data.value = dataTable.serialize()
  }

  return { canRename, renameRow }
}

export function useRegionMatch() {
  const { getLayer } = useMapLayers()
  const { status, basemap } = useLoadedBasemap()
  const { canRename, renameRow } = useRowLabels()
  const mappedData = useMappedData()
  const { currentOptions, setOption } = useChartTypeOptions()
  const leftOff = computed(() => currentOptions.value.leaveOff ?? '')

  // The renderer numbers repeated labels ("France (2)"). Here they must stay what the data says.
  const labels = computed(() => {
    const { rows } = parseBpcData(mappedData.value)
    const allLabels = rows.map(([label]) => label)
    const labelsOff = leftOffLabels(leftOff.value)
    return allLabels.filter(label => !labelsOff.includes(label))
  })

  const result = computed<MatchResult | undefined>(() => {
    if (!basemap.value) {
      return undefined
    }
    const data = { labels: labels.value, values: [] }
    return matchRows({ data, basemap: basemap.value }, getLayer('regions'))
  })
  const matchedCount = computed(() => result.value?.rows.filter(Boolean).length ?? 0)
  const availableKeys = computed<MatchKey[]>(() => basemap.value?.entry.keys ?? [])

  function suggestions(label: string): RegionSuggestion[] {
    if (!basemap.value || !result.value || !canRename(label)) {
      return []
    }
    return suggestRegions(label, basemap.value.features, result.value.key)
  }

  function leaveOff(label: string) {
    const labelsOff = addLeftOff(leftOff.value, label)
    setOption('leaveOff', labelsOff)
  }

  return { status, labels, result, matchedCount, availableKeys, suggestions, canRename, renameRow, leaveOff }
}

/** What validation says about the regions on the map, with these map properties. */
function useRegionsWarning(code: string, properties: () => string[] = () => []) {
  const { getLayer } = useMapLayers()
  const mappedData = useMappedData()
  const { currentOptions } = useChartTypeOptions()
  const valueColumn = computed(() => String(getLayer('regions')?.props.value ?? ''))

  return computed(() => {
    if (!mappedData.value || !getLayer('regions')) {
      return undefined
    }
    const regions = `regions {\nvalue = ${quoteDslString(valueColumn.value)}\n}`
    const leaveOff = quoteDslString(currentOptions.value.leaveOff ?? '')
    const settings = [`leaveOff = ${leaveOff}`, ...properties()].join('\n')
    const chart = parse(`chart map {\n${settings}\n${regions}\ndata {\n${mappedData.value}\n}\n}`)
    const { warnings } = validateChart(chart)
    return warnings.find(warning => warning.code === code)?.message
  })
}

/** What validation says when the regions on the map are colored by totals. */
export function useRawCountsWarning() {
  return useRegionsWarning('map-raw-counts')
}

/** The settings that decide the projection and how much of the world it shows. */
const PROJECTION_KEYS = ['basemap', 'projection', 'tiles', 'relief', 'fit', 'clip', 'crop', 'zoom'] as const

/** What validation says when the projection makes some regions look too large. */
export function useDistortionWarning() {
  const { currentOptions } = useChartTypeOptions()
  const { getLayer } = useMapLayers()
  const warning = useRegionsWarning('map-area-distortion', () => PROJECTION_KEYS.map((key) => {
    const value = String(currentOptions.value[key] ?? '')
    return `${key} = ${quoteDslString(value)}`
  }))
  const isHidden = computed(() => getLayer('regions')?.props.visible === 'false')
  return computed(() => isHidden.value ? undefined : warning.value)
}
