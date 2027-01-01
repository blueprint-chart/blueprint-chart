<script setup lang="ts">
import { ButtonIcon, FormControlTextInput } from '@blueprint-chart/ui'
import { useLatLonDraft } from '@/composables/useLatLonDraft'
import type { PlaceResult } from '@/composables/usePlaceSearch'
import { useSelectedMapLayer } from '@/composables/useSelectedMapLayer'
import { formatLonLat } from '@/utils/map/markers'
import IPhMagnifyingGlass from '~icons/ph/magnifying-glass'

const { textProp, setProp } = useSelectedMapLayer()
const { text, error, setDraft, dropDraft, saveDraft } = useLatLonDraft(() => textProp('at'), setPosition, { isRequired: true })

const rootRef = useTemplateRef<HTMLElement>('rootRef')
const isSearching = shallowRef(false)

function setPosition(at: string) {
  setProp('at', at)
}

async function pick({ lonLat }: PlaceResult) {
  const at = formatLonLat(lonLat)
  setPosition(at)
  dropDraft()
  isSearching.value = false
  await nextTick()
  const searchButton = rootRef.value?.querySelector<HTMLElement>('.map-marker-position__search')
  searchButton?.focus()
}
</script>

<template>
  <div
    ref="rootRef"
    class="map-marker-position d-flex flex-column gap-2"
  >
    <FormControlTextInput
      id="map-marker-position"
      label="Position (latitude, longitude)"
      :model-value="text"
      :error="error"
      @update:model-value="setDraft"
      @change="saveDraft"
    />
    <ButtonIcon
      class="map-marker-position__search align-self-start"
      :icon-left="IPhMagnifyingGlass"
      label="Search a new place"
      :aria-expanded="isSearching"
      variant="outline-secondary"
      size="sm"
      @click="isSearching = !isSearching"
    />
    <MapPlaceSearch
      v-if="isSearching"
      search-only
      @pick="pick"
    />
  </div>
</template>
