import type {
  AxisDirection,
  ScaleType,
  GridStyle,
  LabelPosition,
  LabelRotation,
  TickPosition,
  FrameSizing,
  AnnotationKind,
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
  ChartOptionType,
} from '../enums'

import type {
  CompassDirection,
  AnnotationLineStyle,
  StrokeStyle,
  RangeAnchor,
} from '../enums'
import type { MapLegendPosition } from './types/map/legend'

// Re-export enums that were previously exported as type aliases from this module
export {
  CompassDirection,
  AnnotationLineStyle,
  StrokeStyle,
  RangeAnchor,
  LineStyle,
} from '../enums'

export interface ChartData {
  labels: string[]
  values: number[]
  series?: { name: string, values: number[] }[]
  textColumns?: { name: string, values: (string | undefined)[] }[]
}

export interface ColorizeConfig {
  target: string
  color: string
  label?: string
  /** Written as `highlight "<target>" { … }` in BPC. */
  fromHighlight?: boolean
}

export interface HighlightConfig {
  target: string
}

/**
 * An axis range bound. A string keeps the raw DSL value so each axis can parse
 * it in its own unit space: a number on a value axis, a date on a
 * date-detected category axis.
 */
export interface AxisRange {
  min?: number | string
  max?: number | string
}

export interface AxisOptions {
  direction?: AxisDirection
  scaleType?: ScaleType
  range?: AxisRange
  ticks?: number[]
  showAxis?: boolean
  showTicks?: boolean
  gridStyle?: GridStyle
  gridWidth?: number
  numberFormat?: string
  tickPosition?: TickPosition
  labelPosition?: LabelPosition
  labelRotation?: LabelRotation
  topPadding?: number
  width?: number
  zeroY?: number
  tickFormat?: (label: string) => string
}

export interface FrameOptions {
  title?: string
  description?: string
  altText?: string
  byline?: string
  note?: string
  source?: string
  sourceUrl?: string
  /** Shown after the source, outside of its link. */
  mapCredit?: string
  sizing?: FrameSizing
  aspectRatio?: number
  padding?: string
  transparentBackground?: boolean
  getTheData?: boolean
  data?: ChartData
  /** Whether the chart has scenes, whose buttons stand below the source. */
  hasScenes?: boolean
}

export interface AreaFillConfig {
  from: string
  to: string
  color?: string
  negativeColor?: string
  opacity?: number
  interpolation?: string
}

/** One map layer block. A percentage value keeps its sign: `size = 25%` gives `'25%'`. */
export interface LayerConfig {
  kind: string
  target?: string
  props: Record<string, string | number>
}

export interface OverlayConfig {
  columns: string[]
  title?: string
  color?: string
  opacity?: number
  pattern?: 'solid' | 'stripes' | 'whisker'
  hidden?: boolean
  muteIfCrosses?: number
  aboveColor?: string
  belowColor?: string
  aboveTitle?: string
  belowTitle?: string
  bar?: string
  /** How many extra scenes this overlay carries into, or 'always'. Absent: its own frame only. */
  repeat?: number | 'always'
}

export interface AnnotationLineConfig {
  anchorDirection?: CompassDirection
  textOffsetX?: number
  textOffsetY?: number
  showLine?: boolean
  lineStyle?: AnnotationLineStyle
  lineWeight?: number
  showArrow?: boolean
  lineTargetDistance?: number
  showCircle?: boolean
  circleSize?: number
  circleStyle?: StrokeStyle
  circleColor?: string
}

interface AnnotationBase {
  /** Author-supplied stable identifier (`id = "..."` in the DSL). */
  id?: string
  /** Internal transition-matching key, assigned during scene resolution. Never author-supplied. */
  key?: string
  /** How many scenes this annotation lives for: a positive integer count, or 'always'. Defaults to 1. */
  repeat?: number | 'always'
  text?: string
  textColor?: string
  textOutline?: boolean
  maxWidth?: number | string
}

