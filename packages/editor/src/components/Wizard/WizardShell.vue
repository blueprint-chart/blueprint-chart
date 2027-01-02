<script setup lang="ts">
import type { Component } from 'vue'
import { useWizard } from '@/stores/wizard'
import { useDataTable } from '@/stores/dataTable'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartSession } from '@/stores/chartSession'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useDataTransforms } from '@/stores/dataTransforms'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { useUnparsedCode } from '@/stores/unparsedCode'
import { resolveScene, findDataSourceSceneIndex } from '@/utils/scenes'
import { BBadge } from 'bootstrap-vue-next'
import { MAP_RETRY_EVENT } from '@blueprint-chart/lib'
import { NavigationStepperTabs, SceneList, LayoutBottomDrawer, useBreakpoint } from '@blueprint-chart/ui'
import LayoutNarrowDock from '@/components/Layout/LayoutNarrowDock.vue'
import { sceneTimelineKey } from '@/composables/sceneTimelineContext'
import { useEditorPanel } from '@/stores/editorPanel'
import { useExportPanel } from '@/stores/exportPanel'
import IconPhTable from '~icons/ph/table'
import IconPhChartBar from '~icons/ph/chart-bar'
import IconPhExport from '~icons/ph/export'
import LayoutPageHeader from '@/components/Layout/LayoutPageHeader.vue'
import LayoutBreadcrumb from '@/components/Layout/LayoutBreadcrumb.vue'
import { chartTypeForColumns } from '@/utils/wizardChartType'
import { accountsEnabled } from '@/config/runtimeConfig'
import { useCloudCharts } from '@/stores/cloudCharts'
import { useAccount } from '@/stores/account'

const { currentStep, currentIndex, steps, registerCreateSession } = useWizard()
const dataTable = useDataTable()
const config = useChartConfig()
const { sessionId, createSession, lastSavedAt, deletedElsewhere } = useChartSession()
if (accountsEnabled()) {
  useCloudSyncBinding()
}
const { markCloudBacked } = useCloudCharts()
const { isSignedIn } = useAccount()
const scenesComposable = useScenes()
const { scenes, activeIndex, activeScene, playing, stopPlayback } = scenesComposable
const { play } = useScenePlayback()
const isSceneMode = computed(() => activeScene.value !== null)
const { baseOptions } = useChartTypeOptions()
const { layers: mapLayers } = useMapLayers()
const transforms = useDataTransforms()
const { chartTheme } = useChartTheme()
const { unparsedCode } = useUnparsedCode()
const hasUnparsedCode = computed(() => unparsedCode.value !== null)

const savedAtDate = computed<Date | ''>(() => lastSavedAt.value ? new Date(lastSavedAt.value) : '')
const savedAgo = useTimeAgo(savedAtDate)
const savedLabel = computed(() => savedAtDate.value ? `saved ${savedAgo.value}` : null)
const { isNarrow: isSavedCompact } = useBreakpoint('lg')
const { isNarrow: isStepperStacked } = useBreakpoint('md')
const { isNarrow } = useBreakpoint() // defaults to 'md' — matches the panel store
const editorPanel = useEditorPanel()
const { dataView, resolvedCanvasMode } = editorPanel
const exportPanel = useExportPanel()
const scenesSheetOpen = ref(false)

const panelLabel = computed(() => {
  switch (currentStep.value.key) {
    case 'data': return 'Data panel'
    case 'edit': return 'Edit panel'
    case 'export': return 'Export panel'
    default: return 'Open panel'
  }
})

const panelIcon = computed(() => {
  switch (currentStep.value.key) {
    case 'data': return IconPhTable
    case 'edit': return IconPhChartBar
    case 'export': return IconPhExport
    default: return IconPhChartBar
  }
})

const panelDisabled = computed(() => {
  // Options have no effect on code that does not parse.
  if (hasUnparsedCode.value) {
    return true
  }
  // Data step exposes no panel until rows are parsed. Edit and Export are
  // already gated by `disabledSteps`, so reaching them implies their panels
  // are usable.
  return currentStep.value.key === 'data' && dataTable.rows.value.length === 0
})

function onOpenPanel() {
  if (panelDisabled.value) {
    return
  }
  if (currentStep.value.key === 'data') {
    let tab = editorPanel.lastNarrowDataTab.value
    // The "parsing" tab is hidden in scene-override mode; fall back to
    // "column" rather than re-opening a tab the user can't navigate away
    // from inside the drawer.
    if (isSceneMode.value && tab === 'parsing') {
      tab = 'column'
    }
    editorPanel.openDataPanel(tab)
  }
  else if (currentStep.value.key === 'edit') {
    editorPanel.selectTab(editorPanel.lastNarrowEditTab.value)
  }
  else if (currentStep.value.key === 'export') {
    exportPanel.setExportTab(exportPanel.lastNarrowExportTab.value)
  }
}

