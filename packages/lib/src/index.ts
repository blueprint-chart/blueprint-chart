// Enums
export {
  ChartType,
  AxisDirection,
  ScaleType,
  GridStyle,
  LabelPosition,
  LabelRotation,
  TickPosition,
  FrameSizing,
  CompassDirection,
  AnnotationLineStyle,
  StrokeStyle,
  AnnotationKind,
  RangeAnchor,
  Orientation,
  SymbolShape,
  SymbolShowOn,
  SymbolStyle,
  SortDirection,
  SortMode,
  DotStyle,
  ArrowDirection,
  LegendPosition,
  Anchor,
  ValueLabelPosition,
  CrosshairDirection,
  CrosshairStyle,
  StackMode,
  LineStyle,
  ChartOptionType,
  DirectLabelMode,
  Interpolation,
  DslNodeType,
  TransformType,
  FilterCondition,
  ParseOperationCategory,
} from './enums'
export { ANNOTATION_KIND_KEYWORD } from './enums'

// Charts
export type {
  ChartData,
  ChartOptions,
  ChartRenderer,
  ChartOptionDef,
  ChartTypeOptions,
  ChartTypeOptionKey,
  ColorizeConfig,
  HighlightConfig,
  AxisOptions,
  FrameOptions,
  AreaFillConfig,
  LayerConfig,
  MapFrame,
  OverlayConfig,
  AnnotationConfig,
  PointAnnotationConfig,
  RangeAnnotationConfig,
  FreeAnnotationConfig,
  AnnotationLineConfig,
  LineSymbolConfig,
  SeriesOverride,
  Margin,
} from './charts/types'

export { createFrame } from './charts/frame/frame'
export type { FrameElements } from './charts/frame/frame'

export { createCanvas } from './charts/canvas/canvas'
export type { CanvasElements } from './charts/canvas/canvas'

export { renderVerticalAxis } from './charts/axis/vertical-axis'
export { renderHorizontalAxis } from './charts/axis/horizontal-axis'

export { renderLegend } from './charts/legend/legend'

export { registerChart, getChart, getChartOptions, listCharts } from './charts/registry'

export { parseData, buildChartOptions, contrastOverlayColors } from './charts/chart-helpers'
export { parseNumericCell, stripDigitGroupSpaces } from './charts/number-parse'
export { resolveScatterMapping, numericColumns, MAPPING_NONE, type ScatterMapping } from './charts/types/scatter/mapping'
export { resolveDotPlotMapping, detectRangeColumn, type DotPlotMapping, type DotPlotMode, type ResolvedDotPlot } from './charts/types/dot-plot/mapping'
export { matchRegions, suggestRegions, type MatchResult, type RegionSuggestion } from './charts/types/map/match'
export { addLeftOff, leftOffLabels, withoutLeftOff } from './charts/types/map/left-off'
export { suggestBasemap, type BasemapSuggestion } from './charts/types/map/suggest-basemap'
export { matchRows } from './charts/types/map/regions'
export { loadRowNotices } from './charts/types/map/row-notices'
export { columnValues } from './charts/types/map/columns'
export { configureMapSources, type MapSources } from './charts/types/map/asset-store'
export { CORE_BASEMAPS, findBasemapEntry, geometryName, inlineBasemap, loadBasemap, type Basemap, type BasemapEntry, type MatchKey } from './charts/types/map/basemaps'
export { DEFAULT_BASEMAP, hasSharedScale, parseInRange, parseLonLat, readMapConfig, ZOOM_RANGE } from './charts/types/map/config'
export { getReaderView, setReaderView, MAP_VIEW_EVENT, type MapViewDetail, type ReaderView } from './charts/types/map/interaction'
export { MAP_RETRY_EVENT } from './charts/types/map/failure'
export { mapLonLatAt, retryMap } from './charts/types/map/map'
export { loadCatalog, searchCatalog, type CatalogEntry } from './charts/types/map/catalog'
export { listMarkerIcons, MARKER_ICONS } from './charts/types/map/marker-icons'
export { importGeometry, geometryFeatures, GeometryImportError, type ImportedGeometry } from './charts/types/map/upload'
export { OVERLAY_CHART_TYPES, OVERLAY_KEY_CHART_TYPES, OVERLAY_SERIES_CHART_TYPES } from './charts/overlays/overlays'

// Recommendations
export { recommendCharts } from './recommendations/recommend'
export { classifyIntent } from './recommendations/intent'
export { shapeOf } from './recommendations/shape'
export type { ChartRecommendation, RecommendationFitness, ColumnType, Intent, ShapeSignature } from './recommendations/types'

