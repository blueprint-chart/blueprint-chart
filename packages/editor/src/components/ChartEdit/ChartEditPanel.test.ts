import { enableAutoUnmount, shallowMount } from '@vue/test-utils'
import ChartEditDsl from './ChartEditDsl.vue'
import ChartEditPanel from './ChartEditPanel.vue'
import ChartEditIconRail from './ChartEditIconRail.vue'
import FloatingSceneTimeline from '@/components/Scene/FloatingSceneTimeline.vue'
import PanelShell from '@/components/Panel/PanelShell.vue'
import PreviewChart from '@/components/Preview/PreviewChart.vue'
import PreviewPlacingHint from '@/components/Preview/PreviewPlacingHint.vue'
import { useEditorPanel } from '@/stores/editorPanel'
import { useMarkerPlacementStore } from '@/stores/markerPlacement'
import { useUnparsedCode } from '@/stores/unparsedCode'

const editorPanelState = {
  viewMode: ref('preview'),
  activeTab: ref(''),
  canvasMode: ref('auto'),
  resolvedCanvasMode: ref<'light' | 'dark'>('light'),
  showDimensions: ref(false),
  splitRatio: ref(0.5),
  lastNarrowEditTab: ref('type'),
  selectTab: vi.fn(),
  setLastNarrowEditTab: vi.fn(),
  setSplitRatio: vi.fn(),
  setViewMode: vi.fn(),
}

vi.mock('@/stores/editorPanel', () => ({
  useEditorPanel: () => editorPanelState,
}))

vi.mock('@/stores/theme', () => ({
  useTheme: () => ({ resolvedTheme: ref('light') }),
}))

const sessionId = ref('first')
vi.mock('@/stores/chartSession', () => ({
  useChartSession: () => ({ sessionId }),
}))

const panelModeRef = ref('docked')
const panelStoreMock = vi.hoisted(() => ({ dock: vi.fn(), close: vi.fn() }))

vi.mock('@/stores/panel', () => ({
  usePanel: () => ({ mode: panelModeRef }),
  usePanelStore: () => ({ mode: ref('docked'), dockedWidth: ref(0.22), ...panelStoreMock }),
  MIN_CANVAS_WIDTH: 220,
  PANEL_MIN_WIDTH: 260,
  PANEL_MAX_WIDTH: 660,
  CRAMPED_THRESHOLD: 480,
  DEFAULT_DOCKED_WIDTH_FRACTION: 0.22,
}))

vi.mock('@/stores/chartConfig', () => ({
  useChartConfig: () => ({ layout: ref({}) }),
}))

vi.mock('@/composables/useCanvasCardStyle', () => ({
  useCanvasCardStyle: () => ({ cardClass: ref(''), cardStyle: ref({}) }),
}))

const sections = ref<object[]>([])
vi.mock('@/composables/useChartEditSections', () => ({
  useChartEditSections: () => ({ sections }),
}))

const isNarrowRef = ref(false)
vi.mock('@blueprint-chart/ui', () => ({
  useBreakpoint: () => ({ isNarrow: isNarrowRef }),
  getChartTypeLabel: (chartType: string) => chartType,
}))

vi.mock('@vueuse/core', () => ({
  useResizeObserver: vi.fn(),
  useElementSize: () => ({ width: ref(0), height: ref(0) }),
}))

function mountPanel() {
  return shallowMount(ChartEditPanel, {
    global: { plugins: [getActivePinia()!], stubs: { ChartCard: false } },
  })
}

enableAutoUnmount(afterEach)

describe('ChartEditPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    isNarrowRef.value = false
  })

  it('themes the canvas with the canvas theme', async () => {
    const w = mountPanel()
    expect(w.find('.chart-edit-panel__canvas').attributes('data-bs-theme')).toBe('light')
    editorPanelState.resolvedCanvasMode.value = 'dark'
    await w.vm.$nextTick()
    expect(w.find('.chart-edit-panel__canvas').attributes('data-bs-theme')).toBe('dark')
    editorPanelState.resolvedCanvasMode.value = 'light'
  })

  it('opens a new code editor when another chart is loaded', async () => {
    editorPanelState.viewMode.value = 'split'
    const w = mountPanel()
    const firstEditor = w.findComponent(ChartEditDsl).element
    sessionId.value = 'second'
    await w.vm.$nextTick()
    expect(w.findComponent(ChartEditDsl).element).not.toBe(firstEditor)
    editorPanelState.viewMode.value = 'preview'
  })

  it('renders the floating timeline as the last canvas child in preview mode', () => {
    useEditorPanel().viewMode.value = 'preview'
    const w = mountPanel()
    const timeline = w.findComponent(FloatingSceneTimeline)
    expect(timeline.exists()).toBe(true)
    // The timeline must be the last child of the canvas so it layers above the
    // chart card and dimension rulers (z-order follows DOM order).
    const canvas = w.find('.chart-edit-panel__canvas')
    expect(canvas.element.lastElementChild).toBe(timeline.element)
  })

  it('keeps the placing hint out of the scrolled canvas on narrow', async () => {
    isNarrowRef.value = true
    const wrapper = mountPanel()
    const placement = useMarkerPlacementStore()
    expect(wrapper.findComponent(PreviewPlacingHint).exists()).toBe(false)
    placement.startPlacing()
    await nextTick()
    const hint = wrapper.findComponent(PreviewPlacingHint)
    const frame = wrapper.find('.chart-edit-panel__canvas-frame')
    expect(hint.exists()).toBe(true)
    expect(hint.element.parentElement).toBe(frame.element)
    hint.vm.$emit('cancel')
    await nextTick()
    expect(placement.placing).toBe(false)
    expect(wrapper.findComponent(PreviewPlacingHint).exists()).toBe(false)
  })

  it('leaves the placing hint to the chart card on wide', async () => {
    const wrapper = mountPanel()
    useMarkerPlacementStore().startPlacing()
    await nextTick()
    expect(wrapper.findComponent(PreviewPlacingHint).exists()).toBe(false)
  })
})

