<script setup lang="ts">
import { geometryFeatures, GeometryImportError, importGeometry } from '@blueprint-chart/lib'
import type { ImportedGeometry } from '@blueprint-chart/lib'

interface UploadResult {
  summary: string
  warnings: string[]
}

const MAX_FILE_BYTES = 25_000_000
const TOO_LARGE = 'This file is larger than 25 MB. Simplify it first.'
const UNREADABLE = 'This file could not be read.'
const NO_AREAS = 'This file only has points or lines. A basemap needs areas, such as countries or districts.'

const emit = defineEmits<{
  imported: [geometry: { name: string, topojson: string }]
}>()

const isBusy = shallowRef(false)
const isDragging = shallowRef(false)
const error = shallowRef('')
const result = shallowRef<UploadResult | null>(null)

const zoneClassList = computed(() => ({ 'map-basemap-upload__zone--active': isDragging.value }))
const prompt = computed(() => isBusy.value ? 'Reading the file…' : 'Drop a GeoJSON or TopoJSON file, or browse')

function nextFrame(): Promise<number> {
  return new Promise(resolve => globalThis.requestAnimationFrame(resolve))
}

function hasAreas({ kind, topojson }: ImportedGeometry): boolean {
  if (kind !== 'mixed') {
    return kind === 'polygons'
  }
  return geometryFeatures(topojson).some(({ geometry }) => geometry.type.endsWith('Polygon'))
}

function baseName(fileName: string): string {
  const name = fileName.replace(/\.[^.]*$/, '').trim()
  return name || 'map'
}

function summarize({ featureCount, bytes, warnings }: ImportedGeometry): UploadResult {
  const regions = featureCount === 1 ? '1 region' : `${featureCount} regions`
  const size = `${(bytes / 1000).toFixed(1)} KB`
  return { summary: `Basemap added: ${regions}, ${size}`, warnings }
}

function importText(text: string, name: string) {
  const geometry = importGeometry(text)
  if (!hasAreas(geometry)) {
    error.value = NO_AREAS
    return
  }
  result.value = summarize(geometry)
  emit('imported', { name, topojson: geometry.topojson })
}

async function readFile(file: globalThis.File) {
  isBusy.value = true
  try {
    const text = await file.text()
    // A frame callback runs before its own paint, so the busy state shows from the second one.
    await nextFrame()
    await nextFrame()
    importText(text, baseName(file.name))
  }
  catch (cause) {
    error.value = cause instanceof GeometryImportError ? cause.message : UNREADABLE
  }
  finally {
    isBusy.value = false
  }
}

function upload(file: globalThis.File | undefined) {
  if (!file || isBusy.value) {
    return
  }
  error.value = ''
  result.value = null
  if (file.size > MAX_FILE_BYTES) {
    error.value = TOO_LARGE
    return
  }
  readFile(file)
}

function onDrop(event: globalThis.DragEvent) {
  isDragging.value = false
  upload(event.dataTransfer?.files[0])
}

function onPick(event: Event) {
  const input = event.target as HTMLInputElement
  upload(input.files?.[0])
  input.value = ''
}
</script>

<template>
  <div class="map-basemap-upload">
    <label
      class="map-basemap-upload__zone"
      :class="zoneClassList"
      @dragover.prevent="isDragging = true"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="onDrop"
    >
      <input
        type="file"
        accept=".json,.geojson,.topojson"
        class="map-basemap-upload__zone__input visually-hidden"
        :disabled="isBusy"
        @change="onPick"
      >
      <IconPhUploadSimple class="map-basemap-upload__zone__icon" />
      <span class="map-basemap-upload__zone__prompt">{{ prompt }}</span>
    </label>
    <p
      v-if="error"
      class="map-basemap-upload__error"
      role="alert"
    >
      {{ error }}
    </p>
    <div
      v-if="result"
      class="map-basemap-upload__result"
      role="status"
    >
      <p class="map-basemap-upload__result__summary">
        {{ result.summary }}
      </p>
      <p
        v-for="warning in result.warnings"
        :key="warning"
        class="map-basemap-upload__result__warning"
      >
        {{ warning }}
      </p>
    </div>
  </div>
</template>

<style scoped lang="scss">
.map-basemap-upload {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;

  &__zone {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 1rem;
    color: var(--bs-secondary-color);
    text-align: center;
    cursor: pointer;
    border: 1px dashed var(--bs-border-color);
    border-radius: var(--bs-border-radius);

    &:hover,
    &--active {
      color: var(--bs-body-color);
      background: var(--bs-secondary-bg);
      border-color: var(--bs-primary);
    }

    &:focus-within {
      outline: 2px solid var(--bs-primary);
      outline-offset: 1px;
    }

    &__icon {
      flex-shrink: 0;
    }
  }

  &__error {
    margin: 0;
    color: var(--bs-danger-text-emphasis);
  }

  &__result {
    &__summary {
      margin: 0;
      font-weight: 500;
      overflow-wrap: anywhere;
    }

    &__warning {
      margin: 0;
      color: var(--bs-secondary-color);
    }
  }
}
</style>
