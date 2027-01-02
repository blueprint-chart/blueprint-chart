<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import type { RegionSuggestion } from '@blueprint-chart/lib'

const { label, suggestions } = defineProps<{
  label: string
  suggestions: RegionSuggestion[]
}>()

defineEmits<{
  pick: [value: string]
  leaveOff: []
}>()

const rowName = computed(() => label || 'Empty label')
const choices = computed(() => suggestions.map(({ id, name, value }) => {
  const text = value === name ? name : `${name} (${value})`
  return { id, value, text, description: `Rename ${rowName.value} to ${text}` }
}))
</script>

<template>
  <div class="map-match-unmatched-item">
    <span class="map-match-unmatched-item__label">{{ rowName }}</span>
    <div
      v-if="choices.length"
      class="map-match-unmatched-item__choices"
    >
      <ButtonIcon
        v-for="choice in choices"
        :key="choice.id"
        class="map-match-unmatched-item__choices__choice"
        :label="choice.text"
        :tooltip-label="choice.description"
        variant="outline-secondary"
        size="sm"
        truncate
        @click="$emit('pick', choice.value)"
      />
    </div>
    <span
      v-else
      class="map-match-unmatched-item__hint"
    >Change this row in the data step.</span>
    <ButtonIcon
      class="map-match-unmatched-item__leave-off"
      label="Leave off the map"
      :tooltip-label="`Leave ${rowName} off the map`"
      variant="link"
      size="sm"
      @click="$emit('leaveOff')"
    />
  </div>
</template>

<style scoped lang="scss">
.map-match-unmatched-item {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;

  &__label {
    font-weight: 500;
  }

  &__choices {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  &__hint {
    font-size: var(--bs-font-size-sm);
    color: var(--bs-secondary-color);
  }

  &__leave-off {
    align-self: flex-start;
    padding-inline: 0;
  }
}
</style>
