<script setup lang="ts">
import { useListedLayers } from '@/composables/useListedLayers'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapLayers } from '@/stores/mapLayers'

const { layers, addLayer, removeLayerAt, selectLayer, setLayerPropAt } = useMapLayers()
const { layerRows: rows, selectedIndex } = useListedLayers()
const { dropUnusedGeometry } = useMapBasemap()

const listRef = useTemplateRef<HTMLElement>('listRef')

/** Without a row at this position, the focus goes to the last one, or to the button that adds one. */
async function focusRow(position: number) {
  await nextTick()
  const selects = listRef.value?.querySelectorAll<HTMLElement>('.map-layer-row__select') ?? []
  const addButton = listRef.value?.querySelector<HTMLElement>('.map-layer-add-menu button')
  const target = selects[position] ?? [...selects].at(-1) ?? addButton
  target?.focus()
}

function focusSelected() {
  const position = rows.value.findIndex(({ index }) => index === selectedIndex.value)
  focusRow(position)
}

function add(kind: string) {
  addLayer(kind)
  selectLayer(layers.value.length - 1)
  focusSelected()
}

function remove(index: number) {
  const position = rows.value.findIndex(row => row.index === index)
  const { geometry } = layers.value[index].props
  removeLayerAt(index)
  if (geometry) {
    dropUnusedGeometry(String(geometry))
  }
  focusRow(position)
}

function setVisible(index: number, isVisible: boolean) {
  setLayerPropAt(index, 'visible', isVisible ? undefined : 'false')
}

defineExpose({ focusSelected })
</script>

<template>
  <div
    ref="listRef"
    class="map-layer-list d-flex flex-column gap-2"
  >
    <MapUnshownData @add="add" />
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
        @remove="remove(index)"
      />
    </ul>
    <MapLayerAddMenu @add="add" />
  </div>
</template>
