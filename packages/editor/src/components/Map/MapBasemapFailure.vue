<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import { findBasemapEntry, retryMap } from '@blueprint-chart/lib'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { usePreviewContainer } from '@/stores/previewContainer'

const emit = defineEmits<{ change: [] }>()

const { basemap } = useMapBasemap()
const { containerRef } = usePreviewContainer()

const canRetry = computed(() => findBasemapEntry(basemap.value) !== undefined)

/** The button goes away once used, so the map takes over its focus. */
function retry() {
  const container = containerRef.value ?? document.body
  retryMap(container)
  containerRef.value?.focus({ preventScroll: true })
}
</script>

<template>
  <div
    class="map-basemap-failure d-flex flex-column gap-2"
    role="alert"
  >
    <p class="map-basemap-failure__message m-0">
      This basemap could not be loaded.
    </p>
    <div class="map-basemap-failure__actions d-flex flex-wrap gap-2">
      <ButtonIcon
        v-if="canRetry"
        class="map-basemap-failure__actions__retry"
        label="Try again"
        variant="primary"
        size="sm"
        @click="retry"
      />
      <ButtonIcon
        class="map-basemap-failure__actions__change"
        label="Choose another basemap"
        variant="outline-secondary"
        size="sm"
        @click="emit('change')"
      />
    </div>
  </div>
</template>

<style scoped lang="scss">
.map-basemap-failure {
  padding: 0.75rem;
  color: var(--bs-warning-text-emphasis);
  background: var(--bs-warning-bg-subtle);
  border-radius: var(--bs-border-radius);
}
</style>
