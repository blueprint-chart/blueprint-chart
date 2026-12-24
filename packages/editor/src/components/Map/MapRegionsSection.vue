<script setup lang="ts">
import { FormControlColorInput, FormControlPalette, FormControlTextInput } from '@blueprint-chart/ui'
import { listPalettes, numericColumns, parseData } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useMapLayers } from '@/stores/mapLayers'

type PropValue = string | number

const DEFAULT_STEPS = 'quantile'
const DEFAULT_CLASSES = 5

const KEY_OPTIONS = [
  { value: '', text: 'Auto' },
  { value: 'name', text: 'Name' },
  { value: 'iso2', text: 'ISO 2' },
  { value: 'iso3', text: 'ISO 3' },
]
const SCALE_OPTIONS = [
  { value: '', text: 'Auto' },
  { value: 'sequential', text: 'Sequential' },
  { value: 'diverging', text: 'Diverging' },
  { value: 'categorical', text: 'Categorical' },
]
const STEPS_OPTIONS = [
  { value: 'continuous', text: 'Continuous' },
  { value: 'quantize', text: 'Equal intervals' },
  { value: 'quantile', text: 'Quantiles' },
  { value: 'natural', text: 'Natural breaks' },
  { value: 'custom', text: 'Custom' },
]
const CLASSES_OPTIONS = [2, 3, 4, 5, 6, 7, 8, 9]
const PALETTE_OPTIONS = [
  { value: '', label: 'Chart colors', colors: [] },
  ...listPalettes().map(({ name, label, colors }) => ({ value: name, label, colors: [...colors] })),
]

const { data } = useChartConfig()
const { getLayer, setLayerProp } = useMapLayers()

const chartData = computed(() => parseData(data.value))
const textColumns = computed(() => (chartData.value.textColumns ?? []).map(column => column.name))
const valueOptions = computed(() => {
  // Two-column data loses its column name in BPC, so only the auto entry can point at it.
  const numeric = chartData.value.series ? numericColumns(chartData.value) : []
  const names = new Set([...numeric, ...textColumns.value])
  const columns = [...names].map(name => ({ value: name, text: name }))
  return [{ value: '', text: 'First column (auto)' }, ...columns]
})

const props = computed(() => getLayer('regions')?.props ?? {})
const steps = computed(() => props.value.steps ?? DEFAULT_STEPS)
const isCategorical = computed(() => {
  const { scale, value } = props.value
  return scale ? scale === 'categorical' : textColumns.value.includes(String(value))
})
const hasClasses = computed(() => !isCategorical.value && !['continuous', 'custom'].includes(String(steps.value)))
const hasBreaks = computed(() => !isCategorical.value && steps.value === 'custom')

function textProp(key: string): string {
  return String(props.value[key] ?? '')
}

function setProp(key: string, value: PropValue) {
  setLayerProp('regions', undefined, key, value === '' ? undefined : value)
}

const selects = computed(() => [
  { key: 'value', label: 'Value column', value: textProp('value'), options: valueOptions.value },
  { key: 'key', label: 'Match by', value: textProp('key'), options: KEY_OPTIONS },
  { key: 'scale', label: 'Scale', value: textProp('scale'), options: SCALE_OPTIONS },
  ...(isCategorical.value ? [] : [{ key: 'steps', label: 'Steps', value: steps.value, options: STEPS_OPTIONS }]),
  ...(hasClasses.value ? [{ key: 'classes', label: 'Classes', value: props.value.classes ?? DEFAULT_CLASSES, options: CLASSES_OPTIONS }] : []),
])
</script>

<template>
  <div class="map-regions-section d-flex flex-column gap-3">
    <BFormGroup
      v-for="field in selects"
      :key="field.key"
      class="map-regions-section__field"
      :label="field.label"
      :label-for="`map-regions-${field.key}`"
    >
      <BFormSelect
        :id="`map-regions-${field.key}`"
        :model-value="field.value"
        :options="field.options"
        @update:model-value="(value) => setProp(field.key, value as PropValue)"
      />
    </BFormGroup>
    <FormControlTextInput
      v-if="hasBreaks"
      id="map-regions-breaks"
      label="Custom breaks"
      placeholder="10, 20, 50"
      :model-value="textProp('breaks')"
      @update:model-value="(value) => setProp('breaks', value)"
    />
    <FormControlPalette
      id="map-regions-palette"
      label="Palette"
      :model-value="textProp('palette')"
      :palettes="PALETTE_OPTIONS"
      @update:model-value="(value) => setProp('palette', value)"
    />
    <FormControlColorInput
      id="map-regions-no-data-color"
      label="No-data color"
      :model-value="textProp('noDataColor')"
      @update:model-value="(value) => setProp('noDataColor', value)"
    />
  </div>
</template>
