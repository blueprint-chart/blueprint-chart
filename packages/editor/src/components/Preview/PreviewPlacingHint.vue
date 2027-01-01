<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'

defineEmits<{
  cancel: []
}>()

const isTouchScreen = useMediaQuery('(pointer: coarse)')
const message = computed(() => isTouchScreen.value
  ? 'Tap the map to place the marker'
  : 'Click the map to place the marker, or press Enter to place it at the center')
</script>

<template>
  <div
    class="preview-placing-hint d-flex align-items-center gap-2"
    role="status"
  >
    <span class="preview-placing-hint__text">{{ message }}</span>
    <ButtonIcon
      class="preview-placing-hint__cancel"
      label="Cancel"
      variant="outline-secondary"
      size="sm"
      @click="$emit('cancel')"
    />
  </div>
</template>

<style scoped lang="scss">
.preview-placing-hint {
  position: absolute;
  bottom: 0.5rem;
  left: 50%;
  z-index: 2;
  width: max-content;
  max-width: calc(100% - 1rem);
  padding: 0.25rem 0.25rem 0.25rem 0.75rem;
  color: var(--bs-body-color);
  background: var(--bs-body-bg);
  border: 1px solid var(--bs-border-color);
  border-radius: var(--bs-border-radius);
  transform: translateX(-50%);
}
</style>
