<template>
  <button
    type="button"
    class="direction-picker-handle"
    :class="[shapeClass, { 'direction-picker-handle--active': active }]"
    :data-d="pos"
    :title="label"
    :aria-pressed="active"
    @click.stop.prevent="$emit('select')"
  />
</template>

<script setup lang="ts">

const props = defineProps<{
  pos: string
  label: string
  shape: 'corner' | 'edge-h' | 'edge-v' | 'center'
  active: boolean
}>()

defineEmits<{
  select: []
}>()

const shapeClass = computed(() => `direction-picker-handle--${props.shape}`)
</script>

<style scoped lang="scss">
.direction-picker-handle {
  position: absolute;
  border: 1.5px solid var(--bs-border-color);
  background: var(--bs-body-bg);
  cursor: pointer;
  z-index: 4;
  padding: 0;
  transform: translate(-50%, -50%);
  transition: all var(--bc-duration-fast);

  &:hover {
    border-color: var(--bs-primary);
    background: var(--bs-primary-bg-subtle);
  }

  &--active {
    border-color: var(--bs-primary);
    background: var(--bs-primary);
  }

  &:focus-visible {
    outline: 2px solid var(--bs-primary-bg-subtle);
    outline-offset: 2px;
  }

  // Shapes
  &--corner,
  &--center {
    border-radius: 50%;
    width: var(--handle-circle);
    height: var(--handle-circle);
  }

  &--edge-h {
    border-radius: 4px;
    width: var(--handle-pill-long);
    height: var(--handle-pill-short);
  }

  &--edge-v {
    border-radius: 4px;
    width: var(--handle-pill-short);
    height: var(--handle-pill-long);
  }

  // Positions
  &[data-d="nw"] { top: 0; left: 0; }
  &[data-d="n"]  { top: 0; left: 50%; }
  &[data-d="ne"] { top: 0; left: 100%; }
  &[data-d="w"]  { top: 50%; left: 0; }
  &[data-d="c"]  { top: 50%; left: 50%; }
  &[data-d="e"]  { top: 50%; left: 100%; }
  &[data-d="sw"] { top: 100%; left: 0; }
  &[data-d="s"]  { top: 100%; left: 50%; }
  &[data-d="se"] { top: 100%; left: 100%; }
}
</style>
