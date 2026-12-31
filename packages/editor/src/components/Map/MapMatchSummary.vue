<script setup lang="ts">
import type { MatchKey } from '@blueprint-chart/lib'
import { MATCH_KEY_LABELS } from '@/utils/map/matchKeys'

const { status, matched, total, matchKey = 'name', isClean = false } = defineProps<{
  status: 'loading' | 'ready' | 'error'
  matched: number
  total: number
  matchKey?: MatchKey
  /** Nothing is left to review. */
  isClean?: boolean
}>()

const keyName = computed(() => matchKey === 'name' ? 'name' : MATCH_KEY_LABELS[matchKey])

const countMessage = computed(() => {
  if (matched < total) {
    return `${matched} of ${total} rows matched by ${keyName.value}`
  }
  const rows = total === 1 ? '1 row' : `All ${total} rows`
  return `${rows} matched by ${keyName.value}`
})

const message = computed(() => {
  if (status === 'loading') {
    return 'Loading the basemap…'
  }
  if (status === 'error') {
    return 'The basemap could not be loaded, so rows cannot be matched. Try again or choose another one under "Basemap".'
  }
  if (total === 0) {
    return 'No rows to match yet.'
  }
  return matched === 0
    ? 'No row matches this map. Check the basemap, or the "Match by" setting.'
    : countMessage.value
})

const isSuccess = computed(() => status === 'ready' && total > 0 && matched === total && isClean)
const classList = computed(() => ({ 'map-match-summary--success': isSuccess.value }))
</script>

<template>
  <p
    class="map-match-summary"
    :class="classList"
    aria-live="polite"
  >
    <IconPhCheckCircle
      v-if="isSuccess"
      class="map-match-summary__icon"
      aria-hidden="true"
    />
    <span class="map-match-summary__message">{{ message }}</span>
  </p>
</template>

<style scoped lang="scss">
.map-match-summary {
  display: flex;
  gap: 0.5rem;
  margin: 0;

  &--success {
    color: var(--bs-secondary-color);
  }

  &__icon {
    flex-shrink: 0;
    margin-top: 0.2em;
    color: var(--bs-success-text-emphasis);
  }
}
</style>
