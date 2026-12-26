<script setup lang="ts">
import { FormControlCheckbox } from '@blueprint-chart/ui'
import { useMapColumns } from '@/composables/useMapColumns'
import { useSceneLayers } from '@/composables/useSceneLayers'

const { rows, regionsRow, regionsValue, setVisible, setRegionsValue } = useSceneLayers()
const { columnOptions } = useMapColumns()

const valueOptions = computed(() => columnOptions('First column (auto)'))
</script>

<template>
  <div class="map-scene-layers d-flex flex-column gap-3">
    <p class="map-scene-layers__hint form-text my-0">
      Applies from this scene on, until another scene changes it.
    </p>
    <div class="map-scene-layers__rows d-flex flex-column gap-1">
      <FormControlCheckbox
        v-for="{ index, name, isVisible } in rows"
        :key="index"
        :label="name"
        :model-value="isVisible"
        @update:model-value="(value) => setVisible(index, value)"
      />
    </div>
    <MapSelectField
      v-if="regionsRow?.isVisible"
      id="map-scene-layers-value"
      label="Regions value column"
      :model-value="regionsValue"
      :options="valueOptions"
      @update:model-value="(value) => setRegionsValue(String(value))"
    />
  </div>
</template>