export interface PointAnnotationConfig extends AnnotationBase, AnnotationLineConfig {
  kind: AnnotationKind.Point
  text: string
  target: string
}

export interface RangeAnnotationConfig extends AnnotationBase {
  kind: AnnotationKind.Range
  orientation?: Orientation
  direction?: CompassDirection
  start: number | string
  end: number | string
  startAnchor?: RangeAnchor
  endAnchor?: RangeAnchor
  bgOpacity?: number
  bgColor?: string
}

export interface FreeAnnotationConfig extends AnnotationBase {
  kind: AnnotationKind.Free
  text: string
  x: number | string
  y: number | string
}

export type AnnotationConfig = PointAnnotationConfig | RangeAnnotationConfig | FreeAnnotationConfig

export interface LineSymbolConfig {
  symbol?: SymbolShape
  showOn?: SymbolShowOn
  style?: SymbolStyle
  size?: number
  opacity?: number
}

export interface SeriesOverride {
  name: string
  color?: string
  showOutline?: boolean
  interpolation?: string
  lineWidth?: number
  dash?: string
  labelMode?: string
  labelText?: string
  valueLabels?: boolean | 'percent'
  lineSymbols?: boolean
  symbolShape?: string
  symbolShowOn?: string
  symbolStyle?: string
  symbolSize?: number
  symbolOpacity?: number
  opacity?: number
  hidden?: boolean
  connectGaps?: boolean
}

/** What a map shows at one step of its story. */
export interface MapFrame {
  data: ChartData
  layers: LayerConfig[]
}

export interface ChartOptions {
  frame?: FrameOptions | null
  /** The frame only gets the class of its theme once the chart is drawn. */
  theme?: string
  /** Undefined outside of a scene. */
  sceneIndex?: number
  verticalAxis?: AxisOptions
  horizontalAxis?: AxisOptions
  sort?: SortDirection
  sortMode?: SortMode
  sortSeries?: string
  sortReverse?: boolean
  colorizes?: ColorizeConfig[]
  highlights?: HighlightConfig[]
  colors?: string[]
  interpolation?: string
  legend?: boolean
  /** Corners are for maps only. */
  legendPosition?: LegendPosition | MapLegendPosition
  legendAnchor?: Anchor
  directLabelling?: string | boolean
  directLabelAnchor?: Anchor
  areaFill?: boolean
  areaFillOpacity?: number
  areaFillBaseline?: 'bottom' | 'zero'
  areaFills?: AreaFillConfig[]
  layers?: LayerConfig[]
  /** The chart and all its scenes, for the map layers that share one color scale. */
  mapFrames?: MapFrame[]
  overlays?: OverlayConfig[]
  stacked?: boolean
  stackPercent?: boolean
  areaSortMode?: string
  areaLines?: boolean
  valueLabels?: boolean | 'percent'
  valueLabelPosition?: ValueLabelPosition
  valueLabelPoints?: SymbolShowOn | 'everyN'
  valueLabelEvery?: number
  tooltips?: boolean
  crosshair?: boolean
  crosshairDirection?: CrosshairDirection
  crosshairStyle?: CrosshairStyle
  crosshairColor?: string
  lineSymbols?: LineSymbolConfig
  annotations?: AnnotationConfig[]
  seriesOverrides?: SeriesOverride[]
  displayAsPercentage?: boolean
  showTotal?: boolean
  centerLabel?: string
  centerSlice?: string
  centerText?: string
  totalLabel?: string
  showLabels?: boolean
  showValues?: boolean
  sliceMax?: number
  sliceGroupLabel?: string
  autoContrast?: boolean
  allowDarkMode?: boolean
  swapLabelValue?: boolean
  barBackground?: boolean
  barSeparators?: boolean
  barGap?: number
  connectedColumns?: boolean
  connectionsOpacity?: number
  negativeColor?: string
  stackMode?: StackMode
  edgePadding?: boolean
  connectGaps?: boolean
  waterfall?: boolean
  waterfallTotal?: boolean
  sharedScale?: boolean
  categoryLabelLine?: boolean
  x?: string
  y?: string
  size?: string
  group?: string
  trend?: string
  dotStyle?: DotStyle
  low?: string
  high?: string
  arrows?: ArrowDirection
  dotLabels?: 'both' | 'start' | 'end' | 'difference' | 'change'
  basemap?: string
  projection?: string
  crop?: string
  center?: string
  zoom?: string
  fit?: string
  clip?: string
  tilt?: string
  leaveOff?: string
  tiles?: string
  relief?: boolean
  buildings?: boolean
  scaleBar?: boolean
  interactive?: boolean
  rowNotice?: boolean
}

