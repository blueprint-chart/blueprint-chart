<template>
  <div class="d-flex flex-column gap-4">
    <EditorLayoutSection />

    <SettingsSection
      v-if="hasLegend"
      title="Legend"
      :icon="IPhListBullets"
    >
      <MapLegendSection v-if="isMap" />
      <EditorLegendSection v-else />
    </SettingsSection>
  </div>
</template>

<script setup lang="ts">
import { SettingsSection } from '@blueprint-chart/ui'
import { ChartType } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import IPhListBullets from '~icons/ph/list-bullets'

const { chartType } = useChartConfig()
const { availableOptionKeys } = useChartTypeOptions()
const isMap = computed(() => chartType.value === ChartType.Map)
const hasLegend = computed(() => availableOptionKeys.value.includes('legend'))
</script>
