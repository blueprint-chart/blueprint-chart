import { useChartConfig, type ChartConfig, layoutDefaults } from '@/stores/chartConfig'
import { useChartTypeOptions, type ChartTypeOptions } from '@/stores/chartTypeOptions'
import { useChartSession } from '@/stores/chartSession'
import { useDataTable } from '@/stores/dataTable'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { parseBpcData } from '@blueprint-chart/lib'
import type { LayerConfig } from '@blueprint-chart/lib'

export interface StateSnapshot {
  config: ChartConfig
  layers: LayerConfig[]
  /** By scene id. An edit of the chart layers also changes them. */
  sceneLayers: Record<string, LayerConfig[]>
  typeOptions: Record<string, Partial<ChartTypeOptions>>
}

const MAX_HISTORY = 100

interface SessionHistory {
  undoStack: string[]
  redoStack: string[]
  currentState: string
}

export const useChartHistoryStore = defineStore('chartHistory', () => {
  const historyMap = new Map<string, SessionHistory>()
  const canUndo = shallowRef(false)
  const canRedo = shallowRef(false)
  let activeSessionId = ''
  let isRestoring = false
  let initialized = false

  function getHistory(id: string): SessionHistory {
    let h = historyMap.get(id)
    if (!h) {
      h = { undoStack: [], redoStack: [], currentState: '' }
      historyMap.set(id, h)
    }
    return h
  }

  function takeSnapshot(config: ChartConfig, layers: LayerConfig[], sceneLayers: Record<string, LayerConfig[]>, store: Record<string, Partial<ChartTypeOptions>>): string {
    const snapshot: StateSnapshot = {
      config: {
        chartType: config.chartType,
        title: config.title,
        description: config.description,
        altText: config.altText,
        byline: config.byline,
        note: config.note,
        source: config.source,
        sourceUrl: config.sourceUrl,
        sort: config.sort,
        data: config.data,
        selectedColumn: config.selectedColumn,
        colorizes: JSON.parse(JSON.stringify(config.colorizes)),
        highlights: JSON.parse(JSON.stringify(config.highlights)),
        areaFills: JSON.parse(JSON.stringify(config.areaFills)),
        overlays: JSON.parse(JSON.stringify(config.overlays)),
        annotations: JSON.parse(JSON.stringify(config.annotations)),
        seriesOverrides: JSON.parse(JSON.stringify(config.seriesOverrides ?? [])),
        layout: JSON.parse(JSON.stringify(config.layout ?? layoutDefaults)),
      },
      layers,
      sceneLayers,
      typeOptions: JSON.parse(JSON.stringify(store)),
    }
    return JSON.stringify(snapshot)
  }

  function updateFlags() {
    const h = historyMap.get(activeSessionId)
    canUndo.value = h ? h.undoStack.length > 0 : false
    canRedo.value = h ? h.redoStack.length > 0 : false
  }

  function pushState(state: string) {
    const h = getHistory(activeSessionId)
    if (state === h.currentState) {
      return
    }
    h.undoStack.push(h.currentState)
    if (h.undoStack.length > MAX_HISTORY) {
      h.undoStack.shift()
    }
    h.redoStack.length = 0
    h.currentState = state
    updateFlags()
  }

  function init() {
    const chartConfig = useChartConfig()
    const { store, hydrate: hydrateOptions } = useChartTypeOptions()
    const { sessionId } = useChartSession()
    const { playing, activeIndex, scenes, update: updateScene } = useScenes()
    const { layers, reset: resetLayers } = useMapLayers()
    const dataTable = useDataTable()

    const sceneLayers = computed(() => {
      const changed = scenes.value.filter(scene => scene.layers?.length)
      return Object.fromEntries(changed.map(scene => [scene.id, scene.layers!]))
    })

    function currentSnap(): string {
      return takeSnapshot({
        chartType: chartConfig.chartType.value,
        title: chartConfig.title.value,
        description: chartConfig.description.value,
        altText: chartConfig.altText.value,
        byline: chartConfig.byline.value,
        note: chartConfig.note.value,
        source: chartConfig.source.value,
        sourceUrl: chartConfig.sourceUrl.value,
        sort: chartConfig.sort.value,
        data: chartConfig.data.value,
        selectedColumn: chartConfig.selectedColumn.value,
        colorizes: chartConfig.colorizes.value,
        highlights: chartConfig.highlights.value,
        areaFills: chartConfig.areaFills.value,
        overlays: chartConfig.overlays.value,
        annotations: chartConfig.annotations.value,
        seriesOverrides: chartConfig.seriesOverrides.value,
        layout: chartConfig.layout.value,
      }, layers.value, sceneLayers.value, store)
    }

    if (!initialized) {
      initialized = true

      // Use a detached effectScope so watchers survive component unmounts.
      // Without this, Vue stops the watchers when the first component that
      // calls useChartHistory() is destroyed, and the `initialized` guard
      // prevents them from being recreated on the next mount.
      const scope = effectScope(true)
      scope.run(() => {
        // Switch history when session changes.
        // flush: 'sync' ensures this fires immediately when sessionId changes,
        // BEFORE the config watcher can fire. This prevents chart B's hydrated
        // data from being pushed into chart A's history when loading a new chart
        // (useChartSession.load() hydrates config before setting sessionId).
        watch(sessionId, (newId) => {
          isRestoring = true
          activeSessionId = newId
          if (newId) {
            const h = getHistory(newId)
            if (!h.currentState) {
              h.currentState = currentSnap()
            }
          }
          updateFlags()
          nextTick(() => {
            isRestoring = false
          })
        }, { immediate: true, flush: 'sync' })

        watch(
          [
            chartConfig.chartType, chartConfig.title, chartConfig.description, chartConfig.altText,
            chartConfig.byline, chartConfig.note, chartConfig.source, chartConfig.sourceUrl,
            chartConfig.sort, chartConfig.data, chartConfig.selectedColumn,
            chartConfig.colorizes, chartConfig.highlights, chartConfig.areaFills, chartConfig.overlays, chartConfig.annotations,
            chartConfig.layout,
            layers,
            () => JSON.stringify(sceneLayers.value),
            () => JSON.stringify(store),
            activeIndex,
          ],
          (sources, previousSources) => {
            if (isRestoring || !activeSessionId) {
              return
            }
            // A playback frame is not an edit, but the next edit must undo to the frame on screen.
            const sceneChanged = sources.at(-1) !== previousSources.at(-1)
            if (playing.value && sceneChanged) {
              getHistory(activeSessionId).currentState = currentSnap()
              return
            }
            pushState(currentSnap())
          },
          { deep: true },
        )
      })
    }

    /**
     * The data step and the transforms read the table, so an undone rename must leave it too.
     * A snapshot does not say whether its data came from a scene, so any scene with data rules it out.
     */
    function restoreRows(data: string) {
      const { columns, rows } = parseBpcData(data)
      const isSameTable = columns.length === dataTable.columns.value.length
      const isBaseData = scenes.value.every(scene => scene.data === undefined)
      if (isSameTable && isBaseData && data !== dataTable.serialize()) {
        dataTable.rows.value = rows
      }
    }

    function restoreSceneLayers(saved: Record<string, LayerConfig[]>) {
      scenes.value.forEach(({ id, layers: own }, index) => {
        if (saved[id] || own) {
          updateScene(index, { layers: saved[id] })
        }
      })
    }

    function restoreSnapshot(json: string) {
      isRestoring = true
      const state: StateSnapshot = JSON.parse(json)
      chartConfig.hydrate(state.config)
      restoreRows(state.config.data)
      resetLayers(state.layers)
      restoreSceneLayers(state.sceneLayers)
      hydrateOptions(state.typeOptions)
      nextTick(() => {
        isRestoring = false
      })
    }

    function undo() {
      const h = historyMap.get(activeSessionId)
      if (!h || h.undoStack.length === 0) {
        return
      }
      h.redoStack.push(h.currentState)
      h.currentState = h.undoStack.pop()!
      updateFlags()
      restoreSnapshot(h.currentState)
    }

    function redo() {
      const h = historyMap.get(activeSessionId)
      if (!h || h.redoStack.length === 0) {
        return
      }
      h.undoStack.push(h.currentState)
      h.currentState = h.redoStack.pop()!
      updateFlags()
      restoreSnapshot(h.currentState)
    }

    return { undo, redo }
  }

  return {
    canUndo: computed(() => canUndo.value),
    canRedo: computed(() => canRedo.value),
    init,
  }
})

export function useChartHistory() {
  const store = useChartHistoryStore()
  const { canUndo, canRedo } = storeToRefs(store)
  const { undo, redo } = store.init()
  return {
    canUndo,
    canRedo,
    undo,
    redo,
  }
}
