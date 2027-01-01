<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import { parseData } from '@blueprint-chart/lib'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useChartConfig } from '@/stores/chartConfig'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { resolveLayers } from '@/utils/scenes'

defineEmits<{
  add: [kind: string]
}>()

const { data } = useChartConfig()
const { layers } = useMapLayers()
const { scenes, activeIndex } = useScenes()
const { hasRegions } = useMapBasemap()

const hasData = computed(() => parseData(data.value).labels.length > 0)
/** The layers that show data on this map. Regions need a basemap. */
const dataKinds = computed(() => hasRegions.value ? ['regions', 'symbols'] : ['symbols'])
const isDataShown = computed(() => {
  const sceneLayers = resolveLayers(layers.value, scenes.value, activeIndex.value)
  return sceneLayers.some(({ kind }) => dataKinds.value.includes(kind))
})
</script>

<template>
  <div
    v-if="hasData && !isDataShown"
    class="map-unshown-data p-3 rounded bg-warning-subtle text-warning-emphasis"
  >
    <p class="map-unshown-data__text mb-2">
      The map does not show your data. Add a layer for it.
    </p>
    <div class="map-unshown-data__actions d-flex flex-wrap gap-2">
      <ButtonIcon
        v-for="kind in dataKinds"
        :key="kind"
        class="map-unshown-data__actions__add"
        :label="`Add ${kind}`"
        variant="outline-secondary"
        size="sm"
        @click="$emit('add', kind)"
      />
    </div>
  </div>
</template>
