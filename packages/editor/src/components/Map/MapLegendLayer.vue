<script setup lang="ts">
import { FormControlCheckbox, FormControlTextInput } from '@blueprint-chart/ui'
import { useMapLayers } from '@/stores/mapLayers'
import { positiveListError } from '@/utils/map/numberText'

const { index, name } = defineProps<{
  /** Position in the layers of the chart. */
  index: number
  name: string
}>()

const { layers, setLayerPropAt } = useMapLayers()

const layer = computed(() => layers.value[index])
const isSized = computed(() => layer.value?.kind === 'symbols')
const hasSizeLegend = computed(() => textProp('sizeLegend') !== 'false')
const sizeValuesError = computed(() => positiveListError(textProp('sizeLegendValues')))

function textProp(key: string): string {
  return String(layer.value?.props[key] ?? '')
}
</script>

<template>
  <div class="map-legend-layer d-flex flex-column gap-3">
    <FormControlTextInput
      :id="`map-legend-title-${index}`"
      :label="`${name} title`"
      :model-value="textProp('legendTitle')"
      @update:model-value="(value) => setLayerPropAt(index, 'legendTitle', value)"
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
