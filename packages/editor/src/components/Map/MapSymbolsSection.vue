<script setup lang="ts">
import { FormControlCheckbox, FormControlNumberFormat } from '@blueprint-chart/ui'
import { useMapColumns } from '@/composables/useMapColumns'
import { useSelectedMapLayer } from '@/composables/useSelectedMapLayer'

const { props, textProp, setProp } = useSelectedMapLayer()
const { columnOptions, isTextColumn } = useMapColumns()

const sizeOptions = computed(() => {
  // By coordinates, the first column may well be a longitude, so the map asks for a choice.
  const isChoiceNeeded = textProp('at') === 'lonlat'
  return columnOptions(isChoiceNeeded ? 'Choose a column' : 'First column (auto)')
})
const colorOptions = computed(() => columnOptions('Single color'))
const colorColumn = computed(() => textProp('color'))
const isText = computed(() => isTextColumn(colorColumn.value))
const hasLabels = computed(() => textProp('labels') === 'name')
const hasCallouts = computed(() => textProp('callouts') === 'true')
</script>

<template>
  <div class="map-symbols-section d-flex flex-column gap-3">
    <MapSymbolsPlacement />
    <MapSelectField
      id="map-symbols-size"
      label="Size column"
      :model-value="textProp('size')"
      :options="sizeOptions"
      @update:model-value="(value) => setProp('size', value)"
    />
    <MapSymbolsShape />
    <MapSelectField
      id="map-symbols-color"
      label="Color column"
      :model-value="colorColumn"
      :options="colorOptions"
      @update:model-value="(value) => setProp('color', value)"
    />
    <MapColorScaleFields
      v-if="colorColumn"
      v-model="props"
      kind="symbols"
      :is-text="isText"
    />
    <FormControlCheckbox
      label="Labels"
      :model-value="hasLabels"
      @update:model-value="(isOn) => setProp('labels', isOn ? 'name' : undefined)"
    />
    <FormControlCheckbox
      label="Callout lines"
      description="Joins a label to its symbol when it has to move away."
      :model-value="hasCallouts"
      @update:model-value="(isOn) => setProp('callouts', isOn ? 'true' : undefined)"
    />
    <FormControlNumberFormat
      id="map-symbols-number-format"
      label="Number format"
      :model-value="textProp('numberFormat')"
      @update:model-value="(value) => setProp('numberFormat', value)"
    />
  </div>
</template>