export type ChartRenderer = (
  container: HTMLElement,
  data: ChartData,
  options: ChartOptions,
  transition?: boolean,
) => void

export interface ChartOptionDef {
  key: string
  type: ChartOptionType
  label: string
  default?: unknown
  choices?: { value: string, text: string }[]
  placeholder?: string
}

export interface Margin {
  top: number
  right: number
  bottom: number
  left: number
}

export interface ChartTypeOptions {
  colors: string[]
  colorPalette: string
  interpolation: string
  legend: boolean
  legendPosition: string
  legendAnchor: string
  directLabelling: string
  directLabelAnchor: string
  showVerticalAxis: boolean
  verticalAxisDirection: string
  showVerticalTicks: boolean
  verticalGridStyle: GridStyle
  verticalNumberFormat: string
  showHorizontalAxis: boolean
  showHorizontalTicks: boolean
  horizontalGridStyle: GridStyle
  horizontalNumberFormat: string
  verticalScaleType: ScaleType
  horizontalScaleType: ScaleType
  verticalLabelPosition: string
  verticalRangeMin: string
  verticalRangeMax: string
  verticalTickValues: string
  horizontalLabelPosition: string
  horizontalLabelRotation: string
  horizontalRangeMin: string
  horizontalRangeMax: string
  horizontalTickValues: string
  valueLabels: boolean | 'percent'
  valueLabelPosition: string
  valueLabelPoints: string
  valueLabelEvery: string
  tooltips: boolean
  crosshair: boolean
  crosshairDirection: string
  crosshairStyle: string
  crosshairColor: string
  lineSymbols: boolean
  lineSymbolShape: string
  lineSymbolShowOn: string
  lineSymbolStyle: string
  lineSymbolSize: string
  lineSymbolOpacity: string
  displayAsPercentage: boolean
  showTotal: boolean
  centerLabel: string
  centerSlice: string
  centerText: string
  totalLabel: string
  showLabels: boolean
  showValues: boolean
  swapLabelValue: boolean
  sliceMax: string
  sliceGroupLabel: string
  autoContrast: boolean
  allowDarkMode: boolean
  sortMode: SortMode
  sortSeries: string
  sortReverse: boolean
  barBackground: boolean
  barSeparators: boolean
  barGap: string
  connectedColumns: boolean
  connectionsOpacity: string
  negativeColor: string
  stackMode: string
  stacked: boolean
  stackPercent: boolean
  areaSortMode: string
  areaLines: boolean
  areaFill: boolean
  areaFillOpacity: string
  areaFillBaseline: string
  edgePadding: boolean
  connectGaps: boolean
  waterfall: boolean
  waterfallTotal: boolean
  sharedScale: boolean
  categoryLabelLine: boolean
  x: string
  y: string
  size: string
  group: string
  trend: string
  dotStyle: DotStyle
  low: string
  high: string
  arrows: ArrowDirection
  dotLabels: string
  basemap: string
  projection: string
  crop: string
  center: string
  zoom: string
  fit: string
  clip: string
  tilt: string
  leaveOff: string
  tiles: string
  relief: boolean
  buildings: boolean
  scaleBar: boolean
  interactive: boolean
  rowNotice: boolean
}

export type ChartTypeOptionKey = keyof ChartTypeOptions
