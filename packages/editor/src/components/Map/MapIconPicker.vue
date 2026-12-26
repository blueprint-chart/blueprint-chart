<script setup lang="ts">
import { ButtonIcon } from '@blueprint-chart/ui'
import { listMarkerIcons, MARKER_ICONS } from '@blueprint-chart/lib'

const model = defineModel<string>({ required: true })

function iconLabel(name: string): string {
  const words = name.replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function iconComponent(name: string) {
  const path = h('path', { d: MARKER_ICONS[name] })
  return () => h('svg', { viewBox: '0 0 24 24', width: '1em', height: '1em', fill: 'currentColor' }, [path])
}

const ICONS = listMarkerIcons().map(name => ({ name, label: iconLabel(name), icon: iconComponent(name) }))
</script>

<template>
  <BFormGroup
    class="map-icon-picker"
    label="Icon"
  >
    <div class="map-icon-picker__icons d-flex flex-wrap gap-1">
      <ButtonIcon
        v-for="{ name, label, icon } in ICONS"
        :key="name"
        class="map-icon-picker__icons__icon"
        :icon-left="icon"
        :label="label"
        :pressed="name === model"
        :aria-pressed="name === model"
        hide-label
        square
        variant="outline-secondary"
        size="sm"
        @click="model = name"
      />
    </div>
  </BFormGroup>
</template>
