import { useChartConfig, type ChartConfig, deepEqual, layoutDefaults } from '@/stores/chartConfig'
import { useChartTypeOptions, type ChartTypeOptions } from '@/stores/chartTypeOptions'
import { useChartSession } from '@/stores/chartSession'
import { useDataTable } from '@/stores/dataTable'
import { useDataTransforms } from '@/stores/dataTransforms'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes, type SceneOverride } from '@/stores/scenes'
import { useUnparsedCode } from '@/stores/unparsedCode'
import { findEditedField } from '@/utils/editedField'
import { parseBpcData, resolveChartTypeOptions, serializeTableData } from '@blueprint-chart/lib'
import type { LayerConfig, TransformStep } from '@blueprint-chart/lib'

/** The transforms of a scene stay out: the data step writes them when it leaves the scene. */
type SceneEdits = Omit<SceneOverride, 'id' | 'transforms'>

export interface StateSnapshot {
  /** The chart without its scenes, whatever scene is active. */
  config: ChartConfig
  layers: LayerConfig[]
  transforms: TransformStep[]
  /** By scene id. */
  scenes: Record<string, SceneEdits>
  typeOptions: Record<string, Partial<ChartTypeOptions>>
}

const MAX_HISTORY = 100
const TYPING_PAUSE_MS = 1000

interface SessionHistory {
  undoStack: string[]
  redoStack: string[]
  currentState: string
}

/** The options in effect, whether a default is written out or not. The code never holds the empty ones. */
function effectiveOptions(type: string, options: Partial<ChartTypeOptions> = {}): Record<string, unknown> {
  const resolved = resolveChartTypeOptions(type, options)
  const entries = Object.entries(resolved).filter(([, value]) => String(value) !== '')
  return Object.fromEntries(entries)
}

function isSameChart(json: string, otherJson: string): boolean {
  if (json === otherJson) {
    return true
  }
  if (!json || !otherJson) {
    return false
  }
  const { typeOptions, ...chart }: StateSnapshot = JSON.parse(json)
  const { typeOptions: otherTypeOptions, ...otherChart }: StateSnapshot = JSON.parse(otherJson)
  const types = Object.keys({ ...typeOptions, ...otherTypeOptions })
  return deepEqual(chart, otherChart) && types.every((type) => {
    const options = effectiveOptions(type, typeOptions[type])
    const otherOptions = effectiveOptions(type, otherTypeOptions[type])
    return deepEqual(options, otherOptions)
  })
}

