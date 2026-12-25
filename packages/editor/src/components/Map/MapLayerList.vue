<script setup lang="ts">
import { useMapLayers } from '@/stores/mapLayers'
import type { ListedLayer } from '@/utils/map/layers'

defineProps<{ rows: ListedLayer[] }>()

const { layers, selectedIndex, addLayer, removeLayerAt, selectLayer, setLayerPropAt } = useMapLayers()

function add(kind: string) {
  addLayer(kind)
  selectLayer(layers.value.length - 1)
}

function setVisible(index: number, isVisible: boolean) {
  setLayerPropAt(index, 'visible', isVisible ? undefined : 'false')
}
</script>

<template>
  <div class="map-layer-list d-flex flex-column gap-2">
    <ul
      v-if="rows.length"
      class="map-layer-list__rows list-unstyled mb-0"
    >
      <MapLayerRow
        v-for="{ index, name, icon, isVisible } in rows"
        :key="index"
        :label="name"
        :icon="icon"
        :visible="isVisible"
        :active="index === selectedIndex"
        @select="selectLayer(index)"
        @update:visible="(value) => setVisible(index, value)"
        @remove="removeLayerAt(index)"
      />
    </ul>
    <MapLayerAddMenu @add="add" />
  </div>
</template>
