import { applyTransformSteps, ChartType, hasSharedScale, OVERLAY_CHART_TYPES, parseData, resolveChartTypeOptions, serializeTableData, withoutLeftOff } from '@blueprint-chart/lib'
import type { AnnotationConfig, AreaFillConfig, ChartDefinition, HighlightConfig, LayerConfig, MapFrame, OverlayConfig, SeriesOverride, SortDirection } from '@blueprint-chart/lib'
import type { ChartColorize, ChartLayout } from '@/composables/useChartConfig'
import type { ChartTypeOptions } from '@/composables/useChartTypeOptions'
import { parseBpcData, type ColumnType } from '@/composables/useDataParser'
import type { TransformStep } from '@/composables/useDataTransforms'
import type { SceneOverride } from '@/composables/useScenes'
import { resolveLayers, resolveScene, resolveSortFromTransforms, resolveVisibleAnnotations, resolveVisibleOverlays, type VisibleAnnotation } from '@/utils/scenes'
import type { ChartState } from './chartState'

export interface RenderSnapshot {
  scenes: SceneOverride[]
  activeIndex: number
  chartType: string
  text: { title: string, description: string, altText: string, byline: string, note: string, source: string, sourceUrl: string }
  layout: ChartLayout
  sort: SortDirection
  data: string
  selectedColumn: string
  colorizes: ChartColorize[]
  areaFills: AreaFillConfig[]
  layers: LayerConfig[]
  overlays: OverlayConfig[]
  seriesOverrides: SeriesOverride[]
  baseHighlights: HighlightConfig[]
  baseAnnotations: AnnotationConfig[]
  currentOptions: Partial<ChartTypeOptions>
  optionOverrides: Record<string, Partial<ChartTypeOptions>>
  table: { columns: string[], rows: string[][], columnTypes: ColumnType[] }
  steps: TransformStep[]
  chartTheme: string
}

export type ChartRender
  = | { kind: 'empty' }
    | { kind: 'chart', definition: ChartDefinition, allowDarkMode: boolean }

export const SINGLE_SERIES_TYPES: string[] = [ChartType.BarVertical, ChartType.BarHorizontal, ChartType.Line, ChartType.VerticalBar, ChartType.HorizontalBar]

/** Map layers whose blocks hold their own place, instead of rows of data. */
const DATALESS_LAYERS = ['marker', 'area', 'path', 'inset']

export function resolveDataString(s: RenderSnapshot, scene: SceneOverride | null): string {
  // Scene data > base pipeline + scene transforms > base pipeline > base
  // config. The base pipeline always runs first: the chart's `data` block
  // holds the source table, not the pipeline's output.
  const { columns, rows, columnTypes } = s.table
  if (scene?.data !== undefined) {
    return scene.data
  }
  if (scene?.transforms?.length && columns.length > 0) {
    const base = applyTransformSteps(s.steps, columns, rows, columnTypes)
    const result = applyTransformSteps(scene.transforms, base.columns, base.rows, base.columnTypes)
    return serializeTableData(result.columns, result.rows)
  }
  if (s.steps.length > 0 && columns.length > 0) {
    const out = applyTransformSteps(s.steps, columns, rows, columnTypes)
    return serializeTableData(out.columns, out.rows)
  }
  return s.data
}

interface Frame {
  chartType: string
  options: Partial<ChartTypeOptions>
  layers: LayerConfig[]
  annotations: VisibleAnnotation[]
}

function resolveFrame(s: RenderSnapshot, scene: SceneOverride | null): Frame {
  return {
    chartType: scene?.chartType ?? s.chartType,
    options: { ...s.currentOptions, ...scene?.chartTypeOptions },
    layers: resolveLayers(s.layers, s.scenes, s.activeIndex),
    annotations: resolveVisibleAnnotations(s.baseAnnotations, s.scenes, s.activeIndex),
  }
}

function hasDatalessLayer(layers: LayerConfig[]): boolean {
  const shown = layers.filter(({ props }) => props.visible !== 'false')
  return shown.some(({ kind }) => DATALESS_LAYERS.includes(kind))
}

function hasBackground({ tiles = 'none', relief = false }: Partial<ChartTypeOptions>): boolean {
  return tiles !== 'none' || relief
}

function hasView({ center, zoom, fit, clip, scaleBar = false }: Partial<ChartTypeOptions>): boolean {
  const isPlaced = [center, zoom, fit, clip].some(value => value !== undefined && value !== '')
  return isPlaced || scaleBar
}

function drawsWithoutData({ chartType, options, layers, annotations }: Frame): boolean {
  const hasContent = hasDatalessLayer(layers) || annotations.length > 0
  return chartType === ChartType.Map && (hasContent || hasBackground(options) || hasView(options))
}

/** Whether the base chart or one of its scenes has something to draw without data. */
export function hasDatalessFrame(s: RenderSnapshot): boolean {
  const indexes = [-1, ...s.scenes.keys()]
  return indexes.some((activeIndex) => {
    const scene = resolveScene(s.scenes, activeIndex)
    const frame = resolveFrame({ ...s, activeIndex }, scene)
    return drawsWithoutData(frame)
  })
}

