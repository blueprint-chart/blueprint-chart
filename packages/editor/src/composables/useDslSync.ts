import type { DslApplyResult } from '@/dsl-lang/diagnostics'
import { parseChartState } from '@/utils/chart/chartState'
import { useChartConfig } from './useChartConfig'
import { useChartThemeStore } from './useChartTheme'
import { useChartTypeOptions } from './useChartTypeOptions'
import { useDataTransforms } from '@/stores/dataTransforms'
import { useMapLayers } from '@/stores/mapLayers'
import { deepEqual } from '@/stores/chartConfig'
import { generateSceneId, type SceneOverride } from '@/stores/scenes'
import { useDataTable } from './useDataTable'
import { parseBpcData } from './useDataParser'
import { useDslOutput } from './useDslOutput'
import { useScenes } from './useScenes'

function hasSameContent(a: SceneOverride, b: SceneOverride): boolean {
  return deepEqual({ ...a, id: '' }, { ...b, id: '' })
}

/** The current scenes as the code reads them, or none when their code has an error. */
function readScenesAsCode(): SceneOverride[] {
  const scope = effectScope()
  try {
    const output = scope.run(useDslOutput)!
    const dsl = output.generateDsl()
    return parseChartState(dsl).scenes
  }
  catch {
    return []
  }
  finally {
    scope.stop()
  }
}

/** Undo finds a scene by its id, so a scene that could be another one gets a new id. */
function matchSceneIds(ids: string[], previous: SceneOverride[], next: SceneOverride[]): string[] {
  const isLonger = previous.length > 0 && previous.length < next.length
  const isAppended = isLonger && previous.every((scene, index) => hasSameContent(scene, next[index]))
  if (isAppended) {
    return next.map((_, index) => ids[index] ?? generateSceneId())
  }
  return next.map((scene) => {
    const twins = next.filter(other => hasSameContent(scene, other))
    const matches = ids.filter((_, index) => previous[index] && hasSameContent(scene, previous[index]))
    const isCertain = twins.length === 1 && matches.length === 1
    return isCertain ? matches[0] : generateSceneId()
  })
}

export function useDslSync() {
  const config = useChartConfig()
  const themeStore = useChartThemeStore()
  const chartTheme = storeToRefs(themeStore).chartTheme
  const { store, ensureDefaults } = useChartTypeOptions()
  const transforms = useDataTransforms()
  const mapLayers = useMapLayers()
  const scenesComposable = useScenes()

  function applyDsl(dslString: string): DslApplyResult {
    try {
      const state = parseChartState(dslString)

      // Reuse existing scene ids by position so re-parsing the same DSL keeps
      // stable identities (a random id per parse churned references on every
      // keystroke). When a scene was added or removed, a position can hold
      // another scene, so they are matched by content. Read before the writes
      // below, which can change the layers of the scenes.
      const previousIds = scenesComposable.scenes.value.map(({ id }) => id)
      const isFirstParse = previousIds.length === 0
      const isSameCount = previousIds.length === state.scenes.length
      const sceneIds = isFirstParse || isSameCount
        ? previousIds
        : matchSceneIds(previousIds, readScenesAsCode(), state.scenes)

      // Bypass scene-aware refs: all writes go to base state
      scenesComposable.setActive(-1)

      config.chartType.value = state.chartType
      config.title.value = state.title
      config.description.value = state.description
      config.altText.value = state.altText
      config.byline.value = state.byline
      config.note.value = state.note
      config.source.value = state.source
      config.sourceUrl.value = state.sourceUrl
      chartTheme.value = state.chartTheme
      config.layout.value = state.layout
      config.sort.value = state.sort
      config.data.value = state.data

      // Populate data table with parsed BPC data so scene transforms can reference columns
      if (state.data) {
        const dataTable = useDataTable()
        const parsed = parseBpcData(state.data)
        dataTable.loadParsed(parsed)
        dataTable.rawInput.value = state.data
        dataTable.sourceFormat.value = 'bpc'
      }

      store[state.chartType] = state.optionOverrides
      // Populate any defaults not present in the DSL so that baseOptions/currentOptions
      // computeds remain pure readers — no side-effects inside a computed getter.
      ensureDefaults(state.chartType)

      config.colorizes.value = state.colorizes
      config.highlights.value = state.highlights
      config.areaFills.value = state.areaFills
      mapLayers.reset(state.layers)
      mapLayers.forgetKeptLayers()
      config.overlays.value = state.overlays
      config.annotations.value = state.annotations
      config.seriesOverrides.value = state.seriesOverrides

      transforms.reset()
      for (const t of state.transforms) {
        transforms.addStep(t.type, t.config)
      }

      if (state.scenes.length) {
        const scenes = state.scenes.map((scene, i) => ({ ...scene, id: sceneIds[i] ?? scene.id }))
        scenesComposable.hydrate({ scenes, activeIndex: -1 })
      }
      else {
        scenesComposable.reset()
      }

      return { success: true }
    }
    catch (err) {
      const loc = (err && typeof err === 'object' && 'location' in err)
        ? (err as { location?: { start?: { line: number, column: number } } }).location?.start
        : undefined
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
        location: loc ? { line: loc.line, column: loc.column } : undefined,
      }
    }
  }

  return { applyDsl }
}
