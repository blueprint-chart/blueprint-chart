<template>
  <BFormGroup
    class="form-control-color-input"
    :label="label"
    :label-for="id"
  >
    <div class="form-control-color-input__wrapper">
      <button
        ref="swatchRef"
        type="button"
        class="form-control-color-input__wrapper__swatch"
        :aria-label="`Pick ${label}`"
        :style="{ backgroundColor: model }"
      />
      <input
        :id="id"
        class="form-control form-control-color-input__wrapper__field"
        :value="model"
        @input="onHexInput"
        @change="onHexChange"
      >
    </div>
    <FormControlColorInputPopover
      v-model="model"
      :target="swatchRef"
    />
  </BFormGroup>
</template>

<script setup lang="ts">
import { useHexColorField } from '../../../../composables/useHexColorField'

const model = defineModel<string>({ required: true })

const { clearable = false } = defineProps<{
  label: string
  id: string
  /** Whether emptying the field empties the value, for a color that has a default. */
  clearable?: boolean
}>()

const swatchRef = useTemplateRef<HTMLElement>('swatchRef')

const { onHexInput, onHexChange } = useHexColorField(model, () => clearable)
</script>

<style scoped lang="scss">
.form-control-color-input {
  &__wrapper {
    position: relative;
    display: flex;
    align-items: center;

    &__swatch {
      position: absolute;
      left: 6px;
      width: 22px;
      height: 22px;
      border-radius: 3px;
      border: 1px solid var(--bs-border-color-translucent);
      cursor: pointer;
      padding: 0;
      z-index: 1;
    }

    &__field {
      padding-left: 36px;
      font-family: var(--bs-font-monospace);
      font-size: var(--bs-font-size-md);
    }
  }
}
</style>
