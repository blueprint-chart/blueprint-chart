<template>
  <BFormGroup
    class="form-control-slider-input"
    :label="label"
    :label-for="id"
  >
    <div class="form-control-slider-input__row">
      <BFormInput
        :id="id"
        type="range"
        :model-value="model"
        :min="min"
        :max="max"
        :step="step"
        class="form-control-slider-input__row__range"
        @update:model-value="model = String($event)"
      />
      <BFormInput
        :model-value="model"
        class="form-control-slider-input__row__number"
        size="sm"
        :aria-label="label"
        @update:model-value="model = String($event)"
        @blur="showModel"
      />
      <slot name="suffix">
        <small
          v-if="suffix"
          class="form-control-slider-input__row__suffix"
        >{{ suffix }}</small>
      </slot>
    </div>
  </BFormGroup>
</template>

<script setup lang="ts">
const model = defineModel<number | string>({ required: true })

withDefaults(defineProps<{
  label: string
  id: string
  min?: number | string
  max?: number | string
  step?: number | string
  suffix?: string
}>(), {
  min: '0',
  max: '100',
  step: '1',
  suffix: undefined,
})

/** The parent may refuse or limit what is typed, which leaves the text as it was. */
function showModel(event: globalThis.FocusEvent) {
  const box = event.target as HTMLInputElement
  box.value = String(model.value)
}
</script>

<style scoped lang="scss">
.form-control-slider-input {
  &__row {
    display: flex;
    align-items: center;
    gap: 0.5rem;

    &__range {
      flex-grow: 1;

      &::-webkit-slider-runnable-track {
        background: var(--bs-border-color);
      }

      &::-moz-range-track {
        background: var(--bs-border-color);
      }
    }

    &__number {
      width: 4em;
    }

    &__suffix {
      white-space: nowrap;
    }
  }
}
</style>
