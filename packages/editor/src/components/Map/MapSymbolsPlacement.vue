<script setup lang="ts">
import { FormControlButtonGroup } from '@blueprint-chart/ui'
import { findBasemapEntry } from '@blueprint-chart/lib'
import type { MatchKey } from '@blueprint-chart/lib'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapColumns } from '@/composables/useMapColumns'
import { useSelectedMapLayer } from '@/composables/useSelectedMapLayer'
import { withProp } from '@/utils/map/layers'
import { MATCH_KEY_LABELS } from '@/utils/map/matchKeys'

const PLACEMENT_OPTIONS = [
  { value: 'region', text: 'Region' },
  { value: 'lonlat', text: 'Coordinates' },
  { value: 'place', text: 'Place name' },
]
/** What an uploaded geometry can be matched by. */
const GEOMETRY_KEYS: MatchKey[] = ['name']
const MATCH_KEYS = Object.keys(MATCH_KEY_LABELS) as MatchKey[]
const LONGITUDE_NAME = /^(lon|lng|longitude)$/i
const LATITUDE_NAME = /^(lat|latitude)$/i

const { props, textProp, setProp } = useSelectedMapLayer()
const { columns, columnOptions } = useMapColumns()
const { basemap } = useMapBasemap()

const placement = computed(() => textProp('at') || 'region')
const coordinateOptions = computed(() => columnOptions('Choose a column'))
const placeOptions = computed(() => columnOptions('Row labels'))
/** With any other key, the map picks one. */
const chosenKey = computed(() => MATCH_KEYS.find(key => key === textProp('key')))
const keyOptions = computed(() => {
  const keys = findBasemapEntry(basemap.value)?.keys ?? GEOMETRY_KEYS
  // The map still matches by a key set for another basemap.
  const shownKeys = new Set(chosenKey.value ? [...keys, chosenKey.value] : keys)
  const options = [...shownKeys].map(key => ({ value: key, text: MATCH_KEY_LABELS[key] }))
  return [{ value: '', text: 'Automatic' }, ...options]
})

function findColumn(pattern: RegExp): string | undefined {
  return columns.value.find(name => pattern.test(name.trim()))
}

function placeByCoordinates() {
  const lon = textProp('lon') || findColumn(LONGITUDE_NAME)
  const lat = textProp('lat') || findColumn(LATITUDE_NAME)
  const withLon = withProp(props.value, 'lon', lon)
  const withLonLat = withProp(withLon, 'lat', lat)
  props.value = { ...withLonLat, at: 'lonlat' }
}

function setPlacement(value: string) {
  if (value === 'lonlat') {
    placeByCoordinates()
    return
  }
  setProp('at', value === 'region' ? undefined : value)
}
</script>

<template>
  <div class="map-symbols-placement d-flex flex-column gap-3">
    <FormControlButtonGroup
      label="Place symbols by"
      :model-value="placement"
      :options="PLACEMENT_OPTIONS"
      block
      @update:model-value="setPlacement"
    />
    <MapSelectField
      v-if="placement === 'region'"
      id="map-symbols-key"
      label="Match by"
      :model-value="chosenKey ?? ''"
      :options="keyOptions"
      @update:model-value="(value) => setProp('key', value)"
    />
    <template v-if="placement === 'lonlat'">
      <MapSelectField
        id="map-symbols-lon"
        label="Longitude column"
        :model-value="textProp('lon')"
        :options="coordinateOptions"
        @update:model-value="(value) => setProp('lon', value)"
      />
      <MapSelectField
        id="map-symbols-lat"
        label="Latitude column"
        :model-value="textProp('lat')"
        :options="coordinateOptions"
        @update:model-value="(value) => setProp('lat', value)"
      />
    </template>
    <MapSelectField
      v-if="placement === 'place'"
      id="map-symbols-place"
      label="Place column"
      :model-value="textProp('place')"
      :options="placeOptions"
      @update:model-value="(value) => setProp('place', value)"
    />
  </div>
</template>
