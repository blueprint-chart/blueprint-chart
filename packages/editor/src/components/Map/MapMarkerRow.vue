<script setup lang="ts">
import { DEFAULT_MARKER_STYLE, MARKER_STYLE_OPTIONS } from '@/utils/map/markerStyles'

const isVisible = defineModel<boolean>('visible', { required: true })

const { styleName = DEFAULT_MARKER_STYLE, active = false } = defineProps<{
  name: string
  styleName?: string
  active?: boolean
}>()

defineEmits<{
  select: []
  remove: []
}>()

const icon = computed(() => {
  const [defaultOption] = MARKER_STYLE_OPTIONS
  const option = MARKER_STYLE_OPTIONS.find(({ value }) => value === styleName) ?? defaultOption
  return option.iconLeft
})
</script>

<template>
  <MapLayerRow
    v-model:visible="isVisible"
    class="map-marker-row"
    :label="name"
    :icon="icon"
    :active="active"
    @select="$emit('select')"
    @remove="$emit('remove')"
  />
</template>