export { getChartTypeDefaults, resolveChartTypeOptions } from './charts/resolve'
export { resolveBarGapPadding, DEFAULT_BAR_GAP } from './charts/scale-helpers'
export { DEFAULT_COLORS, resolvePalette, listPalettes } from './charts/palettes'
export type { PaletteEntry } from './charts/palettes'
export { listThemes } from './charts/themes'
export type { ThemeEntry } from './charts/themes'

export { resolveSeriesColor, resolveSeriesInterpolation, isSeriesHidden } from './charts/series-helpers'
export { resolveBackgroundColor, adjustColorsForBackground, wcagContrastRatio, wcagLevel } from './charts/contrast'
export { getTransitionDuration, snapshotForFadeOut, commitFadeOut, fadeIn } from './charts/motion'
export { getCachedChart } from './charts/transition-cache'
export { getCvdFilterId, createCvdSvgFilter, simulateCvdColor, checkCvdColors } from './charts/colorblind'
export type { CvdType, CvdIssue } from './charts/colorblind'

// DSL
export { parse } from './dsl/parser'
export { serialize, compactSerialize, compactSerializeDeep } from './dsl/serializer'
export { quoteDslString, unescapeDslString } from './dsl/quoting'
export { toBool } from './dsl/converter'
export { DEFAULT_SCENE_DURATION, SCENE_DURATION_MIN, SCENE_DURATION_MAX, readPlaybackSettings, createPlayback, onceVisible } from './runtime/playback'
export type { PlaybackSettings, PlaybackOptions, Playback } from './runtime/playback'
export { prefersReducedMotion } from './charts/motion'
export { propertyMap, extractChartTypeOptions, dataEntriesToString, extractSceneOverrides, convertColorizes, convertHighlights, convertAreaFills, convertLayers, convertOverlays, convertAnnotations, convertSeriesOverrides } from './dsl/converter'
export type { AnnotationNode, PointAnnotationNode, RangeAnnotationNode, FreeAnnotationNode, AreaFillNode, ChartNode, DataNode, ColorizeNode, HighlightNode, LayerNode, OverlayNode, PropertyNode, SceneNode, SeriesNode, TransformNode } from './dsl/types'
export { LAYER_KEYS, LAYER_KINDS } from './dsl/layer-keys'
export type { LayerKind } from './dsl/layer-keys'
export { validateChart } from './dsl/validate'
export type { ValidationIssue, ValidationResult } from './dsl/validate'

// Data transforms
export {
  TRANSFORM_TYPES,
  applyTransformSteps,
  applyTransformNodes,
  applyTransformNodesToChartData,
  transformNodesToSteps,
  transformValue,
  parseOperations,
  parseOperationMap,
  isTypeCompatible,
  getOutputType,
  NULL_VALUE,
  parseBpcData,
  serializeTableData,
  chartDataToTable,
  detectColumnTypes,
  cleanNumericValue,
  isDateValue,
  isNumberValue,
} from './transforms'
export type { ParseOperation, TransformResult, TransformStep } from './transforms'

// Samples
export { samples } from './samples'
export type { ChartSample } from './samples'

// Unified render API
export { renderBpc, renderChart, keepPlayerFocus, astToDefinition, mergeLayers, resolveScene, sceneOverlays, repeatVisible, render } from './render'
export type { ChartDefinition, RenderOptions, ResolvedChartState, ChartHandle, RenderApiOptions, OutputOptions } from './render'
export { settleAssets } from './render/assets'
export { ChartParseError, PngBrowserUnsupportedError, MissingNodeRenderDepsError } from './render'
export { buildFrameSvg, inlineThemeColors, removeForbiddenCharacters } from './render'
export type { FrameSvgLayout, FrameSvgTextBlock, FrameSvgPlot, ChartAccessibility } from './render'

// Runtime
export { buildSrcdoc } from './runtime/runtime'
export { RESIZE_MESSAGE } from './runtime/messages'

// Transitions (orchestrator, feature-join primitive, snapshot helper)
export {
  SceneTransition,
  getSceneTransition,
  featureJoin,
  snapshotLiveAttrs,
  BC_TRANSITION_NAME,
} from './transitions'
export type {
  CommitOptions,
  TransitionMode,
  SceneTransitionState,
  FeatureRole,
  FeatureJoinConfig,
  AttrMap,
  AttrValue,
} from './transitions'
