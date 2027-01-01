<script setup lang="ts">
import { matchRegions, parseLonLat } from '@blueprint-chart/lib'
import { ButtonIcon } from '@blueprint-chart/ui'
import { useMapBasemap } from '@/composables/useMapBasemap'
import type { PlaceResult } from '@/composables/usePlaceSearch'
import { useLoadedBasemap } from '@/composables/useRegionMatch'
import { formatLonLat, swapCoordinates } from '@/utils/map/markers'
import IPhMapPin from '~icons/ph/map-pin'

const { labels } = defineProps<{
  labels: string[]
}>()

const target = defineModel<string>({ required: true })

const { basemap } = useLoadedBasemap()
const { hasProjection } = useMapBasemap()

const rootRef = useTemplateRef<HTMLElement>('rootRef')
const isSearching = shallowRef(false)

/** A name shared by several regions finds none of them, unlike their ids. */
const regionOptions = computed(() => {
  const features = basemap.value?.features ?? []
  const names = features.map(({ properties }) => properties.name)
  const { rows } = matchRegions(names, features, 'name')
  const options = features.map((feature, index) => {
    const { id, name } = feature.properties
    if (rows[index] === feature) {
      return { value: name, text: name }
    }
    return { value: id, text: name ? `${name} (${id})` : id }
  })
  return options.sort((a, b) => a.text.localeCompare(b.text))
})

const labelOptions = computed(() => labels.map(label => ({ value: label, text: label })))

const targetText = computed(() => parseLonLat(target.value) ? swapCoordinates(target.value) : target.value)

const options = computed(() => {
  const listed = basemap.value ? regionOptions.value : labelOptions.value
  const isListed = !target.value || listed.some(({ value }) => value === target.value)
  // Last: the select keeps the position of what is picked, even once this one is gone.
  return isListed ? listed : [...listed, { value: target.value, text: targetText.value }]
})

async function pick({ lonLat }: PlaceResult) {
  target.value = formatLonLat(lonLat)
  isSearching.value = false
  await nextTick()
  const button = rootRef.value?.querySelector<HTMLElement>('.map-annotation-target__place')
  button?.focus()
}
</script>

<template>
  <div
    ref="rootRef"
    class="map-annotation-target d-flex flex-column gap-2"
  >
    <BFormSelect
      v-model="target"
      :options="options"
      aria-label="Target"
    />
    <template v-if="hasProjection">
      <ButtonIcon
        class="map-annotation-target__place align-self-start"
        :icon-left="IPhMapPin"
        label="Use a place"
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
    </template>
  </div>
</template>
