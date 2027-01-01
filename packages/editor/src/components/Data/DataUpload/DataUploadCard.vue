<template>
  <div class="upload-card">
    <!-- h1: this is the page's main heading (the wizard renders no other) -->
    <h1 class="upload-card__title">
      Add your data
    </h1>
    <p class="upload-card__subtitle">
      Drop a file or paste from a spreadsheet
    </p>
    <button
      v-if="displayColumns.length > 0"
      class="upload-card__back"
      @click="$emit('cancel')"
    >
      &larr; Back to table
    </button>
    <div
      class="input-card"
      :class="{ 'input-card--drag-over': isDragOver }"
    >
      <div class="input-card__tabs">
        <button
          v-for="tab in tabOptions"
          :key="tab.value"
          class="input-card__tabs__tab"
          :class="{ 'input-card__tabs__tab--active': activeTab === tab.value }"
          @click="activeTab = tab.value"
        >
          <svg
            v-if="tab.value === 'file'"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          ><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" /></svg>
          <svg
            v-else
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          ><rect
            x="8"
            y="2"
            width="8"
            height="4"
            rx="1"
          /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /></svg>
          {{ tab.text }}
        </button>
      </div>
      <DataUploadFileDrop
        v-if="activeTab === 'file'"
        @loaded="(content, filename) => $emit('loaded', content, filename)"
        @bpc="(content, filename) => $emit('bpc', content, filename)"
        @drag-state="isDragOver = $event"
      />
      <div
        v-else
        class="upload-card__paste"
      >
        <div class="upload-card__paste__wrap">
          <div
            v-if="!pasteInput"
            class="upload-card__paste__wrap__placeholder"
          >
            category&#9;Gold&#9;Silver&#9;Bronze<br>
            USA&#9;40&#9;44&#9;42<br>
            China&#9;38&#9;32&#9;19
          </div>
          <textarea
            ref="pasteArea"
            v-model="pasteInput"
            class="upload-card__paste__wrap__area"
            aria-label="Paste your data"
            :aria-describedby="pasteHintId"
            spellcheck="false"
            @paste="onPaste"
          />
        </div>
        <div class="upload-card__paste__footer">
          <div
            :id="pasteHintId"
            class="upload-card__paste__footer__hint"
          >
            <span
              v-for="k in pasteKeyChips"
              :key="k"
              class="upload-card__paste__footer__hint__kbd"
            >{{ k }}</span> paste from spreadsheet
          </div>
          <ButtonIcon
            class="upload-card__paste__footer__btn"
            label="Load data"
            variant="strong"
            size="sm"
            :disabled="!pasteInput.trim()"
            @click="$emit('loaded', pasteInput, 'Pasted')"
          />
        </div>
      </div>
    </div>
    <ButtonIcon
      v-if="isBlank"
      class="upload-card__map"
      :icon-left="IPhMapPin"
      label="Start a map without data"
      variant="outline-secondary"
      size="sm"
      @click="$emit('map')"
    />
    <section
      v-if="isBlank"
      class="upload-card__samples"
      :aria-labelledby="samplesHeadingId"
    >
      <h2
        :id="samplesHeadingId"
        class="upload-card__samples__divider"
      >
        Or start from a sample
      </h2>
      <DataUploadSamples @select="$emit('sample', $event)" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { useId } from 'vue'
import { ButtonIcon } from '@blueprint-chart/ui'
import { useDataTable } from '@/stores/dataTable'
import { useParseOptions } from '@/stores/parseOptions'
import { useScenes } from '@/stores/scenes'
import { resolveScene } from '@/utils/scenes'
import { usePlatformShortcut } from '@/composables/usePlatformShortcut'
import IPhMapPin from '~icons/ph/map-pin'

const pasteHintId = useId()
const samplesHeadingId = useId()

// Same platform detection as the navbar's Ctrl/⌘ K hint — the two hints were
// hardcoded apart (⌘ V vs Ctrl K), so one was wrong on every platform.
const pasteKeyChips = usePlatformShortcut('v').keyLabel.split(' ')

defineEmits<{
  loaded: [content: string, sourceLabel: string]
  bpc: [content: string, sourceLabel: string]
  sample: [sample: import('@blueprint-chart/lib').ChartSample]
  map: []
  cancel: []
}>()

const { rawInput, sourceFormat, columns, rows, displayColumns, displayRows } = useDataTable()
const { activeIndex, scenes } = useScenes()
const { decimalSeparator } = useParseOptions()

function hasSceneData(): boolean {
  if (activeIndex.value < 0) {
    return false
  }
  const resolved = resolveScene(scenes.value, activeIndex.value)
  return !!resolved?.data
}

const isBlank = computed(() => columns.value.length === 0 && activeIndex.value < 0)

function withDecimalSeparator(cell: string): string {
  const isDecimal = /^-?\d+\.\d+%?$/.test(cell)
  return isDecimal ? cell.replace('.', decimalSeparator.value) : cell
}

/** Loading the text reads it with the chosen separator, so it is written with that one. */
function toPasteInput(names: string[], cells: string[][]): string {
  const written = cells.map(row => row.map(withDecimalSeparator))
  return serializeDelimited(names, written)
}

function getInitialPasteInput(): string {
  // When a scene provides custom data, show that data as TSV
  if (hasSceneData()) {
    return toPasteInput(displayColumns.value, displayRows.value)
  }
  if (sourceFormat?.value === 'bpc' && columns.value.length > 0) {
    return toPasteInput(columns.value, rows.value)
  }
  return rawInput.value
}