/** The base chart and its scenes, where they are maps, as the map would read them from the scenes of a definition. */
function resolveMapFrames(s: RenderSnapshot): MapFrame[] {
  const indexes = [-1, ...s.scenes.keys()]
  return indexes.flatMap((activeIndex) => {
    const scene = resolveScene(s.scenes, activeIndex)
    const { chartType, layers } = resolveFrame({ ...s, activeIndex }, scene)
    if (chartType !== ChartType.Map) {
      return []
    }
    const dataString = resolveDataString(s, scene)
    const data = parseData(dataString)
    // Not from the current options: they are those of the scene on screen.
    const leaveOff = scene?.chartTypeOptions?.leaveOff ?? s.optionOverrides[chartType]?.leaveOff
    return [{ data: withoutLeftOff(data, leaveOff), layers }]
  })
}

export function buildChartRender(s: RenderSnapshot): ChartRender {
  const scene = resolveScene(s.scenes, s.activeIndex)
  const frame = resolveFrame(s, scene)
  const { chartType, options, layers, annotations } = frame
  const data = parseData(resolveDataString(s, scene))

  const overlays = resolveVisibleOverlays(s.overlays, s.scenes, s.activeIndex)
  const keepsColumns = OVERLAY_CHART_TYPES.has(chartType) && overlays.length > 0
  const claimed = overlays.flatMap(overlay => overlay.columns)
  const selected = data.series?.find(series => series.name === s.selectedColumn && !claimed.includes(series.name))
  if (data.series && selected && SINGLE_SERIES_TYPES.includes(chartType) && keepsColumns) {
    const others = data.series.filter(series => series !== selected)
    data.series = [selected, ...others]
  }
  if (data.series && data.series.length > 0 && SINGLE_SERIES_TYPES.includes(chartType) && !keepsColumns) {
    const match = data.series.find(series => series.name === s.selectedColumn)
    const drawn = match ?? data.series[0]
    data.values = drawn.values
    data.series = [drawn]
  }

  if (data.labels.length === 0 && !drawsWithoutData(frame)) {
    return { kind: 'empty' }
  }

  const sp = scene?.properties
  const layoutPadding = s.layout.padding

  return {
    kind: 'chart',
    allowDarkMode: s.currentOptions.allowDarkMode ?? true,
    // No scenes array: the active scene is pre-resolved above.
    definition: {
      chartType,
      data,
      options,
      frame: {
        title: (sp?.title as string | undefined) ?? (s.text.title || undefined),
        description: (sp?.description as string | undefined) ?? (s.text.description || undefined),
        altText: (sp?.altText as string | undefined) ?? (s.text.altText || undefined),
        byline: s.text.byline || undefined,
        note: s.text.note || undefined,
        source: (sp?.source as string | undefined) ?? (s.text.source || undefined),
        sourceUrl: (sp?.sourceUrl as string | undefined) ?? (s.text.sourceUrl || undefined),
        padding: typeof layoutPadding === 'number' ? `${layoutPadding}px` : layoutPadding,
        transparentBackground: s.layout.transparentBackground || undefined,
        getTheData: s.layout.getTheData || undefined,
        hasScenes: s.scenes.length > 0 || undefined,
      },
      colorizes: scene?.colorizes ?? s.colorizes,
      highlights: scene ? (scene.highlights ?? []) : s.baseHighlights,
      areaFills: scene?.areaFills ?? s.areaFills,
      layers,
      mapFrames: hasSharedScale(layers) ? resolveMapFrames(s) : undefined,
      overlays,
      annotations: annotations.map(v => ({ ...v.config, key: v.key })),
      seriesOverrides: scene?.seriesOverrides ?? s.seriesOverrides,
      sort: resolveSortFromTransforms(scene) ?? s.sort,
      // Explicit overrides only. `buildChartOptions` does not pass the registry
      // default through either, so resolving it here would sort bar-multi and
      // bar-grouped in the canvas while renderBpc of the same file leaves them
      // in source order.
      sortMode: scene?.chartTypeOptions?.sortMode ?? s.optionOverrides[chartType]?.sortMode,
      theme: s.chartTheme,
    },
  }
}

export function snapshotFromState(state: ChartState): RenderSnapshot {
  const parsed = state.data ? parseBpcData(state.data) : undefined
  return {
    scenes: state.scenes,
    activeIndex: -1,
    chartType: state.chartType,
    text: {
      title: state.title,
      description: state.description,
      altText: state.altText,
      byline: state.byline,
      note: state.note,
      source: state.source,
      sourceUrl: state.sourceUrl,
    },
    layout: state.layout,
    sort: state.sort,
    data: state.data,
    selectedColumn: '',
    colorizes: state.colorizes,
    areaFills: state.areaFills,
    layers: state.layers,
    overlays: state.overlays,
    seriesOverrides: state.seriesOverrides,
    baseHighlights: state.highlights,
    baseAnnotations: state.annotations,
    currentOptions: resolveChartTypeOptions(state.chartType, state.optionOverrides),
    optionOverrides: { [state.chartType]: state.optionOverrides },
    table: parsed ?? { columns: [], rows: [], columnTypes: [] },
    steps: state.transforms.map((t, i) => ({ id: String(i + 1), type: t.type, config: t.config })),
    chartTheme: state.chartTheme,
  }
}
