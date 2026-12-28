<template>
  <nav class="navigation-icon-rail">
    <slot />
    <ButtonIcon
      v-for="item in resolvedItems"
      :key="item.value"
      :icon-left="item.icon"
      :label="item.tooltip"
      tooltip-placement="left"
      hide-label
      square
      size="lg"
      variant="link"
      class="navigation-icon-rail__button"
      :class="buttonClassList(item.value)"
      :aria-pressed="model === item.value"
      @click="onClick(item.value)"
    />
    <div class="navigation-icon-rail__spacer" />
    <div
      v-if="$slots.footer"
      class="navigation-icon-rail__footer"
    >
      <slot name="footer" />
    </div>
  </nav>
</template>

<script setup lang="ts">
import type { Component } from 'vue'

const model = defineModel<string>({ required: true })

const props = withDefaults(defineProps<{
  items?: { value: string, icon: Component, tooltip: string }[]
}>(), {
  items: () => [],
})

const emit = defineEmits<{
  select: [value: string]
}>()

const { entries } = useChildEntriesProvider(IconRailEntriesKey)
const resolvedItems = computed(() =>
  entries.value.length > 0 ? entries.value : props.items,
)

function onClick(value: string) {
  model.value = value
  emit('select', value)
}

function buttonClassList(value: string) {
  return { 'navigation-icon-rail__button--active': model.value === value }
}
</script>

<style scoped lang="scss">
.navigation-icon-rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 48px;
  padding: 0.5rem 0;
  background: transparent;
  border-left: 1px solid var(--bs-border-color);
  gap: 0.25rem;

  &__button {
    &.btn {
      --button-icon-square-size: 36px;
      border-radius: var(--bc-radius-md);
      border: none;
      background: transparent;
      color: var(--bs-secondary-color);
      transition: background-color var(--bc-duration-base) ease, color var(--bc-duration-base) ease, box-shadow var(--bc-duration-base) ease;
    }

    &:hover.btn {
      background: var(--bc-wash-soft);
      color: var(--bs-body-color);
    }

    &--active.btn,
    &--active.btn:hover,
    &--active.btn:focus-visible {
      background: var(--bs-tertiary-bg);
      color: var(--bs-emphasis-color);
    }
  }

  &__spacer {
    flex: 1;
  }

  &__footer {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;

    :deep(.btn) {
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--bs-border-radius);
      border: none;
      background: transparent;
      color: var(--bs-secondary-color);
      transition: color var(--bc-duration-base) ease, opacity var(--bc-duration-base) ease;

      &:hover {
        background: transparent;
        color: var(--bs-body-color);
        opacity: 0.85;
      }
    }
  }
}
</style>