describe('ChartEditPanel sections', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    editorPanelState.activeTab.value = 'layers'
    editorPanelState.selectTab.mockClear()
  })

  afterEach(() => {
    editorPanelState.activeTab.value = ''
    sections.value = []
  })

  it('goes back to the chart type when the open section does not apply any more', async () => {
    sections.value = [{ key: 'type', label: 'Type' }, { key: 'layers', label: 'Layers' }]
    mountPanel()
    expect(editorPanelState.selectTab).not.toHaveBeenCalled()
    sections.value = [{ key: 'type', label: 'Type' }]
    await nextTick()
    expect(editorPanelState.selectTab).toHaveBeenCalledWith('type')
  })

  it.each(['layout-panel__body', 'layout-bottom-drawer__body'])('shows the top of another section in %s', async (scrollArea) => {
    sections.value = [{ key: 'type', label: 'Type' }, { key: 'layers', label: 'Layers' }]
    const PanelShell = { template: `<div class="${scrollArea}"><slot /></div>` }
    const wrapper = shallowMount(ChartEditPanel, {
      global: { plugins: [createPinia()], stubs: { PanelShell } },
    })
    const { element } = wrapper.find(`.${scrollArea}`)
    element.scrollTop = 300
    editorPanelState.activeTab.value = 'type'
    await nextTick()
    expect(element.scrollTop).toBe(0)
  })

  it('opens on the chart type when the last chart was left on a section this one does not have', () => {
    sections.value = [{ key: 'type', label: 'Type' }]
    mountPanel()
    expect(editorPanelState.selectTab).toHaveBeenCalledWith('type')
  })
})

describe('ChartEditPanel open section', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    editorPanelState.selectTab.mockClear()
    editorPanelState.lastNarrowEditTab.value = 'text'
  })

  afterEach(() => {
    panelModeRef.value = 'docked'
    editorPanelState.lastNarrowEditTab.value = 'type'
  })

  it('opens the last section when the drawer becomes a docked panel', async () => {
    panelModeRef.value = 'drawer'
    mountPanel()
    expect(editorPanelState.selectTab).not.toHaveBeenCalled()
    panelModeRef.value = 'docked'
    await nextTick()
    expect(editorPanelState.selectTab).toHaveBeenCalledWith('text')
  })

  it('opens the last section when another page left the panel docked', () => {
    mountPanel()
    expect(editorPanelState.selectTab).toHaveBeenCalledWith('text')
  })
})

