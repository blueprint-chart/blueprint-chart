<script setup lang="ts">
import { FormControlCheckbox, FormControlSliderInput } from '@blueprint-chart/ui'
import { ChartType, getChartOptions } from '@blueprint-chart/lib'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { isNumberText, toNumberProp } from '@/utils/map/layers'

const MAX_TILT = 60
const TILES_REASON = 'Needs a background map style.'
const TILES_OPTIONS = getChartOptions(ChartType.Map).find(({ key }) => key === 'tiles')?.choices ?? []

const { currentOptions, setOption } = useChartTypeOptions()

const tiles = computed(() => currentOptions.value.tiles || 'none')
const hasTiles = computed(() => tiles.value !== 'none')
const tilesReason = computed(() => hasTiles.value ? undefined : TILES_REASON)

function setTilt(value: string | number) {
  if (isNumberText(value)) {
    const tilt = toNumberProp(value, MAX_TILT)
    setOption('tilt', String(tilt))
  }
}
</script>

<template>
  <div class="map-locator-section d-flex flex-column gap-3">
    <div class="map-locator-section__style">
      <MapSelectField
        id="map-locator-tiles"
        label="Style"
        :model-value="tiles"
        :options="TILES_OPTIONS"
        @update:model-value="(value) => setOption('tiles', String(value))"
      />
      <p
        v-if="hasTiles"
        class="map-locator-section__style__hint form-text mb-0"
      >
        Shows from a zoom of 3.
      </p>
    </div>
    <FormControlCheckbox
      label="Relief shading"
      :disabled="!hasTiles"
      :description="tilesReason"
      :model-value="currentOptions.relief ?? false"
      @update:model-value="(value) => setOption('relief', value)"
    />
    <FormControlCheckbox
      label="Buildings"
      :disabled="!hasTiles"
      :description="tilesReason"
      :model-value="currentOptions.buildings ?? false"
      @update:model-value="(value) => setOption('buildings', value)"
    />
    <FormControlCheckbox
      label="Scale bar"
      :model-value="currentOptions.scaleBar ?? false"
      @update:model-value="(value) => setOption('scaleBar', value)"
    />
    <FormControlSliderInput
      id="map-locator-tilt"
      label="Tilt"
      :max="MAX_TILT"
      suffix="°"
      :model-value="currentOptions.tilt || '0'"
      @update:model-value="setTilt"
    />
  </div>
</template>
