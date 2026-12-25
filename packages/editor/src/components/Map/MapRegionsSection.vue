<script setup lang="ts">
import { FormControlColorInput, FormControlNumberFormat, FormControlSliderInput } from '@blueprint-chart/ui'
import { useMapColumns } from '@/composables/useMapColumns'
import { useSelectedMapLayer } from '@/composables/useSelectedMapLayer'

const DEFAULT_STROKE_WIDTH = 0.5
const MAX_STROKE_WIDTH = 5
const LABELS_OPTIONS = [
  { value: '', text: 'None' },
  { value: 'name', text: 'Name' },
  { value: 'value', text: 'Value' },
  { value: 'both', text: 'Name and value' },
]

const { props, textProp, setProp, setNumberProp } = useSelectedMapLayer()
const { columnOptions, isTextColumn } = useMapColumns()

const valueOptions = computed(() => columnOptions('First column (auto)'))
const patternOptions = computed(() => columnOptions('No pattern'))
const isText = computed(() => isTextColumn(textProp('value')))
const labels = computed(() => textProp('labels') === 'none' ? '' : textProp('labels'))
const strokeWidth = computed(() => props.value.strokeWidth ?? DEFAULT_STROKE_WIDTH)
</script>

<template>
  <div class="map-regions-section d-flex flex-column gap-3">
    <MapSelectField
      id="map-regions-value"
      label="Value column"
      :model-value="textProp('value')"
      :options="valueOptions"
      @update:model-value="(value) => setProp('value', value)"
    />
    <MapColorScaleFields
      v-model="props"
      kind="regions"
      :is-text="isText"
    />
    <FormControlColorInput
      id="map-regions-no-data-color"
      label="No-data color"
      clearable
      :model-value="textProp('noDataColor')"
      @update:model-value="(value) => setProp('noDataColor', value)"
    />
    <MapSelectField
      id="map-regions-pattern"
      label="Pattern column"
      :model-value="textProp('pattern')"
      :options="patternOptions"
      @update:model-value="(value) => setProp('pattern', value)"
    />
    <MapSelectField
      id="map-regions-labels"
      label="Labels"
      :model-value="labels"
      :options="LABELS_OPTIONS"
      @update:model-value="(value) => setProp('labels', value)"
    />
    <FormControlNumberFormat
      id="map-regions-number-format"
      label="Number format"
      :model-value="textProp('numberFormat')"
      @update:model-value="(value) => setProp('numberFormat', value)"
    />
    <FormControlColorInput
      id="map-regions-stroke"
      label="Border color"
      clearable
      :model-value="textProp('stroke')"
      @update:model-value="(value) => setProp('stroke', value)"
    />
    <FormControlSliderInput
      id="map-regions-stroke-width"
      label="Border width"
      :max="MAX_STROKE_WIDTH"
      step="0.5"
      suffix="px"
      :model-value="strokeWidth"
      @update:model-value="(value) => setNumberProp('strokeWidth', value, MAX_STROKE_WIDTH)"
    />
  </div>
</template>
