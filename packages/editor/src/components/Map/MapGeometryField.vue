<script setup lang="ts">
import { importGeometry } from '@blueprint-chart/lib'
import { useMapBasemap } from '@/composables/useMapBasemap'
import { useMapLayers } from '@/stores/mapLayers'
import { GEOMETRY_FILE_TYPES, geometryErrorMessage, geometryFileName, MAX_FILE_BYTES, TOO_LARGE } from '@/utils/map/geometryFile'

/** The name of a geometry of the chart. */
const model = defineModel<string>({ required: true })

const { emptyText } = defineProps<{ emptyText: string }>()

const { layers } = useMapLayers()
const { storeGeometry } = useMapBasemap()
const error = shallowRef('')

const options = computed(() => {
  const geometries = layers.value.filter(({ kind }) => kind === 'geometry')
  const names = geometries.map(({ target = '' }) => ({ value: target, text: target }))
  return [{ value: '', text: emptyText }, ...names]
})
const hasGeometries = computed(() => options.value.length > 1)

async function upload(file: globalThis.File) {
  if (file.size > MAX_FILE_BYTES) {
    error.value = TOO_LARGE
    return
  }
  try {
    const text = await file.text()
    const { topojson } = importGeometry(text)
    const name = geometryFileName(file.name)
    model.value = storeGeometry(name, topojson)
  }
  catch (cause) {
    error.value = geometryErrorMessage(cause)
  }
}

function onPick(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  error.value = ''
  if (file) {
    upload(file)
  }
}
</script>

<template>
  <div class="map-geometry-field d-flex flex-column gap-3">
    <MapSelectField
      v-if="hasGeometries"
      id="map-shape-geometry"
      v-model="model"
      label="Geometry"
      :options="options"
    />
    <BFormGroup
      class="map-geometry-field__upload"
      label="Upload a GeoJSON or TopoJSON file"
      label-for="map-shape-upload"
    >
      <input
        id="map-shape-upload"
        type="file"
        class="map-geometry-field__upload__input form-control"
        :accept="GEOMETRY_FILE_TYPES"
        @change="onPick"
      >
      <p
        v-if="error"
        class="map-geometry-field__upload__error mt-2 mb-0 text-danger-emphasis"
        role="alert"
      >
        {{ error }}
      </p>
    </BFormGroup>
  </div>
</template>