function onExpandTimeline() {
  scenesSheetOpen.value = true
}

function onTimelineSelectFromSheet(index: number) {
  onTimelineSelect(index)
  scenesSheetOpen.value = false
}

const stepIcons: Record<string, Component> = {
  data: IconPhTable,
  edit: IconPhChartBar,
  export: IconPhExport,
}

const stepLabels = steps.map(s => ({ label: s.label, key: s.key, icon: stepIcons[s.key] }))

const disabledSteps = useDisabledSteps()

function addScene() {
  scenesComposable.add()
  scenesComposable.setActive(scenes.value.length - 1)
}

const sceneThumbnails = ref<(string | null)[]>([])

function generateSceneThumbnails() {
  sceneThumbnails.value = renderSceneThumbnails(readBaseRenderSnapshot(), resolvedCanvasMode.value, debouncedGenerateThumbnails)
}

const debouncedGenerateThumbnails = useDebounceFn(generateSceneThumbnails, 300)

useEventListener(document, MAP_RETRY_EVENT, debouncedGenerateThumbnails)

watch(
  [() => scenes.value, config._base.chartType, config._base.data, config._base.sort,
    config._base.colorizes, config._base.seriesOverrides, config._base.selectedColumn,
    config._base.overlays, config._base.areaFills, config._base.highlights, config._base.annotations,
    mapLayers, baseOptions, chartTheme, currentStep, resolvedCanvasMode],
  () => {
    if (currentStep.value.key === 'edit') {
      debouncedGenerateThumbnails()
    }
  },
  { deep: true },
)

// Base scene is internal index -1, displayed as timeline index 0.
// Override scenes are internal 0..N-1, displayed as timeline 1..N.
function resolveSceneTitle(index: number): string {
  const baseTitle = config._base.title.value
  if (index < 0) {
    return baseTitle || ' '
  }
  const resolved = resolveScene(scenes.value, index)
  const title = resolved?.properties?.title as string | undefined
  if (title !== undefined) {
    return title || ' '
  }
  return baseTitle || ' '
}

const timelineScenes = computed(() => {
  const base = {
    name: resolveSceneTitle(-1),
    index: 0,
    removable: false,
    thumbnail: sceneThumbnails.value[0] ?? null,
    hint: 'base scene',
  }
  const overrides = scenes.value.map((_s, i) => {
    const wizardIdx = i + 1
    const dataSource = findDataSourceSceneIndex(scenes.value, i)
    let hint: string
    if (dataSource === i) {
      hint = 'custom data'
    }
    else if (dataSource < 0) {
      hint = 'inherits base'
    }
    else {
      const sourceName = resolveSceneTitle(dataSource) || `Scene ${dataSource + 1}`
      hint = `inherits ${sourceName}`
    }
    return {
      name: resolveSceneTitle(i),
      index: wizardIdx,
      removable: true,
      thumbnail: sceneThumbnails.value[wizardIdx] ?? null,
      hint,
    }
  })
  return [base, ...overrides]
})

const timelineActiveIndex = computed(() => activeIndex.value + 1)

function onTimelineSelect(timelineIndex: number) {
  scenesComposable.setActive(timelineIndex - 1)
}

function onTimelineRemove(timelineIndex: number) {
  if (timelineIndex <= 0) {
    return
  }
  scenesComposable.remove(timelineIndex - 1)
}

const showTimeline = computed(() => {
  const step = currentStep.value.key
  if (step === 'export' || hasUnparsedCode.value) {
    return false
  }
  if (step === 'data' && dataView.value === 'upload') {
    return false
  }
  if (step === 'edit') {
    return true
  }
  return scenes.value.length >= 1
})

// Publish the timeline state/handlers for FloatingSceneTimeline, which renders
// the floating timeline inside whichever step canvas is currently mounted.
provide(sceneTimelineKey, {
  scenes: timelineScenes,
  activeIndex: timelineActiveIndex,
  playing,
  showTimeline,
  onSelect: onTimelineSelect,
  onAdd: addScene,
  onRemove: onTimelineRemove,
  onPlay: play,
  onPause: stopPlayback,
})

const transformedSceneId = computed(() => currentStep.value.key === 'data' ? activeScene.value?.id : undefined)

function openSceneTransforms() {
  if (transformedSceneId.value !== undefined) {
    transforms.enterScene(activeScene.value?.transforms ?? [])
  }
}

function closeSceneTransforms(sceneId: string | undefined) {
  const sceneSteps = transforms.exitScene()
  const index = scenes.value.findIndex(({ id }) => id === sceneId)
  const hasOwnSteps = sceneSteps?.length || scenes.value[index]?.transforms
  if (sceneSteps && hasOwnSteps) {
    scenesComposable.update(index, { transforms: sceneSteps })
  }
}

watch(transformedSceneId, (_, previousId) => {
  closeSceneTransforms(previousId)
  openSceneTransforms()
}, { immediate: true })

