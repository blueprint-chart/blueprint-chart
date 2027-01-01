<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import { useBasemapSuggestion } from '@/composables/useBasemapSuggestion'

const props = defineProps<{
  /** Scrolls to the offer when it appears, for a panel where it can open out of view. */
  reveal?: boolean
}>()

const { suggestion, total, accept } = useBasemapSuggestion()
const offer = useTemplateRef<HTMLElement>('offer')

watch(offer, (element) => {
  if (props.reveal) {
    element?.scrollIntoView({ block: 'nearest' })
  }
}, { flush: 'post' })
</script>

<template>
  <div
    v-if="suggestion"
    ref="offer"
    class="map-basemap-suggestion d-flex flex-column align-items-start gap-2 p-3 rounded bg-body-tertiary"
    role="status"
  >
    <p class="map-basemap-suggestion__message mb-0">
      {{ suggestion.matched }} of {{ total }} rows match the basemap "{{ suggestion.entry.label }}".
    </p>
    <p
      v-if="suggestion.entry.licenceNote"
      class="map-basemap-suggestion__licence small text-body-secondary mb-0"
    >
      {{ suggestion.entry.licenceNote }}
    </p>
    <ButtonIcon
      class="map-basemap-suggestion__accept"
      :label="`Use ${suggestion.entry.label}`"
      variant="outline-secondary"
      size="sm"
      truncate
      @click="accept"
    />
  </div>
</template>
