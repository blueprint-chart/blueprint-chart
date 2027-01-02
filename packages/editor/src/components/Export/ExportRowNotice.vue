<script setup lang="ts">
import { useRowNotices } from '@/composables/useRowNotices'

const { notices, isShown } = useRowNotices()
</script>

<template>
  <BAlert
    v-if="notices.length"
    :model-value="true"
    variant="warning"
    class="export-row-notice mb-0"
  >
    <p class="export-row-notice__title mb-1">
      The map leaves out some of your data:
    </p>
    <ul class="export-row-notice__list ps-3 mb-2">
      <li
        v-for="notice in notices"
        :key="notice"
        class="export-row-notice__list__item text-break"
      >
        {{ notice }}
      </li>
    </ul>
    <BFormCheckbox
      v-model="isShown"
      class="export-row-notice__switch"
      switch
    >
      Show this to readers
    </BFormCheckbox>
  </BAlert>
</template>
