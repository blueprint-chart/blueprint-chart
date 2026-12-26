<script setup lang="ts">
import { FormControlSliderInput, FormControlTextInput } from '@blueprint-chart/ui'
import { ChartType, CORE_BASEMAPS, DEFAULT_BASEMAP, getChartOptions } from '@blueprint-chart/lib'
import { useSelectedMapLayer } from '@/composables/useSelectedMapLayer'

const DEFAULT_SIZE = 25
const MIN_SIZE = 10
const MAX_SIZE = 60
const DEFAULT_PROJECTION = 'equal-earth'
/** An inset shows a place on the globe, which a tile grid has not. */
const GEOGRAPHIC_BASEMAPS = CORE_BASEMAPS
  .filter(({ planar }) => !planar)
  .map(({ id, label }) => ({ value: id, text: label }))
const projectionChoices = getChartOptions(ChartType.Map).find(({ key }) => key === 'projection')?.choices ?? []
const PROJECTION_OPTIONS = projectionChoices.filter(({ value }) => value !== '')

const { props, textProp, setProp, setNumberProp } = useSelectedMapLayer()

const basemap = computed(() => textProp('basemap') || DEFAULT_BASEMAP)
const projection = computed(() => textProp('projection') || DEFAULT_PROJECTION)
const position = computed(() => textProp('position') || 'bottom-right')
const size = computed(() => props.value.size ?? DEFAULT_SIZE)

const basemapOptions = computed(() => {
  const isListed = GEOGRAPHIC_BASEMAPS.some(({ value }) => value === basemap.value)
  return isListed ? GEOGRAPHIC_BASEMAPS : [...GEOGRAPHIC_BASEMAPS, { value: basemap.value, text: basemap.value }]
})
</script>

<template>
  <div class="map-inset-section d-flex flex-column gap-3">
    <MapSelectField
      id="map-inset-basemap"
      label="Basemap"
      :model-value="basemap"
      :options="basemapOptions"
      @update:model-value="(value) => setProp('basemap', value)"
    />
    <MapSelectField
      id="map-inset-projection"
      label="Projection"
      :model-value="projection"
      :options="PROJECTION_OPTIONS"
      @update:model-value="(value) => setProp('projection', value)"
    />
    <FormControlTextInput
      id="map-inset-fit"
      label="Fit to region"
      placeholder="Whole basemap"
      :model-value="textProp('fit')"
      @update:model-value="(value) => setProp('fit', value)"
    />
    <MapPositionPicker
      label="Position"
      corners-only
      :model-value="position"
      @update:model-value="(value) => setProp('position', value)"
    />
    <FormControlSliderInput
      id="map-inset-size"
      label="Size"
      :min="MIN_SIZE"
      :max="MAX_SIZE"
      suffix="%"
      :model-value="size"
      @update:model-value="(value) => setNumberProp('size', value, MAX_SIZE, MIN_SIZE)"
    />
  </div>
</template>
