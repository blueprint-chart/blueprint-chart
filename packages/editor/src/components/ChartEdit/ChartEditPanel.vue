<template>
  <div
    ref="rootRef"
    class="chart-edit-panel"
    :class="panelClassList"
  >
    <!-- Non-scrolling frame: the canvas scrolls inside it, but the view
         toolbar is pinned to the frame so it stays put (like the floating
         timeline). -->
    <div
      class="chart-edit-panel__canvas-frame"
      :class="canvasFrameClassList"
      :style="canvasFrameStyle"
    >
      <ChartEditToolbar
        ref="toolbarRef"
        class="chart-edit-panel__view-toolbar"
      />

      <ChartEditDsl
        v-if="dslVisible"
        :key="sessionId"
        class="chart-edit-panel__canvas__dsl"
        :style="dslPaneStyle"
      />
      <div
        v-if="viewMode === 'split' && !isNarrow"
        class="chart-edit-panel__divider"
        @pointerdown="onDividerDown"
      />

      <div
        v-if="chartVisible"
        ref="canvasRef"
        class="chart-edit-panel__canvas"
        :class="canvasClassList"
        :data-bs-theme="resolvedCanvasMode"
      >
        <ChartCard
          ref="cardRef"
          class="chart-edit-panel__canvas__card"
          :layout="layout"
        >
          <PreviewChart />
        </ChartCard>
        <CanvasDimensions
          v-if="showDimensions"
          :card-ref="cardRef?.el ?? null"
          :canvas-ref="canvasRef"
          :layout="layout"
        />
        <FloatingSceneTimeline :data-bs-theme="resolvedTheme" />
      </div>
      <!-- The chart card scrolls out of sight on narrow, so the hint is pinned to the frame. -->
      <PreviewPlacingHint
        v-if="placing && isNarrow && chartVisible"
        @cancel="cancel"
      />
    </div>
    <PanelShell
      v-if="!hasUnparsedCode"
      v-model:drawer-open="drawerOpen"
      :title="panelTitle"
      :container-ref="canvasRef"
    >
      <template
        v-if="panelMode === 'drawer'"
        #tabs
      >
        <PanelTabBar
          :tabs="tabs"
          :model-value="activeTab"
          sticky
          @update:model-value="onDrawerTabPick"
        />
      </template>
      <EditorChartTypePicker v-if="activeTab === 'type'" />
      <EditorPropertyForm v-else-if="activeTab === 'text'" />
      <EditorAppearanceTab v-else-if="activeTab === 'style'" />
      <MapLayersSection v-else-if="activeTab === 'layers'" />
      <EditorSeriesPanel v-else-if="activeTab === 'series'" />
      <EditorAxisOptions v-else-if="activeTab === 'axes'" />
      <EditorLayoutTab v-else-if="activeTab === 'layout'" />
      <EditorAnnotateTab v-else-if="activeTab === 'annotate'" />
      <EditorInteractionsTab v-else-if="activeTab === 'interactions'" />
      <template
        v-if="panelMode !== 'drawer'"
        #footer
      >
        <PanelStepperFooter />
      </template>
    </PanelShell>
    <ChartEditIconRail v-if="railVisible" />
  </div>
</template>

<script setup lang="ts">
import type { CSSProperties } from 'vue'
import { useBreakpoint } from '@blueprint-chart/ui'
import { useEditorPanel } from '@/stores/editorPanel'
import { useTheme } from '@/stores/theme'
import { usePanel, usePanelStore } from '@/stores/panel'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartSession } from '@/stores/chartSession'
import { useMarkerPlacementStore } from '@/stores/markerPlacement'
import { useUnparsedCode } from '@/stores/unparsedCode'
import { useChartEditSections } from '@/composables/useChartEditSections'
import ChartCard from '@/components/Chart/ChartCard.vue'
import PreviewPlacingHint from '@/components/Preview/PreviewPlacingHint.vue'
import FloatingSceneTimeline from '@/components/Scene/FloatingSceneTimeline.vue'
import { useScenes } from '@/composables/useScenes'

const editorPanel = useEditorPanel()
const { viewMode, activeTab, lastNarrowEditTab, resolvedCanvasMode, showDimensions, splitRatio } = editorPanel
const { resolvedTheme } = useTheme()
const { stopPlayback } = useScenes()
const { selectTab, setLastNarrowEditTab, setViewMode } = editorPanel
const { mode: panelMode } = usePanel()
const panelStore = usePanelStore()
const { isNarrow } = useBreakpoint()
const markerPlacement = useMarkerPlacementStore()
const { placing } = storeToRefs(markerPlacement)
const { cancel } = markerPlacement

