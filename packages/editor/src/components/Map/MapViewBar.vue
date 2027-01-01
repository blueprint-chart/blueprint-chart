<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import { useMapView } from '@/composables/useMapView'
import { useMapViewBarPlace } from '@/composables/useMapViewBarPlace'
import { useScenes } from '@/stores/scenes'

const { container } = defineProps<{
  /** Of the drawn map. */
  container: HTMLElement | null
}>()

const containerRef = toRef(() => container)
const barRef = useTemplateRef<HTMLElement>('barRef')
const { pending, saveView, resetView } = useMapView(containerRef)
const { activeScene } = useScenes()

const isPending = computed(() => pending.value !== undefined)
const { placeStyle } = useMapViewBarPlace(containerRef, barRef, isPending)
const classList = computed(() => ({ 'map-view-bar--pending': isPending.value }))
const status = computed(() => isPending.value ? 'The view has changed' : '')
const saveLabel = computed(() => `Set this view for the ${activeScene.value ? 'scene' : 'chart'}`)

/** The buttons go away once used, so the map takes over their focus. */
function focusMap() {
  container?.focus({ preventScroll: true })
}

function save() {
  saveView()
  focusMap()
}

function reset() {
  resetView()
  focusMap()
}
</script>

<template>
  <div
    ref="barRef"
    class="map-view-bar"
    :class="classList"
    :style="placeStyle"
  >
    <span
      class="map-view-bar__status visually-hidden"
      role="status"
    >{{ status }}</span>
    <template v-if="isPending">
      <ButtonIcon
        class="map-view-bar__save"
        :label="saveLabel"
        variant="primary"
        size="sm"
        @click="save"
      />
      <ButtonIcon
        class="map-view-bar__reset"
        label="Reset"
        variant="outline-secondary"
        size="sm"
        @click="reset"
      />
    </template>
  </div>
</template>

<style scoped lang="scss">
.map-view-bar {
  position: absolute;
  top: 0.5rem;
  left: 50%;
  z-index: 2;
  display: flex;
  gap: 0.25rem;
  width: max-content;
  max-width: calc(100% - 1rem);
  transform: translateX(-50%);

  &--pending {
    padding: 0.25rem;
    background: var(--bs-body-bg);
    border: 1px solid var(--bs-border-color);
    border-radius: var(--bs-border-radius);
  }
}
</style>
