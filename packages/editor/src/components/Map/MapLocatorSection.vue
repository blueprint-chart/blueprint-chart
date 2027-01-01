<script setup lang="ts">
import { FormControlCheckbox } from '@blueprint-chart/ui'
import { ChartType, getChartOptions } from '@blueprint-chart/lib'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'

const TILES_REASON = 'Needs a background map style.'
const TILES_OPTIONS = getChartOptions(ChartType.Map).find(({ key }) => key === 'tiles')?.choices ?? []

const { currentOptions, setOption } = useChartTypeOptions()
const { hasRegions, canShowRelief } = useMapBasemap()

const tiles = computed(() => currentOptions.value.tiles || 'none')
const hasTiles = computed(() => tiles.value !== 'none')
const tilesReason = computed(() => hasTiles.value ? undefined : TILES_REASON)
/** In mercator or without a basemap, the relief shows on its own. */
const reliefReason = computed(() => canShowRelief.value || !hasRegions.value ? undefined : tilesReason.value)
const isReliefDisabled = computed(() => reliefReason.value !== undefined && !currentOptions.value.relief)
const isBuildingsDisabled = computed(() => !hasTiles.value && !currentOptions.value.buildings)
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
      :disabled="isReliefDisabled"
      :description="reliefReason"
      :model-value="currentOptions.relief ?? false"
      @update:model-value="(value) => setOption('relief', value)"
    />
    <FormControlCheckbox
      label="Buildings"
      :disabled="isBuildingsDisabled"
      :description="tilesReason"
      :model-value="currentOptions.buildings ?? false"
      @update:model-value="(value) => setOption('buildings', value)"
    />
    <FormControlCheckbox
      label="Scale bar"
      :model-value="currentOptions.scaleBar ?? false"
      @update:model-value="(value) => setOption('scaleBar', value)"
    />
  </div>
</template>