onBeforeUnmount(() => closeSceneTransforms(transformedSceneId.value))

onMounted(() => {
  if (currentStep.value.key === 'edit') {
    generateSceneThumbnails()
  }
})

function prepareDataForEdit() {
  const editedIndex = activeIndex.value
  // A new chart type copies its options into the active scene, and these belong to the chart.
  if (editedIndex >= 0) {
    scenesComposable.setActive(-1)
  }
  config._base.data.value = dataTable.serialize()
  config._base.chartType.value = chartTypeForColumns(
    config._base.chartType.value,
    dataTable.columns.value.length,
    dataTable.columnTypes.value[0] === 'date',
    config._base.overlays.value,
  )
  if (editedIndex >= 0) {
    scenesComposable.setActive(editedIndex)
  }
}

registerCreateSession(() => {
  prepareDataForEdit()
  const id = createSession()
  if (accountsEnabled() && isSignedIn.value) {
    markCloudBacked(id)
  }
  return id
})

watch(() => currentStep.value.key, (newKey, oldKey) => {
  if (oldKey === 'data' && newKey === 'edit' && sessionId.value) {
    prepareDataForEdit()
  }
})
</script>

<template>
  <div class="wizard-shell">
    <LayoutPageHeader class="wizard-shell__header">
      <template #start>
        <LayoutBreadcrumb />
        <span
          v-if="savedLabel && isSavedCompact && !deletedElsewhere"
          class="wizard-shell__saved-dot"
          role="status"
          aria-live="polite"
          :title="savedLabel"
          :aria-label="savedLabel"
        />
      </template>
      <template #center>
        <NavigationStepperTabs
          v-model:current-step="currentIndex"
          :steps="stepLabels"
          :disabled-steps="disabledSteps"
          :layout="isStepperStacked ? 'stacked' : 'inline'"
        />
      </template>
      <template #end>
        <BBadge
          v-if="deletedElsewhere"
          variant="danger"
          pill
          class="wizard-shell__saved"
          role="status"
          aria-live="polite"
        >
          Deleted elsewhere. Not saving.
        </BBadge>
        <BBadge
          v-else-if="savedLabel && !isSavedCompact"
          variant="success"
          pill
          class="wizard-shell__saved"
          role="status"
          aria-live="polite"
        >
          <span class="wizard-shell__saved__dot" />
          {{ savedLabel }}
        </BBadge>
      </template>
    </LayoutPageHeader>

    <div class="wizard-shell__main">
      <div class="wizard-shell__content">
        <DataPanel v-if="currentStep.key === 'data'" />
        <ChartEditPanel v-else-if="currentStep.key === 'edit'" />
        <ExportPanel v-else-if="currentStep.key === 'export'" />
      </div>
      <LayoutNarrowDock
        v-if="isNarrow"
        :show-timeline="showTimeline"
        :scenes="timelineScenes"
        :active-index="timelineActiveIndex"
        :playing="playing"
        :panel-label="panelLabel"
        :panel-icon="panelIcon"
        :panel-disabled="panelDisabled"
        :scenes-sheet-open="scenesSheetOpen"
        @update:active-index="onTimelineSelect"
        @play="play"
        @pause="stopPlayback"
        @expand-timeline="onExpandTimeline"
        @open-panel="onOpenPanel"
      />
      <LayoutBottomDrawer
        v-if="isNarrow"
        v-model="scenesSheetOpen"
        title="Scenes"
      >
        <SceneList
          :scenes="timelineScenes"
          :active-index="timelineActiveIndex"
          :playing="playing"
          @update:active-index="onTimelineSelectFromSheet"
          @add="addScene"
          @remove="onTimelineRemove"
          @play="play"
          @pause="stopPlayback"
        />
      </LayoutBottomDrawer>
    </div>
  </div>
</template>

<style scoped lang="scss">
.wizard-shell {
  display: flex;
  flex-direction: column;
  flex-grow: 1;
  overflow: hidden;

  &__main {
    display: flex;
    flex-direction: column;
    flex-grow: 1;
    min-height: 0;
  }

  &__content {
    display: flex;
    flex-grow: 1;
    min-height: 0;
    overflow: auto;
  }

  &__back :deep(.button-icon) {
    border-radius: 50%;
  }

  &__saved {
    flex-shrink: 0;

    &__dot {
      width: 6px;
      height: 6px;
      background: var(--bs-success);
      border-radius: 50%;
      box-shadow: 0 0 0 4px rgba(var(--bs-success-rgb), 0.18);
    }
  }

  &__saved-dot {
    flex-shrink: 0;
    width: 8px;
    height: 8px;
    background: var(--bs-success);
    border-radius: 50%;
    box-shadow: 0 0 0 4px rgba(var(--bs-success-rgb), 0.18);
  }
}
</style>