export const useChartHistoryStore = defineStore('chartHistory', () => {
  const historyMap = new Map<string, SessionHistory>()
  const canUndo = shallowRef(false)
  const canRedo = shallowRef(false)
  let activeSessionId = ''
  let lastEdit: { path: string, at: number } | undefined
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

  function takeSnapshot(config: ChartConfig, layers: LayerConfig[], transforms: TransformStep[], scenes: Record<string, SceneEdits>, store: Record<string, Partial<ChartTypeOptions>>): string {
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
      transforms,
      scenes,
      typeOptions: JSON.parse(JSON.stringify(store)),
    }
    return JSON.stringify(snapshot)
  }

  function updateFlags() {
    const h = historyMap.get(activeSessionId)
    canUndo.value = h ? h.undoStack.length > 0 : false
    canRedo.value = h ? h.redoStack.length > 0 : false
  }

  /** Letters typed or deleted one after the other in the same field are a single step. */
  function continuesTyping(state: string, previousState: string): boolean {
    const field = findEditedField(JSON.parse(previousState), JSON.parse(state))
    const previousEdit = lastEdit
    const now = Date.now()
    lastEdit = field && { path: field.path, at: now }
    if (!field?.isLetter || field.path !== previousEdit?.path) {
      return false
    }
    return now - previousEdit.at < TYPING_PAUSE_MS
  }

  function pushState(state: string) {
    const h = getHistory(activeSessionId)
    if (isSameChart(state, h.currentState)) {
      h.currentState = state
      return
    }
    if (!continuesTyping(state, h.currentState)) {
      h.undoStack.push(h.currentState)
    }
    else if (isSameChart(state, h.undoStack.at(-1) ?? '')) {
      h.undoStack.pop()
      lastEdit = undefined
    }
    if (h.undoStack.length > MAX_HISTORY) {
      h.undoStack.shift()
    }
    h.redoStack.length = 0
    h.currentState = state
    updateFlags()
  }

  /** Adding or removing a scene is not a step: every state takes the scenes there are now, and drops out if it then repeats the next one. */
  function followScenes(current: Record<string, SceneEdits>, keepsIds = true) {
    const h = getHistory(activeSessionId)
    lastEdit = undefined

    function follow(json: string): string {
      const state: StateSnapshot = JSON.parse(json)
      const saved = keepsIds ? state.scenes : {}
      const entries = Object.entries(current).map(([id, edits]) => [id, saved[id] ?? edits])
      const scenes = Object.fromEntries(entries)
      return JSON.stringify({ ...state, scenes })
    }

    function followAll(stack: string[]): string[] {
      const states = stack.map(follow)
      return states.filter((state, index) => !isSameChart(state, states[index + 1] ?? h.currentState))
    }

    h.currentState = follow(h.currentState)
    h.undoStack = followAll(h.undoStack)
    h.redoStack = followAll(h.redoStack)
    updateFlags()
  }

  function init() {
    const { _base: base, hydrate: hydrateConfig } = useChartConfig()
    const { store, hydrate: hydrateOptions } = useChartTypeOptions()
    const { sessionId } = useChartSession()
    const { playing, activeIndex, scenes } = useScenes()
    const { layers, reset: resetLayers } = useMapLayers()
    const dataTable = useDataTable()
    const { chartSteps, restoreChartSteps } = useDataTransforms()
    const { unparsedCode } = useUnparsedCode()

    const sceneEdits = computed<Record<string, SceneEdits>>(() => {
      const entries = scenes.value.map(({ id, transforms: _transforms, ...edits }) => [id, edits])
      return Object.fromEntries(entries)
    })
    const sceneIds = computed(() => Object.keys(sceneEdits.value).join())

    function currentSnap(): string {
      return takeSnapshot({
        chartType: base.chartType.value,
        title: base.title.value,
        description: base.description.value,
        altText: base.altText.value,
        byline: base.byline.value,
        note: base.note.value,
        source: base.source.value,
        sourceUrl: base.sourceUrl.value,
        sort: base.sort.value,
        data: base.data.value,
        selectedColumn: base.selectedColumn.value,
        colorizes: base.colorizes.value,
        highlights: base.highlights.value,
        areaFills: base.areaFills.value,
        overlays: base.overlays.value,
        annotations: base.annotations.value,
        seriesOverrides: base.seriesOverrides.value,
        layout: base.layout.value,
      }, layers.value, chartSteps.value, sceneEdits.value, store)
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
          lastEdit = undefined
          activeSessionId = newId
          if (newId) {
            const h = getHistory(newId)
            if (!h.currentState) {
              h.currentState = currentSnap()
            }
            // Opening a chart numbers its scenes again, so the same id can be another scene.
            const state: StateSnapshot = JSON.parse(h.currentState)
            const savedIds = Object.keys(state.scenes).join()
            if (savedIds !== sceneIds.value) {
              followScenes(sceneEdits.value, false)
            }
          }
          updateFlags()
          nextTick(() => {
            isRestoring = false
          })
        }, { immediate: true, flush: 'sync' })

        watch(
          [
            base.chartType, base.title, base.description, base.altText,
            base.byline, base.note, base.source, base.sourceUrl,
            base.sort, base.data, base.selectedColumn,
            base.colorizes, base.highlights, base.areaFills, base.overlays, base.annotations,
            base.layout,
            layers,
            chartSteps,
            () => JSON.stringify(sceneEdits.value),
            () => JSON.stringify(store),
            sceneIds,
            activeIndex,
          ],
          (sources, previousSources) => {
            if (isRestoring || !activeSessionId) {
              return
            }
            if (sources.at(-2) !== previousSources.at(-2)) {
              followScenes(sceneEdits.value)
            }
            // A playback frame is not an edit, but it can copy options into a scene of another type.
            const sceneChanged = sources.at(-1) !== previousSources.at(-1)
            if (playing.value && sceneChanged) {
              getHistory(activeSessionId).currentState = currentSnap()
              return
            }
            pushState(currentSnap())
          },
          { deep: true },
        )

        // The stores are empty until the code parses, and that is not a state to go back to.
        watch([unparsedCode, sessionId], ([code, id], [previousCode, previousId]) => {
          const isFixed = code === null && previousCode !== null
          if (!isFixed || !id || id !== previousId) {
            return
          }
          historyMap.set(id, { undoStack: [], redoStack: [], currentState: currentSnap() })
          lastEdit = undefined
          updateFlags()
        })
      })
    }

    /** The data step and the transforms read the table, so an undone rename must leave it too. */
    function restoreRows(data: string) {
      const isTableEmpty = dataTable.rows.value.length === 0
      if (!data || isTableEmpty) {
        dataTable.loadBpc(data)
        return
      }
      if (data === dataTable.serialize()) {
        return
      }
      const { columns, rows } = parseBpcData(data)
      const hasSameColumns = serializeTableData(columns, rows) === serializeTableData(dataTable.columns.value, rows)
      if (hasSameColumns) {
        dataTable.rows.value = rows
      }
      else {
        dataTable.loadBpc(data)
      }
    }

    function restoreScenes(saved: Record<string, SceneEdits>) {
      scenes.value = scenes.value.map((scene) => {
        const { id, transforms } = scene
        const edits = saved[id]
        if (!edits) {
          return scene
        }
        return transforms ? { id, ...edits, transforms } : { id, ...edits }
      })
    }

    function restoreSnapshot(json: string) {
      isRestoring = true
      lastEdit = undefined
      const state: StateSnapshot = JSON.parse(json)
      hydrateConfig(state.config)
      restoreRows(state.config.data)
      restoreChartSteps(state.transforms)
      resetLayers(state.layers)
      restoreScenes(state.scenes)
      hydrateOptions(state.typeOptions)
      // Changing the type of the active scene copies options into it.
      restoreScenes(state.scenes)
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
