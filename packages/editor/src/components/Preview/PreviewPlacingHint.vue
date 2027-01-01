<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'

defineEmits<{
  cancel: []
}>()
</script>

<template>
  <div
    class="preview-placing-hint d-flex align-items-center gap-2"
    role="status"
  >
    <span class="preview-placing-hint__text">Click the map to place the marker, or press Enter to place it at the center</span>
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