const { layout } = useChartConfig()
const { sessionId } = useChartSession()
const { sections } = useChartEditSections()

const drawerOpen = computed({
  get: () => !!activeTab.value,
  set: (open) => {
    if (!open) {
      selectTab('')
    }
  },
})

// In narrow/drawer mode the panel renders as a bottom drawer with a
// full-viewport backdrop. activeTab defaults to 'type' (sensible for the
// docked desktop panel), so without this watch the drawer would auto-open
// on mount. Clear activeTab when entering drawer mode so the rail remains
// the explicit entry point.
watch(panelMode, (mode) => {
  if (mode === 'drawer' && activeTab.value) {
    setLastNarrowEditTab(activeTab.value)
    selectTab('')
  }
  else if (mode === 'docked' && !activeTab.value) {
    selectTab(lastNarrowEditTab.value)
  }
}, { immediate: true })

// Another chart, type or scene may not have the open section, which would leave the panel empty.
watch([activeTab, sections], ([tab, available]) => {
  const isAvailable = available.some(({ key }) => key === tab)
  if (tab && !isAvailable) {
    selectTab('type')
  }
}, { immediate: true })

const SCROLL_AREA = '.layout-panel__body, .layout-bottom-drawer__body'
const rootRef = useTemplateRef<HTMLElement>('rootRef')

// All sections share one scroll area, which would keep the position of the previous section.
watch(activeTab, () => {
  const scrollArea = rootRef.value?.querySelector(SCROLL_AREA)
  if (scrollArea) {
    scrollArea.scrollTop = 0
  }
}, { flush: 'post' })

function onDrawerTabPick(tab: string) {
  setLastNarrowEditTab(tab)
  selectTab(tab)
}

// Scene playback runs in the scenes store, not the timeline component. The
// floating timeline (the only pause control in wide mode) is hidden in DSL
// view, so stop playback when the chart is fully hidden — otherwise it keeps
// advancing scenes with no way to pause.
watch(viewMode, (mode) => {
  if (mode === 'dsl') {
    stopPlayback()
  }
  // Narrow owns panel mode via the breakpoint sync; the dock/close dance is
  // wide-only (the icon rail that re-opens the panel exists only when
  // !isNarrow). On narrow, close() would strand the options panel as
  // unreachable, since the narrow open button only sets activeTab.
  if (isNarrow.value) {
    return
  }
  // Only BPC closes the options panel. Chart and split keep it docked, so the
  // canvas frame keeps the same width across them and the floating view toolbar
  // pinned to that frame's corner does not shift when the layout changes.
  if (mode === 'dsl') {
    panelStore.close()
  }
  else {
    panelStore.dock()
  }
})

const { unparsedCode } = useUnparsedCode()
const hasUnparsedCode = computed(() => unparsedCode.value !== null)
const railVisible = computed(() => !isNarrow.value && !hasUnparsedCode.value)

// There is no chart to show, only the code and its error.
watch([hasUnparsedCode, sessionId], ([isUnparsed]) => {
  if (isUnparsed) {
    setViewMode('dsl')
  }
}, { immediate: true })

// Split is a wide-only mode: there is no room for a usable side-by-side or
// stacked editor+chart on narrow viewports. The toolbar hides the split
// option on narrow; this watch covers the case where a wide window holding
// the split view is shrunk below the breakpoint — fall back to Chart.
watch(isNarrow, (narrow) => {
  if (narrow && viewMode.value === 'split') {
    setViewMode('preview')
  }
})

const chartVisible = computed(() => viewMode.value !== 'dsl')
const dslVisible = computed(() => viewMode.value !== 'preview')

const dslPaneStyle = computed<CSSProperties>(() => {
  if (viewMode.value !== 'split' || isNarrow.value) {
    return { flex: '1 1 auto' }
  }
  return { flex: `0 0 ${splitRatio.value * 100}%` }
})

function onDividerDown(e: PointerEvent) {
  const frame = (e.currentTarget as HTMLElement).parentElement
  if (!frame) {
    return
  }
  const rect = frame.getBoundingClientRect()
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture?.(e.pointerId)

  function onMove(ev: PointerEvent) {
    if (rect.width <= 0) {
      return
    }
    editorPanel.setSplitRatio((ev.clientX - rect.left) / rect.width)
  }
  function onUp() {
    target.releasePointerCapture?.(e.pointerId)
    target.removeEventListener('pointermove', onMove)
    target.removeEventListener('pointerup', onUp)
  }
  target.addEventListener('pointermove', onMove)
  target.addEventListener('pointerup', onUp)
}

