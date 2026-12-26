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
        :model-value="draft ?? model"
        class="form-control-slider-input__row__number"
        size="sm"
        :aria-label="label"
        @update:model-value="type(String($event))"
        @blur="draft = undefined"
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

/** The text being typed, which the parent may refuse, limit or replace with a default. */
const draft = shallowRef<string>()

function type(text: string) {
  draft.value = text
  model.value = text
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
