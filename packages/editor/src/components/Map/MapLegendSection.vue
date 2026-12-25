<script setup lang="ts">
import { FormControlButtonGroup, FormControlCheckbox } from '@blueprint-chart/ui'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'
import { listLayers } from '@/utils/map/layers'

const KINDS_WITH_LEGEND = ['regions', 'symbols']
const ANCHOR_OPTIONS = [
  { value: 'start', text: 'Start' },
  { value: 'middle', text: 'Middle' },
  { value: 'end', text: 'End' },
]

const { currentOptions, setOption } = useChartTypeOptions()
const { layers } = useMapLayers()

const hasLegend = computed(() => currentOptions.value.legend !== false)
const position = computed(() => currentOptions.value.legendPosition ?? 'top')
const isInCorner = computed(() => position.value.includes('-'))
const legendLayers = computed(() => listLayers(layers.value).filter(({ kind }) => KINDS_WITH_LEGEND.includes(kind)))
</script>

<template>
  <div class="map-legend-section d-flex flex-column gap-3">
    <FormControlCheckbox
      label="Show legend"
      :model-value="hasLegend"
      @update:model-value="(value) => setOption('legend', value)"
    />
    <template v-if="hasLegend">
      <MapPositionPicker
        label="Position"
        :model-value="position"
        @update:model-value="(value) => setOption('legendPosition', value)"
      />
      <FormControlButtonGroup
        v-if="!isInCorner"
        label="Alignment"
        :model-value="currentOptions.legendAnchor ?? 'start'"
        :options="ANCHOR_OPTIONS"
        block
        @update:model-value="(value) => setOption('legendAnchor', value)"
      />
      <MapLegendLayer
        v-for="{ index, name } in legendLayers"
        :key="index"
        :index="index"
        :name="name"
      />
    </template>
  </div>
</template>