const activeTab = shallowRef('paste')
const pasteInput = shallowRef(getInitialPasteInput())
const pasteArea = useTemplateRef<HTMLTextAreaElement>('pasteArea')
const isDragOver = shallowRef(false)

function onPaste(e: globalThis.ClipboardEvent) {
  const text = e.clipboardData?.getData('text/plain')
  if (text) {
    e.preventDefault()
    pasteInput.value = text
    nextTick(() => {
      if (pasteArea.value) {
        pasteArea.value.focus()
      }
    })
  }
}

const tabOptions = [
  { value: 'file', text: 'File' },
  { value: 'paste', text: 'Paste' },
]
</script>

<style scoped lang="scss">
.upload-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: calc(100vh - 200px);
  min-height: calc(100dvh - 200px);
  max-width: 960px;
  margin: 0 auto;
  padding: 2rem 0;

  &__title {
    font-size: var(--bs-font-size-lg);
    font-weight: 700;
    color: var(--bs-body-color);
    margin-bottom: 0.25rem;
    text-align: center;
  }

  &__subtitle {
    font-size: var(--bs-font-size-md);
    color: var(--bs-secondary-color);
    text-align: center;
    margin-bottom: 1.75rem;
  }

  &__back {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    margin-bottom: 1rem;
    padding: 0;
    font-family: inherit;
    font-size: var(--bs-font-size-sm);
    font-weight: 500;
    color: var(--bs-primary);
    background: none;
    border: none;
    cursor: pointer;
    transition: opacity var(--bc-duration-base);

    &:hover {
      opacity: 0.8;
    }
  }

  &__map {
    margin-top: 1rem;
  }

  &__samples {
    width: 100%;
    margin-top: 2rem;

    &__divider {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin-bottom: 1rem;
      font-size: var(--bs-font-size-sm);
      font-weight: 400;
      color: var(--bs-secondary-color);

      &::before,
      &::after {
        content: '';
        flex: 1;
        height: 1px;
        background: var(--bs-border-color-translucent);
      }
    }
  }

  &__paste {
    width: 100%;

    &__wrap {
      position: relative;

      &__placeholder {
        position: absolute;
        inset: 0;
        padding: 0.875rem 1rem;
        font-family: var(--bs-font-monospace);
        font-size: var(--bs-font-size-sm);
        color: var(--bs-secondary-color);
        pointer-events: none;
        white-space: pre;
        line-height: 1.6;
      }

      &__area {
        width: 100%;
        min-height: 180px;
        border: none;
        padding: 0.875rem 1rem;
        font-family: var(--bs-font-monospace);
        font-size: var(--bs-font-size-sm);
        resize: vertical;
        outline: none;
        color: var(--bs-body-color);
        line-height: 1.6;
        background: transparent;

        &::placeholder {
          color: var(--bs-secondary-color);
        }
      }
    }

    &__footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.375rem 0.75rem;
      border-top: 1px solid var(--bs-border-color);
      background: var(--bs-tertiary-bg);

      &__hint {
        font-size: var(--bs-font-size-xs);
        color: var(--bs-secondary-color);
        display: flex;
        align-items: center;
        gap: 0.125rem;

        &__kbd {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 1.25rem;
          height: 1.25rem;
          padding: 0 0.25rem;
          background: var(--bs-body-bg);
          border: 1px solid var(--bs-border-color);
          border-radius: 0.25rem;
          font-size: var(--bs-font-size-xs);
          font-weight: 600;
          color: var(--bs-secondary-color);
          margin: 0 1px;
        }
      }
    }
  }
}

// --- Input card container ---

.input-card {
  width: 100%;
  max-width: 560px;
  border: 1px solid var(--bs-border-color);
  border-radius: 0.625rem;
  overflow: hidden;
  background: var(--bs-body-bg);
  box-shadow: var(--bs-card-box-shadow);
  transition: border-color var(--bc-duration-slow), box-shadow var(--bc-duration-slow);

  &:focus-within {
    border-color: var(--bs-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--bs-primary) 15%, transparent);
  }

  &--drag-over {
    border-color: var(--bs-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--bs-primary) 25%, transparent);
    background: var(--bs-primary-bg-subtle);
  }

  &__tabs {
    display: flex;
    border-bottom: 1px solid var(--bs-border-color);
    background: var(--bs-tertiary-bg);

    &__tab {
      flex: 1;
      padding: 0.625rem 1rem;
      font-family: inherit;
      font-size: var(--bs-font-size-sm);
      font-weight: 600;
      color: var(--bs-secondary-color);
      border: none;
      background: none;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.375rem;
      transition: all var(--bc-duration-base);
      position: relative;

      &:hover {
        color: var(--bs-body-color);
        background: var(--bs-secondary-bg);
      }

      &:not(:last-child) {
        border-right: 1px solid var(--bs-border-color);
      }

      &--active {
        color: var(--bs-primary);
        background: var(--bs-body-bg);

        &::after {
          content: '';
          position: absolute;
          bottom: -1px;
          left: 0.75rem;
          right: 0.75rem;
          height: 2px;
          background: var(--bs-primary);
          border-radius: 1px;
        }
      }

      svg {
        width: 1rem;
        height: 1rem;
      }
    }
  }
}
</style>
