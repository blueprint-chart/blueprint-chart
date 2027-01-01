<script setup lang="ts">
import { FormControlCheckbox, FormControlTextInput } from '@blueprint-chart/ui'
import { useMapColumns } from '@/composables/useMapColumns'
import { useMapLayers } from '@/stores/mapLayers'
import { positiveListError } from '@/utils/map/numberText'

const { index, name } = defineProps<{
  /** Position in the layers of the chart. */
  index: number
  name: string
}>()

const { layers, setLayerPropAt, updateLayerAt } = useMapLayers()
const { firstColumn } = useMapColumns()

const layer = computed(() => layers.value[index])
const isSized = computed(() => layer.value?.kind === 'symbols')
const title = computed(() => {
  if (isSized.value) {
    return textProp('legendTitle')
  }
  const columnName = textProp('value') || firstColumn.value
  return String(layer.value?.props.legendTitle ?? columnName)
})
const hasSizeLegend = computed(() => textProp('sizeLegend') !== 'false')
const sizeValuesError = computed(() => positiveListError(textProp('sizeLegendValues')))

function textProp(key: string): string {
  return String(layer.value?.props[key] ?? '')
}

/** An empty title of regions is kept, as it removes the name of the column. */
function setTitle(value: string) {
  if (isSized.value) {
    setLayerPropAt(index, 'legendTitle', value)
    return
  }
  const props = { ...layer.value?.props, legendTitle: value }
  updateLayerAt(index, { props })
}
</script>

<template>
  <div class="map-legend-layer d-flex flex-column gap-3">
    <FormControlTextInput
      :id="`map-legend-title-${index}`"
      :label="`${name} title`"
      :model-value="title"
      @update:model-value="setTitle"
    />
    <template v-if="isSized">
      <FormControlCheckbox
        label="Size legend"
        :model-value="hasSizeLegend"
        @update:model-value="(isOn) => setLayerPropAt(index, 'sizeLegend', isOn ? undefined : 'false')"
      />
      <FormControlTextInput
        v-if="hasSizeLegend"
        :id="`map-legend-size-values-${index}`"
        label="Size legend values"
        placeholder="auto"
        :error="sizeValuesError"
        :model-value="textProp('sizeLegendValues')"
        @update:model-value="(value) => setLayerPropAt(index, 'sizeLegendValues', value)"
      />
    </template>
  </div>
</template>