const tabs = computed(() =>
  sections.value.map(s => ({ key: s.key, label: s.label, icon: s.icon })),
)
const panelClassList = computed(() => ({
  'chart-edit-panel--narrow': isNarrow.value,
}))

const canvasClassList = computed(() => ({
  // Reserve extra bottom space so the canvas dimension ruler clears the
  // floating timeline when scrolled.
  'chart-edit-panel__canvas--dimensions': chartVisible.value && showDimensions.value,
}))

const TAB_LABELS: Record<string, string> = {
  type: 'Chart Type',
  text: 'Text',
  style: 'Style',
  layers: 'Layers',
  layout: 'Layout',
  series: 'Series',
  axes: 'Axes',
  annotate: 'Annotate',
  interactions: 'Interactions',
}

const panelTitle = computed(() => TAB_LABELS[activeTab.value] ?? 'Panel')

const canvasRef = useTemplateRef<HTMLElement>('canvasRef')
const toolbarRef = useTemplateRef('toolbarRef')
const { height: toolbarHeight } = useElementSize(toolbarRef, undefined, { box: 'border-box' })
const canvasFrameClassList = computed(() => ({
  'chart-edit-panel__canvas-frame--code-only': !chartVisible.value,
}))
const canvasFrameStyle = computed(() => ({ '--canvas-toolbar-height': `${toolbarHeight.value}px` }))
const cardRef = useTemplateRef<InstanceType<typeof ChartCard>>('cardRef')

</script>

<style scoped lang="scss">
.chart-edit-panel {
  display: flex;
  flex: 1;
  overflow: hidden;
  background: var(--bs-body-bg);

  &--narrow {
    flex-direction: column;
  }

  &__canvas-frame {
    position: relative; // positioning context for the pinned view toolbar
    flex: 1;
    min-width: 0;
    min-height: 0; // stacked on narrow: the canvas scrolls instead of growing under the bottom bar
    display: flex;
    // Shared edge inset so the floating timeline and the pinned view toolbar
    // sit the same distance from the canvas edge.
    --canvas-float-inset: 0.75rem;

    .chart-edit-panel--narrow & {
      flex-direction: column;
    }
  }

  &__view-toolbar {
    position: absolute;
    top: var(--canvas-float-inset);
    right: var(--canvas-float-inset);
    z-index: 4;
    background: var(--bs-body-bg);
    border: 1px solid var(--bc-hairline);
    border-radius: var(--bc-radius-sm);
    padding: 0.25rem;
    box-shadow: none;

    // Narrow code-only view: a floating toolbar would cover the first lines.
    .chart-edit-panel--narrow .chart-edit-panel__canvas-frame--code-only & {
      position: static;
      align-self: flex-end;
      margin: 0.5rem var(--canvas-float-inset);
    }
  }

  &__divider {
    flex: 0 0 6px;
    cursor: col-resize;
    background: var(--bc-hairline);
    align-self: stretch;
  }

  &__canvas {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    // Gap between the chart card and the floating timeline so scrolled content
    // keeps a margin above the timeline (the timeline is the only other
    // in-flow child; dimensions are absolutely positioned).
    gap: 2rem;
    // Padding is exposed as vars so the floating timeline can break out to a
    // uniform inset from the canvas edges (see FloatingSceneTimeline); the
    // padding derives from the vars so the two can never drift.
    --fst-canvas-pad-x: 3rem;
    --fst-canvas-pad-y: 2.5rem;
    padding: var(--fst-canvas-pad-y) var(--fst-canvas-pad-x);
    overflow: auto;
    // Disable rubber-band overscroll so the sticky timeline doesn't bounce
    // past the scroll limit (the pinned view toolbar never moves; this keeps
    // the timeline consistent with it).
    overscroll-behavior: none;
    position: relative;
    background-color: var(--bc-canvas-bg);

    // Narrow: the chart card spans almost the full width, so the floating
    // toolbar would paint over the frame title (#120). Start the card right
    // below the toolbar instead.
    .chart-edit-panel--narrow & {
      --fst-canvas-pad-x: 1rem;
      --fst-canvas-pad-y: 1rem;
      padding-top: calc(var(--canvas-float-inset) + var(--canvas-toolbar-height) + 0.5rem);
    }

    // When the dimension ruler is shown it extends ~60px below the card, so
    // reserve more space above the floating timeline for it to clear.
    &--dimensions {
      gap: 4.5rem;
    }
  }

  &__canvas__dsl {
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: var(--bs-body-bg);
    overflow: hidden;
  }

  &__drawer-body {
    padding: 0.5rem 0;
  }
}

</style>
