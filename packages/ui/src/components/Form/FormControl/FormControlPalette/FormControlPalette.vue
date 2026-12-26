<template>
  <BFormGroup
    class="form-control-palette"
    :label="label"
    :label-for="id"
  >
    <slot />
    <BDropdown
      ref="dropdownRef"
      class="form-control-palette__toggle"
      toggle-class="d-flex align-items-center"
      :menu-class="['form-control-dropdown-menu']"
      variant="primary"
      teleport-to="body"
      @shown="matchMenuWidth"
    >
      <template #button-content>
        <span
          v-if="label"
          class="form-control-palette__label visually-hidden"
        >{{ label }}: </span>
        <span class="form-control-palette__preview pe-1">
          <span class="form-control-palette__preview__name flex-grow-1">
            {{ selectedPalette?.label ?? '' }}
          </span>
          <DisplayPalette
            v-if="selectedPalette"
            :colors="selectedPalette.colors"
            bordered
          />
        </span>
      </template>
      <template
        v-for="palette in listedPalettes"
        :key="palette.value"
      >
        <BDropdownHeader v-if="palette.header">
          {{ palette.group }}
        </BDropdownHeader>
        <BDropdownItemButton
          :active="model === palette.value"
          @click="selectPalette(palette.value)"
        >
          <span class="form-control-palette__item">
            <span class="flex-grow-1">{{ palette.label }}</span>
            <DisplayPalette
              :colors="palette.colors"
              bordered
            />
          </span>
        </BDropdownItemButton>
      </template>
    </BDropdown>
  </BFormGroup>
</template>

<script setup lang="ts">

const model = defineModel<string>({ required: true })

const props = withDefaults(defineProps<{
  label?: string
  id?: string
  palettes?: { value: string, label: string, colors: string[], group?: string }[]
}>(), {
  label: undefined,
  id: undefined,
  palettes: () => [],
})

const { entries } = useChildEntriesProvider(PaletteEntriesKey)
const resolvedPalettes = computed(() =>
  entries.value.length > 0 ? entries.value : props.palettes,
)

const listedPalettes = computed(() => resolvedPalettes.value.map((palette, index) => {
  const { group } = palette as { group?: string }
  const previous = (resolvedPalettes.value[index - 1] as { group?: string } | undefined)?.group
  return { ...palette, group, header: !!group && group !== previous }
}))

const dropdownRef = useTemplateRef<{ hide: () => void, $el: HTMLElement }>('dropdownRef')

function matchMenuWidth() {
  const el = dropdownRef.value?.$el
  if (!el) {
    return
  }
  const toggle = el.querySelector('.dropdown-toggle') as HTMLElement | null
  if (!toggle?.id) {
    return
  }
  const menu = document.getElementById(`${toggle.id}-menu`)
  if (menu) {
    menu.style.width = `${toggle.offsetWidth}px`
  }
}

const selectedPalette = computed(() =>
  resolvedPalettes.value.find(p => p.value === model.value),
)

function selectPalette(value: string) {
  model.value = value
  dropdownRef.value?.hide()
}
</script>

<style scoped lang="scss">
.form-control-palette {
  &__toggle {
    width: 100%;

    :deep(.dropdown-toggle) {
      width: 100%;
      text-align: left;
      overflow: hidden;
    }
  }

  &__preview {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    overflow: hidden;
    flex: 1;
    min-width: 0;

    &__name {
      font-weight: bold;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  &__item {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
}
</style>