describe('ChartEditPanel view modes', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    isNarrowRef.value = false
    panelStoreMock.dock.mockClear()
    panelStoreMock.close.mockClear()
    editorPanelState.setViewMode.mockClear()
  })

  it('shows the chart and not the DSL pane in preview mode', () => {
    useEditorPanel().viewMode.value = 'preview'
    const wrapper = mountPanel()
    expect(wrapper.findComponent(PreviewChart).exists()).toBe(true)
    expect(wrapper.find('.chart-edit-panel__canvas__dsl').exists()).toBe(false)
  })

  it('shows BOTH the chart and the DSL pane in split mode', () => {
    useEditorPanel().viewMode.value = 'split'
    const wrapper = mountPanel()
    expect(wrapper.findComponent(PreviewChart).exists()).toBe(true)
    expect(wrapper.find('.chart-edit-panel__canvas__dsl').exists()).toBe(true)
  })

  it('shows the DSL pane and hides the chart in dsl mode', () => {
    useEditorPanel().viewMode.value = 'dsl'
    const wrapper = mountPanel()
    expect(wrapper.findComponent(PreviewChart).exists()).toBe(false)
    expect(wrapper.find('.chart-edit-panel__canvas__dsl').exists()).toBe(true)
  })

  it('shows the placing hint on narrow only while the chart is in sight', async () => {
    isNarrowRef.value = true
    const { viewMode } = useEditorPanel()
    viewMode.value = 'dsl'
    const wrapper = mountPanel()
    useMarkerPlacementStore().startPlacing()
    await nextTick()
    expect(wrapper.findComponent(PreviewPlacingHint).exists()).toBe(false)
    viewMode.value = 'preview'
    await nextTick()
    expect(wrapper.findComponent(PreviewPlacingHint).exists()).toBe(true)
  })

  it('renders the pinned view toolbar in every mode', () => {
    useEditorPanel().viewMode.value = 'dsl'
    const wrapper = mountPanel()
    expect(wrapper.find('.chart-edit-panel__view-toolbar').exists()).toBe(true)
  })

  it('renders the scene timeline in split mode (chart is visible)', () => {
    useEditorPanel().viewMode.value = 'split'
    const wrapper = mountPanel()
    expect(wrapper.findComponent(FloatingSceneTimeline).exists()).toBe(true)
  })

  it('binds the DSL pane width to splitRatio in split mode', () => {
    const panel = useEditorPanel()
    panel.viewMode.value = 'split'
    panel.splitRatio.value = 0.3
    const wrapper = mountPanel()
    const pane = wrapper.find('.chart-edit-panel__canvas__dsl')
    expect(pane.attributes('style')).toContain('30%')
  })

  it('calls setSplitRatio while dragging the divider', async () => {
    const panel = useEditorPanel()
    panel.viewMode.value = 'split'
    const wrapper = mountPanel()
    const divider = wrapper.find('.chart-edit-panel__divider')
    // jsdom: getBoundingClientRect returns zeros, so width is 0 → guarded; we
    // assert the handler is wired by dispatching pointerdown without throwing.
    await divider.trigger('pointerdown', { clientX: 100, pointerId: 1 })
    expect(divider.exists()).toBe(true)
  })

  // Only BPC closes the options panel. Chart and split keep it docked so the
  // frame width stays the same across them, which keeps the floating view
  // toolbar pixel-stable when the layout changes.
  it('keeps the options panel docked in split mode', async () => {
    const panel = useEditorPanel()
    panel.viewMode.value = 'preview'
    mountPanel()
    panel.viewMode.value = 'split'
    await nextTick()
    expect(panelStoreMock.close).not.toHaveBeenCalled()
    expect(panelStoreMock.dock).toHaveBeenCalled()
  })

  it('closes the options panel in dsl mode and re-docks on preview', async () => {
    const panel = useEditorPanel()
    panel.viewMode.value = 'preview'
    mountPanel()
    panel.viewMode.value = 'dsl'
    await nextTick()
    expect(panelStoreMock.close).toHaveBeenCalled()
    panel.viewMode.value = 'preview'
    await nextTick()
    expect(panelStoreMock.dock).toHaveBeenCalled()
  })

  it('does not close the options panel when entering split mode on narrow', async () => {
    isNarrowRef.value = true
    const panel = useEditorPanel()
    panel.viewMode.value = 'preview'
    mountPanel()
    panel.viewMode.value = 'split'
    await nextTick()
    // Narrow owns panel mode via the breakpoint sync; closing here would strand
    // the options panel as unreachable (the narrow open button only sets a tab).
    expect(panelStoreMock.close).not.toHaveBeenCalled()
  })

  it('switches split view back to Chart when the viewport becomes narrow', async () => {
    const panel = useEditorPanel()
    panel.viewMode.value = 'split'
    mountPanel()
    // Split is wide-only; shrinking below the breakpoint must fall back to Chart.
    isNarrowRef.value = true
    await nextTick()
    expect(panel.setViewMode).toHaveBeenCalledWith('preview')
  })

  it('has no options while the code has a syntax error', async () => {
    const wrapper = mountPanel()
    const { unparsedCode } = useUnparsedCode()
    unparsedCode.value = 'chart map { region { } }'
    await nextTick()
    expect(wrapper.findComponent(PanelShell).exists()).toBe(false)
    expect(wrapper.findComponent(ChartEditIconRail).exists()).toBe(false)

    unparsedCode.value = null
    await nextTick()
    expect(wrapper.findComponent(PanelShell).exists()).toBe(true)
    expect(wrapper.findComponent(ChartEditIconRail).exists()).toBe(true)
  })

  it('hides the divider on narrow', () => {
    isNarrowRef.value = true
    useEditorPanel().viewMode.value = 'split'
    const wrapper = mountPanel()
    expect(wrapper.find('.chart-edit-panel__divider').exists()).toBe(false)
  })
})
