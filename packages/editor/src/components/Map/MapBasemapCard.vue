<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import IPhTrash from '~icons/ph/trash'

const { hint = undefined, selected = false } = defineProps<{
  label: string
  hint?: string
  selected?: boolean
  removable?: boolean
}>()

defineEmits<{
  select: []
  remove: []
}>()

const classList = computed(() => ({ 'map-basemap-card--selected': selected }))
</script>

<template>
  <div
    class="map-basemap-card"
    :class="classList"
  >
    <button
      type="button"
      class="map-basemap-card__select"
      :aria-pressed="selected"
      @click="$emit('select')"
    >
      <span class="map-basemap-card__select__label">{{ label }}</span>
      <span
        v-if="hint"
        class="map-basemap-card__select__hint"
      >{{ hint }}</span>
    </button>
    <ButtonIcon
      v-if="removable"
      class="map-basemap-card__remove"
      :icon-left="IPhTrash"
      :label="`Remove ${label}`"
      variant="link"
      size="sm"
      hide-label
      square
      @click="$emit('remove')"
    />
  </div>
</template>

<style scoped lang="scss">
.map-basemap-card {
  display: flex;
  align-items: center;
  min-width: 0;
  background: var(--bs-body-bg);
  border: 1px solid var(--bs-border-color);
  border-radius: var(--bs-border-radius);

  &--selected {
    border-color: var(--bs-primary);
    box-shadow: inset 0 0 0 1px var(--bs-primary);
  }

  &__select {
    display: flex;
    flex: 1;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
    min-height: 2.75rem;
    padding: 0.5rem 0.75rem;
    color: var(--bs-body-color);
    text-align: start;
    background: transparent;
    border: 0;
    border-radius: inherit;

    &:hover {
      background: var(--bs-secondary-bg);
    }

    &:focus-visible {
      outline: 2px solid var(--bs-primary);
      outline-offset: 1px;
    }

    &__label {
      font-weight: 500;
      overflow-wrap: anywhere;
    }

    &__hint {
      font-size: var(--bs-font-size-sm);
      color: var(--bs-secondary-color);
    }
  }
}
</style>
