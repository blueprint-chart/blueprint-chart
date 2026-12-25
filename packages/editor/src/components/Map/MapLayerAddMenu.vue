<script setup lang="ts">
import { AppIcon } from '@blueprint-chart/ui'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapLayers } from '@/stores/mapLayers'
import { EDITABLE_KINDS } from '@/utils/map/layers'
import IPhPlus from '~icons/ph/plus'

defineEmits<{
  add: [kind: string]
}>()

const { layers } = useMapLayers()
const { hasRegions } = useMapBasemap()

const items = computed(() => EDITABLE_KINDS.map((entry) => {
  const isTaken = entry.isUnique && layers.value.some(({ kind }) => kind === entry.kind)
  const isMissingBasemap = entry.kind === 'regions' && !hasRegions.value
  return { ...entry, isDisabled: isTaken || isMissingBasemap }
}))
</script>

<template>
  <BDropdown
    class="map-layer-add-menu"
    variant="outline-secondary"
    size="sm"
    teleport-to="body"
    menu-class="map-layer-add-menu__menu"
  >
    <template #button-content>
      <AppIcon
        class="map-layer-add-menu__icon me-1"
        :name="IPhPlus"
      />
      Add layer
    </template>
    <BDropdownItem
      v-for="{ kind, label, icon, isDisabled } in items"
      :key="kind"
      :disabled="isDisabled"
      @click="$emit('add', kind)"
    >
      <AppIcon
        class="map-layer-add-menu__icon me-2"
        :name="icon"
      />{{ label }}
    </BDropdownItem>
  </BDropdown>
</template>

<!-- Unscoped, since the menu is teleported to the body. It opens above the bottom drawer. -->
<style lang="scss">
.map-layer-add-menu__menu {
  z-index: 1060 !important;
}
</style>
