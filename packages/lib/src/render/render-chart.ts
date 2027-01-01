import type { ChartDefinition, RenderOptions } from './types'
import type { ChartOptions, FrameOptions } from '../charts/types'
import { keepMapFocus, type MapContainer } from '../charts/types/map/a11y'
import { hasSharedScale } from '../charts/types/map/config'
import { resolveMapFrames, resolveScene } from './resolve-scene'
import { applyLayoutConstraints } from './layout-constraints'
import { snapshotIfTypeChanged, commitCrossTypeFade, clearCrossTypeMarker } from './cross-type-fade'
import { drawEmptyColumn, findEmptyColumn } from './empty-column'
import { keepPlayerFocus } from './player-focus'
import { applyPostRender } from './post-render'
import { buildChartAccessibility } from './chart-a11y'
import { redrawOnFrameChange } from '../charts/frame/frame'
import { getChart } from '../charts/registry'
import { resetAxesOnChartTypeChange } from '../charts/axis/axis-service'
import { buildChartOptions, contrastOverlayColors } from '../charts/chart-helpers'
import { resolveBackgroundColor } from '../charts/contrast'
import { getSceneTransition } from '../transitions'
import { getDefaultTransitionMs } from '../charts/motion'
import { ChartType } from '../enums'

export function renderChart(
  container: HTMLElement,
  definition: ChartDefinition,
  options: RenderOptions = {},
): void {
  const draw = (drawOptions: RenderOptions) => {
    keepPlayerFocus(container)
    keepMapFocus(container, () => drawChart(container, definition, drawOptions))
  }
  draw(options)
  const redrawOptions = { ...options, transition: false }
  redrawOnFrameChange(container, () => draw(redrawOptions))
}

function drawChart(
  container: HTMLElement,
  definition: ChartDefinition,
  options: RenderOptions,
): void {
  // A plain re-render landing mid-tween (a resize, say) retargets the tween
  // from where the marks are instead of snapping them to the end state.
  const transition = !!options.transition || getSceneTransition(container).state === 'animating'
  if (!transition) {
    // Cancel any in-flight scene transition before wiping the DOM, otherwise its
    // element-bound tweens keep ticking against detached nodes and the
    // orchestrator stays `animating` (so the next featureJoin snaps instead of
    // buffering). interrupt() is idempotent/safe when idle.
    getSceneTransition(container).interrupt()
    container.replaceChildren()
    clearCrossTypeMarker(container)
  }

  // S8: stripColors must strip color keys from BOTH `properties` (the raw AST
  // pass-through) AND `options` (the pre-resolved chart-type options), because
  // resolveScene prefers `def.options` when present.
  let filteredDef: ChartDefinition = definition
  if (options.stripColors) {
    const next: ChartDefinition = { ...definition }
    if (definition.properties) {
      next.properties = definition.properties.filter(p => p.key !== 'colors' && p.key !== 'colorPalette')
    }
    if (definition.options) {
      const { colors: _colors, colorPalette: _colorPalette, ...rest } = definition.options as Record<string, unknown>
      next.options = rest
    }
    filteredDef = next
  }

  const state = resolveScene(filteredDef, options.sceneIndex)

  // S4: even with transition=true, an empty data set must clear stale DOM.
  // Without this, a previous chart would linger when scenes/state cycle into
  // an empty-data state. A map can hold markers only, so it needs no data.
  if (definition.data.labels.length === 0 && state.chartType !== ChartType.Map) {
    if (transition) {
      getSceneTransition(container).interrupt()
      container.replaceChildren()
      clearCrossTypeMarker(container)
    }
    return
  }

  const layout = applyLayoutConstraints(container, filteredDef.properties, options)

  const renderer = getChart(state.chartType)
  if (!renderer) {
    return
  }

  resetAxesOnChartTypeChange(container, state.chartType)

  const overlay = snapshotIfTypeChanged(container, state.chartType, transition)
  if (overlay) {
    container.replaceChildren()
  }

  const bg = resolveBackgroundColor(container)
  const chartOpts = buildChartOptions(state.options, bg, state.chartType)

  // Frame: thumbnail mode strips frame entirely (null = frameless).
  // Otherwise: always produce a frame with at least padding so the .bc-frame
  // element exists for theme class application and consistent styling, even
  // for BPCs that set no title/description/etc.
  let frame: FrameOptions | null
  if (options.thumbnail) {
    frame = null
  }
  else {
    const padding = state.frame?.padding ?? options.padding ?? '16px'
    const hasScenes = state.frame?.hasScenes ?? !!definition.scenes?.length
    frame = { ...(state.frame ?? {}), padding, data: state.data, hasScenes }
  }

  const orch = getSceneTransition(container)
  if (transition) {
    orch.beginCommit()
  }

  const theme = options.theme ?? state.theme
  const sharesScale = state.chartType === ChartType.Map && hasSharedScale(state.layers)
  const frames = sharesScale ? definition.mapFrames ?? resolveMapFrames(filteredDef) : undefined
  // A copy, as the map caches what it reads from this list and the caller may change its own.
  const mapFrames = frames?.slice()

  const renderOptions: ChartOptions = {
    frame,
    sort: state.sort,
    ...chartOpts,
    theme,
    sceneIndex: options.sceneIndex,
    // Resolved sortMode (a sort transform, else an explicit property, scene
    // before chart) wins over the option passthrough, without clobbering it
    // when nothing resolved.
    sortMode: state.sortMode ?? chartOpts.sortMode,
    colorizes: state.colorizes.length > 0 ? state.colorizes : undefined,
    highlights: state.highlights.length > 0 ? state.highlights : undefined,
    areaFills: state.areaFills.length > 0 ? state.areaFills : undefined,
    layers: state.layers,
    mapFrames,
    overlays: state.overlays.length > 0 ? contrastOverlayColors(state.overlays, state.options, bg) : undefined,
    annotations: state.annotations.length > 0 ? state.annotations : undefined,
    seriesOverrides: state.seriesOverrides.length > 0 ? state.seriesOverrides : undefined,
  }
  renderer(container, state.data, renderOptions, transition)

  const emptyColumn = findEmptyColumn(state.chartType, state.data, renderOptions)
  if (emptyColumn !== undefined) {
    drawEmptyColumn(container, emptyColumn)
  }

  if (transition) {
    // Run the orchestrator clock at the per-renderer mark duration so every
    // feature (marks, frame geometry, annotations) eases together.
    orch.commit({ duration: getDefaultTransitionMs(), mode: options.transitionMode })
  }

  const { bcMapParts } = container as MapContainer
  applyPostRender(container, {
    theme,
    accessibility: buildChartAccessibility(state.chartType, frame, state.data, state.overlays, state.options.stackMode, bcMapParts),
  }, layout)
  commitCrossTypeFade(container, state.chartType, overlay)
}
