<template>
  <div
    class="data-panel"
    :class="{ 'data-panel--structure': dataView === 'structure' }"
  >
    <DataUploadCard
      v-if="dataView === 'upload'"
      @loaded="onLoaded"
      @bpc="onBpcLoaded"
      @sample="onSampleLoaded"
      @map="onMapStarted"
      @cancel="setDataView('structure')"
    />
    <DataStructurePanel v-else />
  </div>
</template>

<script setup lang="ts">
import { useEditorPanel } from '@/stores/editorPanel'
import { useDataTable, serializeTableData } from '@/stores/dataTable'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartSession } from '@/stores/chartSession'
import { useWizard } from '@/stores/wizard'
import { useParseOptions } from '@/stores/parseOptions'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { useUnparsedCode } from '@/stores/unparsedCode'
import type { ChartSample } from '@blueprint-chart/lib'

const DATALESS_MAP = 'chart map { projection = "mercator" tiles = "light" }'
const VISUALIZE_STEP = 1

const editorPanel = useEditorPanel()
const { dataView } = editorPanel
const { setDataView } = editorPanel
const dataTable = useDataTable()
const config = useChartConfig()
const { applyDsl } = useDslSync()
const { loadSample, sessionId } = useChartSession()
const { next } = useWizard()
const disabledSteps = useDisabledSteps()
const { unparsedCode } = useUnparsedCode()
const parseOptions = useParseOptions()
const { replaceSceneData } = useMapLayers()
const { activeScene, activeIndex } = useScenes()
const isSceneMode = computed(() => activeScene.value !== null)

onMounted(() => {
  if (dataTable.displayColumns.value.length > 0) {
    setDataView('structure')
  }
  else {
    setDataView('upload')
  }
})

function reparseData() {
  if (!dataTable.rawInput.value || dataTable.sourceFormat.value !== 'delimited') {
    return
  }
  const parsed = parseDelimited(dataTable.rawInput.value, {
    firstRowIsHeader: parseOptions.firstRowIsHeader.value,
    delimiter: parseOptions.delimiter.value,
    decimalSeparator: parseOptions.decimalSeparator.value,
    trimWhitespace: parseOptions.trimWhitespace.value,
  })
  dataTable.loadParsed(parsed)
  // The chart's `data` block is what gets persisted, and it used to be synced
  // only on the way to the Visualize step: a reload straight after loading
  // data reverted to the previous table.
  config._base.data.value = dataTable.serialize()
}

function onLoaded(content: string, label: string) {
  if (isSceneMode.value && activeIndex.value >= 0) {
    const parsed = parseDelimited(content, {
      firstRowIsHeader: parseOptions.firstRowIsHeader.value,
      delimiter: parseOptions.delimiter.value,
      decimalSeparator: parseOptions.decimalSeparator.value,
      trimWhitespace: parseOptions.trimWhitespace.value,
    })
    const dslData = serializeTableData(parsed.columns, parsed.rows)
    replaceSceneData(activeIndex.value, dslData)
    setDataView('structure')
    return
  }
  dataTable.rawInput.value = content
  dataTable.sourceFormat.value = 'delimited'
  dataTable.sourceLabel.value = label || 'Pasted'
  reparseData()
  setDataView('structure')
}

function onBpcLoaded(content: string, label: string) {
  applyDsl(content)
  dataTable.sourceLabel.value = label || 'Blueprint file'
  next()
}

function onSampleLoaded(sample: ChartSample) {
  if (isSceneMode.value && activeIndex.value >= 0) {
    replaceSceneData(activeIndex.value, sample.serializedData)
    setDataView('structure')
    return
  }
  loadSample(sample)
  next()
}

/** A map without data that has markers already goes on as it is. */
function onMapStarted() {
  const hasNothingToDraw = disabledSteps.value.includes(VISUALIZE_STEP)
  if (hasNothingToDraw || unparsedCode.value !== null) {
    applyDsl(DATALESS_MAP)
  }
  next()
}

// Opening another chart restores its options along with its saved table, which must stay as it is.
watch(
  [
    sessionId,
    () => parseOptions.firstRowIsHeader.value,
    () => parseOptions.delimiter.value,
    () => parseOptions.decimalSeparator.value,
    () => parseOptions.trimWhitespace.value,
  ],
  ([id], [previousId]) => {
    const isSameChart = id === previousId
    if (isSameChart && dataTable.rawInput.value && dataView.value === 'structure') {
      reparseData()
    }
  },
)
</script>

<style scoped lang="scss">
.data-panel {
  // Upload view — centered container layout
  max-width: 960px;
  margin: 0 auto;
  width: 100%;
  background: var(--bc-content-bg);

  // Structure view — full-bleed flex layout matching ChartEditPanel
  &--structure {
    display: flex;
    flex: 1;
    overflow: hidden;
    max-width: none;
    gap: 8px;

  }
}
</style>
