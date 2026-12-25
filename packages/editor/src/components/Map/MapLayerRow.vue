<script setup lang="ts">
import type { Component } from 'vue'
import { ButtonIcon } from '@blueprint-chart/ui'
import IPhEye from '~icons/ph/eye'
import IPhEyeSlash from '~icons/ph/eye-slash'
import IPhTrash from '~icons/ph/trash'

const isVisible = defineModel<boolean>('visible', { required: true })

const { label, active = false, icon = undefined } = defineProps<{
  label: string
  icon?: Component
  active?: boolean
}>()

defineEmits<{
  select: []
  remove: []
}>()

const classList = computed(() => ({
  'map-layer-row--active': active,
  'map-layer-row--hidden': !isVisible.value,
}))
const toggleIcon = computed(() => isVisible.value ? IPhEye : IPhEyeSlash)
const toggleLabel = computed(() => `${isVisible.value ? 'Hide' : 'Show'} ${label}`)
</script>

<template>
  <li
    class="map-layer-row d-flex align-items-center"
    :class="classList"
  >
    <ButtonIcon
      class="map-layer-row__select flex-grow-1 justify-content-start text-start"
      :icon-left="icon"
      :label="label"
      :aria-pressed="active"
      truncate
      variant="link"
      size="sm"
      @click="$emit('select')"
    />
    <ButtonIcon
      class="map-layer-row__toggle"
      :icon-left="toggleIcon"
      :label="toggleLabel"
      hide-label
      square
      variant="link"
      size="sm"
      @click="isVisible = !isVisible"
    />
    <ButtonIcon
      class="map-layer-row__remove"
      :icon-left="IPhTrash"
      :label="`Remove ${label}`"
      hide-label
      square
      variant="link"
      size="sm"
      @click="$emit('remove')"
    />
  </li>
</template>

<style scoped lang="scss">
.map-layer-row {
  border: 1px solid transparent;
  border-radius: var(--bs-border-radius);

  &--active {
    background: var(--bs-secondary-bg);
    border-color: var(--bs-border-color);
  }

  &__select,
  &__toggle,
  &__remove {
    --bs-btn-color: var(--bs-body-color);
    --bs-btn-hover-color: var(--bs-emphasis-color);
    --bs-btn-active-color: var(--bs-emphasis-color);
    text-decoration: none;
  }

  // Buttons do not shrink, so a long name would push the other ones out of the row.
  &__select {
    flex-basis: 0;
  }

  &--hidden &__select {
    --bs-btn-color: var(--bs-secondary-color);
  }
}
</style>
