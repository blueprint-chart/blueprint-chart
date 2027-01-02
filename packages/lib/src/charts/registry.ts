import type { ChartOptionDef, ChartRenderer } from './types'
import {
  ChartType,
  ChartOptionType,
  GridStyle,
  LegendPosition,
  Anchor,
  DirectLabelMode,
  ValueLabelPosition,
  CrosshairDirection,
  CrosshairStyle,
  SymbolShape,
  SymbolShowOn,
  SymbolStyle,
  SortMode,
  DotStyle,
  ArrowDirection,
  StackMode,
  SortDirection,
  Interpolation,
  ScaleType,
  LabelPosition,
  LabelRotation,
  AxisDirection,
} from '../enums'
import { listPalettes } from './palettes'
import { DEFAULT_BAR_GAP } from './scale-helpers'
import { render as barVertical } from './types/bar-vertical/bar-vertical'
import { render as barHorizontal } from './types/bar-horizontal/bar-horizontal'
import { render as barMulti } from './types/bar-multi/bar-multi'
import { render as line } from './types/line/line'
import { render as lineMulti } from './types/line-multi/line-multi'
import { render as donut } from './types/donut/donut'
import { render as pie } from './types/pie/pie'
import { render as area } from './types/area/area'
import { render as areaStacked } from './types/area-stacked/area-stacked'
import { render as columnStacked } from './types/column-stacked/column-stacked'
import { render as barStacked } from './types/bar-stacked/bar-stacked'
import { render as barSplit } from './types/bar-split/bar-split'
import { render as barGrouped } from './types/bar-grouped/bar-grouped'
import { render as scatter } from './types/scatter/scatter'
import { render as dotPlot } from './types/dot-plot/dot-plot'
import { render as map } from './types/map/map'
import { DEFAULT_BASEMAP } from './types/map/config'

interface ChartRegistryEntry {
  renderer: ChartRenderer
  options: ChartOptionDef[]
}

const registry = new Map<string, ChartRegistryEntry>()

export function registerChart(name: string, renderer: ChartRenderer, options: ChartOptionDef[]): void {
  registry.set(name, { renderer, options })
}

export function getChart(name: string): ChartRenderer | undefined {
  return registry.get(name)?.renderer
}

export function getChartOptions(name: string): ChartOptionDef[] {
  return registry.get(name)?.options ?? []
}

export function listCharts(): string[] {
  return Array.from(registry.keys())
}

// Shared option definitions
const GRID_STYLE_CHOICES = [
  { value: GridStyle.Solid, text: 'Solid' },
  { value: GridStyle.Dashed, text: 'Dashed' },
  { value: GridStyle.Dotted, text: 'Dotted' },
  { value: GridStyle.None, text: 'None' },
]

const colorsOpt: ChartOptionDef = { key: 'colors', type: ChartOptionType.Colors, label: 'Colors' }
const paletteOpt: ChartOptionDef = {
  key: 'colorPalette',
  type: ChartOptionType.Select,
  label: 'Color palette',
  default: 'Blueprint',
  choices: [
    { value: '', text: 'Custom' },
    ...listPalettes().map(p => ({ value: p.name, text: p.label })),
  ],
}
const autoContrastOpt: ChartOptionDef = { key: 'autoContrast', type: ChartOptionType.Boolean, label: 'Auto-adjust contrast', default: false }
const allowDarkModeOpt: ChartOptionDef = { key: 'allowDarkMode', type: ChartOptionType.Boolean, label: 'Allow dark mode', default: true }
const legendOpt: ChartOptionDef = { key: 'legend', type: ChartOptionType.Boolean, label: 'Show legend', default: true }

const legendPositionOpt: ChartOptionDef = {
  key: 'legendPosition',
  type: ChartOptionType.Select,
  label: 'Legend position',
  default: LegendPosition.Top,
  choices: [
    { value: LegendPosition.Top, text: 'Top' },
    { value: LegendPosition.Bottom, text: 'Bottom' },
    { value: LegendPosition.Left, text: 'Left' },
    { value: LegendPosition.Right, text: 'Right' },
  ],
}

const mapLegendPositionOpt: ChartOptionDef = {
  ...legendPositionOpt,
  choices: [
    ...legendPositionOpt.choices!,
    { value: 'top-left', text: 'Top left' },
    { value: 'top-right', text: 'Top right' },
    { value: 'bottom-left', text: 'Bottom left' },
    { value: 'bottom-right', text: 'Bottom right' },
  ],
}

const legendAnchorOpt: ChartOptionDef = {
  key: 'legendAnchor',
  type: ChartOptionType.Select,
  label: 'Legend anchor',
  default: Anchor.Start,
  choices: [
    { value: Anchor.Start, text: 'Start' },
    { value: Anchor.Middle, text: 'Middle' },
    { value: Anchor.End, text: 'End' },
  ],
}

const directLabellingOpt: ChartOptionDef = {
  key: 'directLabelling',
  type: ChartOptionType.Select,
  label: 'Direct labelling',
  default: DirectLabelMode.Off,
  choices: [
    { value: DirectLabelMode.Off, text: 'Off' },
    { value: DirectLabelMode.Auto, text: 'Auto' },
    { value: DirectLabelMode.Outside, text: 'Outside' },
    { value: DirectLabelMode.Inside, text: 'Inside' },
  ],
}
const directLabelAnchorOpt: ChartOptionDef = {
  key: 'directLabelAnchor',
  type: ChartOptionType.Select,
  label: 'Label anchor',
  default: Anchor.Middle,
  choices: [
    { value: Anchor.Start, text: 'Start' },
    { value: Anchor.Middle, text: 'Middle' },
    { value: Anchor.End, text: 'End' },
  ],
}
const valueLabelsOpt: ChartOptionDef = { key: 'valueLabels', type: ChartOptionType.Boolean, label: 'Value labels', default: false }
const valueLabelPositionOpt: ChartOptionDef = {
  key: 'valueLabelPosition',
  type: ChartOptionType.Select,
  label: 'Label position',
  default: ValueLabelPosition.Auto,
  choices: [
    { value: ValueLabelPosition.Auto, text: 'Auto' },
    { value: ValueLabelPosition.Outside, text: 'Outside' },
    { value: ValueLabelPosition.Inside, text: 'Inside' },
  ],
}
const tooltipsOpt: ChartOptionDef = { key: 'tooltips', type: ChartOptionType.Boolean, label: 'Tooltips', default: false }
const crosshairOpt: ChartOptionDef = { key: 'crosshair', type: ChartOptionType.Boolean, label: 'Crosshair', default: false }
const crosshairDirectionOpt: ChartOptionDef = {
  key: 'crosshairDirection',
  type: ChartOptionType.Select,
  label: 'Crosshair direction',
  default: CrosshairDirection.Both,
  choices: [
    { value: CrosshairDirection.Both, text: 'Both' },
    { value: CrosshairDirection.Vertical, text: 'Vertical' },
    { value: CrosshairDirection.Horizontal, text: 'Horizontal' },
  ],
}
const crosshairStyleOpt: ChartOptionDef = {
  key: 'crosshairStyle',
  type: ChartOptionType.Select,
  label: 'Crosshair style',
  default: CrosshairStyle.Dashed,
  choices: [
    { value: CrosshairStyle.Solid, text: 'Solid' },
    { value: CrosshairStyle.Dashed, text: 'Dashed' },
    { value: CrosshairStyle.Dotted, text: 'Dotted' },
  ],
}
const crosshairColorOpt: ChartOptionDef = { key: 'crosshairColor', type: ChartOptionType.Text, label: 'Crosshair color', default: '#999', placeholder: '#999' }
const valueLabelPointsOpt: ChartOptionDef = {
  key: 'valueLabelPoints',
  type: ChartOptionType.Select,
  label: 'Show on',
  default: SymbolShowOn.All,
  choices: [
    { value: SymbolShowOn.All, text: 'All' },
    { value: SymbolShowOn.FirstLast, text: 'First & last' },
    { value: SymbolShowOn.Last, text: 'Last' },
    { value: 'everyN', text: 'Every N' },
  ],
}
const valueLabelEveryOpt: ChartOptionDef = { key: 'valueLabelEvery', type: ChartOptionType.Text, label: 'Every', default: '2', placeholder: '2' }
const lineSymbolsOpt: ChartOptionDef = { key: 'lineSymbols', type: ChartOptionType.Boolean, label: 'Show line symbols', default: false }
const lineSymbolShapeOpt: ChartOptionDef = {
  key: 'lineSymbolShape',
  type: ChartOptionType.Select,
  label: 'Symbol',
  default: SymbolShape.Circle,
  choices: [
    { value: SymbolShape.Circle, text: 'Circle' },
    { value: SymbolShape.Square, text: 'Square' },
    { value: SymbolShape.Diamond, text: 'Diamond' },
    { value: SymbolShape.Triangle, text: 'Triangle Up' },
    { value: SymbolShape.TriangleDown, text: 'Triangle Down' },
    { value: SymbolShape.Cross, text: 'Cross' },
    { value: SymbolShape.Star, text: 'Star' },
  ],
}
const lineSymbolShowOnOpt: ChartOptionDef = {
  key: 'lineSymbolShowOn',
  type: ChartOptionType.Select,
  label: 'Show on',
  default: SymbolShowOn.FirstLast,
  choices: [
    { value: SymbolShowOn.FirstLast, text: 'First & Last' },
    { value: SymbolShowOn.First, text: 'First' },
    { value: SymbolShowOn.Last, text: 'Last' },
    { value: SymbolShowOn.All, text: 'All' },
  ],
}
const lineSymbolStyleOpt: ChartOptionDef = {
  key: 'lineSymbolStyle',
  type: ChartOptionType.Select,
  label: 'Style',
  default: SymbolStyle.Filled,
  choices: [
    { value: SymbolStyle.Filled, text: 'Filled' },
    { value: SymbolStyle.Hollow, text: 'Hollow' },
  ],
}
const lineSymbolSizeOpt: ChartOptionDef = { key: 'lineSymbolSize', type: ChartOptionType.Text, label: 'Size', default: '3.5', placeholder: '3.5' }
const lineSymbolOpacityOpt: ChartOptionDef = { key: 'lineSymbolOpacity', type: ChartOptionType.Text, label: 'Opacity', default: '1', placeholder: '1' }

const sortModeOpt: ChartOptionDef = {
  key: 'sortMode',
  type: ChartOptionType.Select,
  label: 'Sort mode',
  default: SortMode.None,
  choices: [
    { value: SortMode.None, text: 'None' },
    { value: SortMode.Total, text: 'By total' },
    { value: SortMode.WithinGroups, text: 'Within groups' },
  ],
}
const barSortModeOpt: ChartOptionDef = {
  ...sortModeOpt,
  choices: [...sortModeOpt.choices!, { value: SortMode.Series, text: 'By series' }],
}
const sortSeriesOpt: ChartOptionDef = { key: 'sortSeries', type: ChartOptionType.Select, label: 'Sort by series', default: '' }
const sortReverseOpt: ChartOptionDef = { key: 'sortReverse', type: ChartOptionType.Boolean, label: 'Reverse order', default: false }
const barSortOpts = [barSortModeOpt, sortSeriesOpt, sortReverseOpt]

const edgePaddingOpt: ChartOptionDef = { key: 'edgePadding', type: ChartOptionType.Boolean, label: 'Edge padding', default: false }
const connectGapsOpt: ChartOptionDef = { key: 'connectGaps', type: ChartOptionType.Boolean, label: 'Connect gaps', default: false }
const waterfallOpt: ChartOptionDef = { key: 'waterfall', type: ChartOptionType.Boolean, label: 'Waterfall', default: false }
const waterfallTotalOpt: ChartOptionDef = { key: 'waterfallTotal', type: ChartOptionType.Boolean, label: 'Waterfall total', default: false }

const barBackgroundOpt: ChartOptionDef = { key: 'barBackground', type: ChartOptionType.Boolean, label: 'Bar background', default: false }
const barGapOpt: ChartOptionDef = { key: 'barGap', type: ChartOptionType.Text, label: 'Bar gap', default: String(DEFAULT_BAR_GAP), placeholder: String(DEFAULT_BAR_GAP) }
const barSeparatorsOpt: ChartOptionDef = { key: 'barSeparators', type: ChartOptionType.Boolean, label: 'Bar separators', default: false }
const connectedColumnsOpt: ChartOptionDef = { key: 'connectedColumns', type: ChartOptionType.Boolean, label: 'Connected columns', default: false }
const negativeColorOpt: ChartOptionDef = { key: 'negativeColor', type: ChartOptionType.Text, label: 'Negative color', default: '' }
const connectionsOpacityOpt: ChartOptionDef = { key: 'connectionsOpacity', type: ChartOptionType.Text, label: 'Opacity', default: '0.15', placeholder: '0.15' }
const swapLabelValueOpt: ChartOptionDef = { key: 'swapLabelValue', type: ChartOptionType.Boolean, label: 'Swap labels and values', default: false }
const stackModeOpt: ChartOptionDef = {
  key: 'stackMode',
  type: ChartOptionType.Select,
  label: 'Stack mode',
  default: StackMode.Normal,
  choices: [
    { value: StackMode.Normal, text: 'Normal' },
    { value: StackMode.Percent, text: 'Percentage (100%)' },
  ],
}

const sharedScaleOpt: ChartOptionDef = { key: 'sharedScale', type: ChartOptionType.Boolean, label: 'Shared scale', default: false }
const categoryLabelLineOpt: ChartOptionDef = { key: 'categoryLabelLine', type: ChartOptionType.Boolean, label: 'Labels on separate line', default: false }
const displayAsPercentageOpt: ChartOptionDef = { key: 'displayAsPercentage', type: ChartOptionType.Boolean, label: 'Display as percentage', default: false }
const showTotalOpt: ChartOptionDef = { key: 'showTotal', type: ChartOptionType.Boolean, label: 'Show total', default: false }
const showLabelsOpt: ChartOptionDef = { key: 'showLabels', type: ChartOptionType.Boolean, label: 'Show labels', default: true }
const showValuesOpt: ChartOptionDef = { key: 'showValues', type: ChartOptionType.Boolean, label: 'Show values', default: true }
const sliceMaxOpt: ChartOptionDef = { key: 'sliceMax', type: ChartOptionType.Text, label: 'Max slices', default: '6' }
const sliceGroupLabelOpt: ChartOptionDef = { key: 'sliceGroupLabel', type: ChartOptionType.Text, label: 'Group label', default: 'Others', placeholder: 'Others' }

const areaFillOpacityOpt: ChartOptionDef = { key: 'areaFillOpacity', type: ChartOptionType.Text, label: 'Opacity', default: '0.85', placeholder: '0.85' }
const areaFillOpt: ChartOptionDef = { key: 'areaFill', type: ChartOptionType.Boolean, label: 'Area fill', default: false }
const areaFillBaselineOpt: ChartOptionDef = {
  key: 'areaFillBaseline',
  type: ChartOptionType.Select,
  label: 'Fill to',
  default: 'bottom',
  choices: [
    { value: 'bottom', text: 'Plot bottom' },
    { value: 'zero', text: 'Zero' },
  ],
}
const stackedOpt: ChartOptionDef = { key: 'stacked', type: ChartOptionType.Boolean, label: 'Stack areas', default: true }
const stackPercentOpt: ChartOptionDef = { key: 'stackPercent', type: ChartOptionType.Boolean, label: 'Stack to 100%', default: false }
const areaLinesOpt: ChartOptionDef = { key: 'areaLines', type: ChartOptionType.Boolean, label: 'Separate areas with lines', default: true }
const areaSortModeOpt: ChartOptionDef = {
  key: 'areaSortMode',
  type: ChartOptionType.Select,
  label: 'Sort areas',
  default: SortDirection.None,
  choices: [
    { value: SortDirection.None, text: 'Keep order' },
    { value: SortDirection.Ascending, text: 'Smallest first' },
    { value: SortDirection.Descending, text: 'Largest first' },
  ],
}

const interpolationOpt: ChartOptionDef = {
  key: 'interpolation',
  type: ChartOptionType.Select,
  label: 'Line interpolation',
  default: Interpolation.Linear,
  choices: [
    { value: Interpolation.Linear, text: 'Linear' },
    { value: Interpolation.MonotoneX, text: 'Monotone' },
    { value: Interpolation.Step, text: 'Step' },
    { value: Interpolation.StepBefore, text: 'Step (before)' },
    { value: Interpolation.StepAfter, text: 'Step (after)' },
    { value: Interpolation.Basis, text: 'Basis' },
    { value: Interpolation.Cardinal, text: 'Cardinal' },
    { value: Interpolation.CatmullRom, text: 'Catmull-Rom' },
  ],
}

// NYT-style axis defaults per chart type:
// - Bar vertical / bar multi: horizontal grid lines (dashed), no vertical grid
// - Bar horizontal: vertical grid lines (dashed), no horizontal grid
// - Line / line multi: horizontal grid lines (dashed), no vertical grid

const SCALE_TYPE_TEXT: Record<ScaleType, string> = {
  [ScaleType.Linear]: 'Linear',
  [ScaleType.Log]: 'Logarithmic',
  [ScaleType.Symlog]: 'Symmetric log',
}

function scaleTypeChoices(types: ScaleType[]) {
  return types.map(value => ({ value, text: SCALE_TYPE_TEXT[value] }))
}

const LABEL_POSITION_CHOICES = [
  { value: LabelPosition.Auto, text: 'Auto' },
  { value: LabelPosition.Inside, text: 'Inside' },
  { value: LabelPosition.Outside, text: 'Outside' },
  { value: LabelPosition.Off, text: 'Off' },
]

const LABEL_ROTATION_CHOICES = [
  { value: LabelRotation.Auto, text: 'Auto' },
  { value: LabelRotation.Horizontal, text: 'Horizontal' },
  { value: LabelRotation.Vertical, text: 'Vertical' },
]

function axisOpts(defaults: {
  verticalGrid: GridStyle
  horizontalGrid: GridStyle
  showVerticalTicks: boolean
  showHorizontalTicks: boolean
  showVerticalAxis?: boolean
  showHorizontalAxis?: boolean
  valueAxis?: 'vertical' | 'horizontal' | 'both'
  horizontalRange?: boolean
  valueAxisLabelsOff?: boolean
  scaleTypeChoices?: ScaleType[]
}): ChartOptionDef[] {
  const scaleChoices = scaleTypeChoices(defaults.scaleTypeChoices ?? [ScaleType.Linear, ScaleType.Log])
  const verticalValues = defaults.valueAxis === 'vertical' || defaults.valueAxis === 'both'
  const horizontalValues = defaults.valueAxis === 'horizontal' || defaults.valueAxis === 'both'
  return [
    { key: 'showVerticalAxis', type: ChartOptionType.Boolean, label: 'Show vertical axis', default: defaults.showVerticalAxis ?? true },
    { key: 'verticalAxisDirection', type: ChartOptionType.Select, label: 'Vertical axis side', default: AxisDirection.Left, choices: [{ value: AxisDirection.Left, text: 'Left' }, { value: AxisDirection.Right, text: 'Right' }] },
    { key: 'showVerticalTicks', type: ChartOptionType.Boolean, label: 'Show vertical ticks', default: defaults.showVerticalTicks },
    { key: 'verticalLabelPosition', type: ChartOptionType.Select, label: 'Vertical labels', default: (defaults.valueAxisLabelsOff && defaults.valueAxis === 'vertical') ? LabelPosition.Off : LabelPosition.Auto, choices: LABEL_POSITION_CHOICES },
    { key: 'verticalGridStyle', type: ChartOptionType.Select, label: 'Vertical grid style', default: defaults.verticalGrid, choices: GRID_STYLE_CHOICES },
    { key: 'verticalNumberFormat', type: ChartOptionType.NumberFormat, label: 'Vertical number format' },
    ...(verticalValues
      ? [
          { key: 'verticalScaleType', type: ChartOptionType.Select as const, label: 'Vertical scale', default: ScaleType.Linear, choices: scaleChoices },
          { key: 'verticalRangeMin', type: ChartOptionType.Text as const, label: 'Vertical min', placeholder: 'auto' },
          { key: 'verticalRangeMax', type: ChartOptionType.Text as const, label: 'Vertical max', placeholder: 'auto' },
          { key: 'verticalTickValues', type: ChartOptionType.Text as const, label: 'Vertical tick values', placeholder: '0, 50, 100' },
        ]
      : []),
    { key: 'showHorizontalAxis', type: ChartOptionType.Boolean, label: 'Show horizontal axis', default: defaults.showHorizontalAxis ?? true },
    { key: 'showHorizontalTicks', type: ChartOptionType.Boolean, label: 'Show horizontal ticks', default: defaults.showHorizontalTicks },
    { key: 'horizontalLabelPosition', type: ChartOptionType.Select, label: 'Horizontal labels', default: (defaults.valueAxisLabelsOff && defaults.valueAxis === 'horizontal') ? LabelPosition.Off : LabelPosition.Auto, choices: LABEL_POSITION_CHOICES },
    { key: 'horizontalLabelRotation', type: ChartOptionType.Select, label: 'Horizontal label rotation', default: LabelRotation.Horizontal, choices: LABEL_ROTATION_CHOICES },
    { key: 'horizontalGridStyle', type: ChartOptionType.Select, label: 'Horizontal grid style', default: defaults.horizontalGrid, choices: GRID_STYLE_CHOICES },
    { key: 'horizontalNumberFormat', type: ChartOptionType.NumberFormat, label: 'Horizontal number format' },
    ...(horizontalValues
      ? [
          { key: 'horizontalScaleType', type: ChartOptionType.Select as const, label: 'Horizontal scale', default: ScaleType.Linear, choices: scaleChoices },
          { key: 'horizontalRangeMin', type: ChartOptionType.Text as const, label: 'Horizontal min', placeholder: 'auto' },
          { key: 'horizontalRangeMax', type: ChartOptionType.Text as const, label: 'Horizontal max', placeholder: 'auto' },
          { key: 'horizontalTickValues', type: ChartOptionType.Text as const, label: 'Horizontal tick values', placeholder: '0, 50, 100' },
        ]
      : []),
    ...(defaults.horizontalRange
      ? [
          { key: 'horizontalRangeMin', type: ChartOptionType.Text as const, label: 'Horizontal min', placeholder: 'auto' },
          { key: 'horizontalRangeMax', type: ChartOptionType.Text as const, label: 'Horizontal max', placeholder: 'auto' },
        ]
      : []),
  ]
}

// Vertical bars: value axis is vertical → no vertical grid (direct labels carry value), no horizontal grid, no ticks, no vertical axis line, no value-axis numbers
const barVerticalAxisOpts = axisOpts({ verticalGrid: GridStyle.None, horizontalGrid: GridStyle.None, showVerticalTicks: false, showHorizontalTicks: false, showVerticalAxis: false, valueAxis: 'vertical', valueAxisLabelsOff: true })

// Horizontal bars: value axis is horizontal → no value axis line, no gridlines, no ticks, no value-axis numbers (direct labels carry value)
const barHorizontalAxisOpts = axisOpts({ verticalGrid: GridStyle.None, horizontalGrid: GridStyle.None, showVerticalTicks: false, showHorizontalTicks: false, showHorizontalAxis: false, valueAxis: 'horizontal', valueAxisLabelsOff: true })

// Lines: value axis is vertical → horizontal dashed grid, no vertical grid, no vertical axis line
const lineAxisOpts = axisOpts({ verticalGrid: GridStyle.Dashed, horizontalGrid: GridStyle.None, showVerticalTicks: false, showHorizontalTicks: false, showVerticalAxis: false, valueAxis: 'vertical', horizontalRange: true })

// Area: same axis layout as line. The zero baseline the wiki requires for the
// bar/area family comes from computeLinearDomain, which anchors the data extent
// at 0, so a range default of '0' would only clip negative data.
const areaAxisOpts = axisOpts({ verticalGrid: GridStyle.Dashed, horizontalGrid: GridStyle.None, showVerticalTicks: false, showHorizontalTicks: false, showVerticalAxis: false, valueAxis: 'vertical', horizontalRange: true })

// Per-chart-type option overrides based on dataviz best practices.
// Defaults are audited against the project wiki; see docs/superpowers/specs/2026-05-10-chart-defaults-audit-design.md
// and packages/lib/src/charts/defaults/expectations.ts for the per-cell verdicts.
// Line charts: monotone interpolation is smooth and non-distorting (preferred over linear for general use)
const lineInterpolationOpt: ChartOptionDef = { ...interpolationOpt, default: Interpolation.MonotoneX }
// Line charts: vertical crosshair is standard for time-series data
const lineCrosshairDirectionOpt: ChartOptionDef = { ...crosshairDirectionOpt, default: CrosshairDirection.Vertical }
// Line/area family: crosshair on by default ("vertical crosshair is standard for time-series").
const lineCrosshairToggleOpt: ChartOptionDef = { ...crosshairOpt, default: true }
// Multi-line: symbols on by default ("combine color + shape for CVD distinguishability").
const lineMultiLineSymbolsOpt: ChartOptionDef = { ...lineSymbolsOpt, default: true }
// Multi-series and grouped bars: sort by total descending ("sort horizontal bars by value").
const sortByTotalOpts = [{ ...barSortModeOpt, default: SortMode.Total }, sortSeriesOpt, sortReverseOpt]
// Horizontal bars: value labels at end of bar are a best practice for readability
const barHorizontalValueLabelsOpt: ChartOptionDef = { ...valueLabelsOpt, default: true }
// Bar charts default to direct value labels on each bar (no value axis).
const barValueLabelsOpt: ChartOptionDef = { ...valueLabelsOpt, default: true }
// Pie: display as percentage (pies show proportions), limit to 5 slices (not 6)
const pieDisplayAsPercentageOpt: ChartOptionDef = { ...displayAsPercentageOpt, default: true }
const pieSliceMaxOpt: ChartOptionDef = { ...sliceMaxOpt, default: '5' }
// Donut: show total in center ("show a primary metric in the center when meaningful")
const donutShowTotalOpt: ChartOptionDef = { ...showTotalOpt, default: true }
const donutCenterOpts: ChartOptionDef[] = [
  {
    key: 'centerLabel',
    type: ChartOptionType.Select,
    label: 'Center label',
    default: 'total',
    choices: [
      { value: 'total', text: 'Total' },
      { value: 'slice', text: 'Slice share' },
      { value: 'custom', text: 'Custom text' },
    ],
  },
  { key: 'centerSlice', type: ChartOptionType.Text, label: 'Center slice', default: '' },
  { key: 'centerText', type: ChartOptionType.Text, label: 'Center text', default: '' },
  { key: 'totalLabel', type: ChartOptionType.Text, label: 'Total label', default: 'Total', placeholder: 'Total' },
]

// Direct labelling default Auto for multi-series charts where the wiki prescribes
// "label each series directly" (multi-series bar, donut, pie). Combined with legendOffOpt
// since the wiki treats legend as a fallback only.
const autoDirectLabellingOpt: ChartOptionDef = { ...directLabellingOpt, default: DirectLabelMode.Auto }

// Legend default false for charts where direct labelling carries series identification.
// Wiki: "Direct labeling beats legends wherever possible."
const legendOffOpt: ChartOptionDef = { ...legendOpt, default: false }

// Register all chart types
const crosshairOpts = [crosshairOpt, crosshairDirectionOpt, crosshairStyleOpt, crosshairColorOpt]
const lineCrosshairOpts = [lineCrosshairToggleOpt, lineCrosshairDirectionOpt, crosshairStyleOpt, crosshairColorOpt]
const barOpts = [barValueLabelsOpt, valueLabelPositionOpt, tooltipsOpt, ...crosshairOpts]
const barHorizontalOpts = [barHorizontalValueLabelsOpt, valueLabelPositionOpt, tooltipsOpt, ...crosshairOpts]
const lineSymbolOpts = [lineSymbolsOpt, lineSymbolShapeOpt, lineSymbolShowOnOpt, lineSymbolStyleOpt, lineSymbolSizeOpt, lineSymbolOpacityOpt]
// LineMulti-specific: symbol toggle on by default; other symbol options inherited.
const lineMultiLineSymbolOpts = [lineMultiLineSymbolsOpt, lineSymbolShapeOpt, lineSymbolShowOnOpt, lineSymbolStyleOpt, lineSymbolSizeOpt, lineSymbolOpacityOpt]
const lineOpts = [valueLabelsOpt, tooltipsOpt, ...lineCrosshairOpts, ...lineSymbolOpts]
// LineMulti uses the symbol-on variant of lineOpts.
const lineMultiOpts = [valueLabelsOpt, tooltipsOpt, ...lineCrosshairOpts, ...lineMultiLineSymbolOpts]
// No showTotal: the centre total is drawn in the donut hole, which a pie does
// not have, so offering it on pie validated a key that could never render.
const arcNumberFormatOpt: ChartOptionDef = { key: 'verticalNumberFormat', type: ChartOptionType.NumberFormat, label: 'Number format' }
const pieArcOpts = [pieDisplayAsPercentageOpt, arcNumberFormatOpt, showLabelsOpt, showValuesOpt, pieSliceMaxOpt, sliceGroupLabelOpt]
const donutArcOpts = [displayAsPercentageOpt, arcNumberFormatOpt, donutShowTotalOpt, ...donutCenterOpts, showLabelsOpt, showValuesOpt, sliceMaxOpt, sliceGroupLabelOpt]

registerChart(ChartType.BarVertical, barVertical, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, legendOpt, legendPositionOpt, swapLabelValueOpt, negativeColorOpt, barBackgroundOpt, barSeparatorsOpt, barGapOpt, connectedColumnsOpt, connectionsOpacityOpt, waterfallOpt, waterfallTotalOpt, categoryLabelLineOpt, ...barVerticalAxisOpts, ...barOpts])
registerChart(ChartType.BarHorizontal, barHorizontal, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, legendOpt, legendPositionOpt, autoDirectLabellingOpt, swapLabelValueOpt, barBackgroundOpt, barSeparatorsOpt, barGapOpt, connectedColumnsOpt, connectionsOpacityOpt, waterfallOpt, waterfallTotalOpt, categoryLabelLineOpt, ...barHorizontalAxisOpts, ...barHorizontalOpts])
registerChart(ChartType.BarMulti, barMulti, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, barGapOpt, ...sortByTotalOpts, legendOffOpt, legendAnchorOpt, legendPositionOpt, autoDirectLabellingOpt, directLabelAnchorOpt, ...barVerticalAxisOpts, ...barOpts])
registerChart(ChartType.Line, line, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, lineInterpolationOpt, edgePaddingOpt, connectGapsOpt, areaFillOpt, areaFillBaselineOpt, ...lineAxisOpts, ...lineOpts, valueLabelPointsOpt, valueLabelEveryOpt])
registerChart(ChartType.LineMulti, lineMulti, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, lineInterpolationOpt, edgePaddingOpt, connectGapsOpt, sortModeOpt, legendOffOpt, legendAnchorOpt, legendPositionOpt, autoDirectLabellingOpt, ...lineAxisOpts, ...lineMultiOpts, valueLabelPointsOpt, valueLabelEveryOpt])
registerChart(ChartType.Donut, donut, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, legendOffOpt, legendAnchorOpt, legendPositionOpt, autoDirectLabellingOpt, tooltipsOpt, ...donutArcOpts])
registerChart(ChartType.Pie, pie, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, legendOffOpt, legendAnchorOpt, legendPositionOpt, autoDirectLabellingOpt, tooltipsOpt, ...pieArcOpts])

// Area: same axis layout as line (areaAxisOpts), same interaction options
registerChart(ChartType.Area, area, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, { ...areaFillOpacityOpt, default: '0.25', placeholder: '0.25' }, areaFillBaselineOpt, lineInterpolationOpt, edgePaddingOpt, ...areaAxisOpts, ...lineOpts])

// Areas (multi-series with optional stacking)
const areaStackedAxisOpts = axisOpts({ verticalGrid: GridStyle.Dashed, horizontalGrid: GridStyle.None, showVerticalTicks: false, showHorizontalTicks: false, showVerticalAxis: false, valueAxis: 'vertical', horizontalRange: true })
registerChart(ChartType.AreaStacked, areaStacked, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, areaFillOpacityOpt, lineInterpolationOpt, edgePaddingOpt, areaSortModeOpt, stackedOpt, stackPercentOpt, areaLinesOpt, legendOpt, legendAnchorOpt, legendPositionOpt, directLabellingOpt, ...areaStackedAxisOpts, tooltipsOpt, ...lineCrosshairOpts])

// Stacked column: vertical bars stacked
registerChart(ChartType.ColumnStacked, columnStacked, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, barGapOpt, stackModeOpt, ...barSortOpts, legendOpt, legendAnchorOpt, legendPositionOpt, directLabellingOpt, directLabelAnchorOpt, ...barVerticalAxisOpts, ...barOpts, showTotalOpt])

// Stacked bar: horizontal bars stacked
registerChart(ChartType.BarStacked, barStacked, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, barGapOpt, stackModeOpt, ...barSortOpts, legendOpt, legendAnchorOpt, legendPositionOpt, directLabellingOpt, directLabelAnchorOpt, categoryLabelLineOpt, ...barHorizontalAxisOpts, ...barHorizontalOpts])

// Split bars: each series rendered as its own panel of horizontal bars
registerChart(ChartType.BarSplit, barSplit, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, barGapOpt, sharedScaleOpt, ...barSortOpts, legendOpt, legendAnchorOpt, legendPositionOpt, autoDirectLabellingOpt, categoryLabelLineOpt, ...barHorizontalAxisOpts, barHorizontalValueLabelsOpt, valueLabelPositionOpt, tooltipsOpt, ...crosshairOpts])

// Grouped bars: each category rendered as a group of horizontal bars, one per series
registerChart(ChartType.BarGrouped, barGrouped, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, barGapOpt, ...sortByTotalOpts, legendOpt, legendAnchorOpt, legendPositionOpt, autoDirectLabellingOpt, barBackgroundOpt, barSeparatorsOpt, categoryLabelLineOpt, ...barHorizontalAxisOpts, barHorizontalValueLabelsOpt, valueLabelPositionOpt, tooltipsOpt, ...crosshairOpts])

const scatterMappingOpts: ChartOptionDef[] = [
  { key: 'x', type: ChartOptionType.Text, label: 'X axis', default: '' },
  { key: 'y', type: ChartOptionType.Text, label: 'Y axis', default: '' },
  { key: 'size', type: ChartOptionType.Text, label: 'Bubble size', default: '' },
  { key: 'group', type: ChartOptionType.Text, label: 'Color groups', default: '' },
]
const scatterTrendOpt: ChartOptionDef = {
  key: 'trend',
  type: ChartOptionType.Select,
  label: 'Trend line',
  default: '',
  choices: [
    { value: '', text: 'None' },
    { value: 'overall', text: 'Overall' },
    { value: 'per-group', text: 'Per group' },
  ],
}
const scatterShowLabelsOpt: ChartOptionDef = { ...showLabelsOpt, default: false, label: 'Label all points' }
const scatterAxisOpts = axisOpts({ verticalGrid: GridStyle.Dashed, horizontalGrid: GridStyle.Dashed, showVerticalTicks: false, showHorizontalTicks: false, showVerticalAxis: false, valueAxis: 'both', scaleTypeChoices: [ScaleType.Linear, ScaleType.Log, ScaleType.Symlog] })
registerChart(ChartType.Scatter, scatter, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, ...scatterMappingOpts, scatterTrendOpt, scatterShowLabelsOpt, legendOpt, legendPositionOpt, legendAnchorOpt, { ...tooltipsOpt, default: true }, ...scatterAxisOpts])

const dotPlotMappingOpts: ChartOptionDef[] = [
  { key: 'low', type: ChartOptionType.Text, label: 'Low column', default: '' },
  { key: 'high', type: ChartOptionType.Text, label: 'High column', default: '' },
]
const dotStyleOpt: ChartOptionDef = {
  key: 'dotStyle',
  type: ChartOptionType.Select,
  label: 'Style',
  default: DotStyle.Dumbbell,
  choices: [
    { value: DotStyle.Dumbbell, text: 'Dumbbell' },
    { value: DotStyle.Range, text: 'Range' },
  ],
}
const arrowsOpt: ChartOptionDef = {
  key: 'arrows',
  type: ChartOptionType.Select,
  label: 'Arrows',
  default: ArrowDirection.None,
  choices: [
    { value: ArrowDirection.None, text: 'None' },
    { value: ArrowDirection.Forward, text: 'Forward' },
    { value: ArrowDirection.Backward, text: 'Backward' },
    { value: ArrowDirection.Both, text: 'Both' },
  ],
}
const dotPlotSortModeOpt: ChartOptionDef = {
  ...sortModeOpt,
  default: SortMode.Value,
  choices: [
    { value: SortMode.None, text: 'None' },
    { value: SortMode.Value, text: 'By value' },
    { value: SortMode.Gap, text: 'By gap' },
    { value: SortMode.Change, text: 'By % change' },
  ],
}
const dotLabelsOpt: ChartOptionDef = {
  key: 'dotLabels',
  type: ChartOptionType.Select,
  label: 'Labels',
  default: 'both',
  choices: [
    { value: 'both', text: 'Both' },
    { value: 'start', text: 'Start' },
    { value: 'end', text: 'End' },
    { value: 'difference', text: 'Difference' },
    { value: 'change', text: '% change' },
  ],
}
const dotPlotAxisOpts = axisOpts({ verticalGrid: GridStyle.None, horizontalGrid: GridStyle.Dashed, showVerticalTicks: false, showHorizontalTicks: false, showHorizontalAxis: false, valueAxis: 'horizontal' })
registerChart(ChartType.DotPlot, dotPlot, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, dotStyleOpt, ...dotPlotMappingOpts, arrowsOpt, dotPlotSortModeOpt, sortReverseOpt, legendOpt, legendPositionOpt, legendAnchorOpt, categoryLabelLineOpt, ...dotPlotAxisOpts, valueLabelsOpt, dotLabelsOpt, { ...tooltipsOpt, default: true }])

const mapProjectionOpt: ChartOptionDef = {
  key: 'projection',
  type: ChartOptionType.Select,
  label: 'Projection',
  default: '',
  choices: [
    { value: '', text: 'Basemap default' },
    { value: 'equal-earth', text: 'Equal Earth' },
    { value: 'natural-earth', text: 'Natural Earth' },
    { value: 'mercator', text: 'Mercator' },
    { value: 'albers-usa', text: 'Albers USA' },
    { value: 'conic-conformal', text: 'Conic conformal' },
    { value: 'conic-equal-area', text: 'Conic equal area' },
    { value: 'orthographic', text: 'Globe' },
  ],
}
const mapCropOpt: ChartOptionDef = {
  key: 'crop',
  type: ChartOptionType.Select,
  label: 'Crop to',
  default: 'basemap',
  choices: [
    { value: 'basemap', text: 'Basemap' },
    { value: 'data', text: 'Data' },
  ],
}
const mapTilesOpt: ChartOptionDef = {
  key: 'tiles',
  type: ChartOptionType.Select,
  label: 'Background tiles',
  default: 'none',
  choices: [
    { value: 'none', text: 'None' },
    { value: 'light', text: 'Light' },
    { value: 'dark', text: 'Dark' },
    { value: 'minimal', text: 'Minimal' },
    { value: 'terrain', text: 'Terrain' },
  ],
}
const mapViewOpts: ChartOptionDef[] = [
  { key: 'basemap', type: ChartOptionType.Text, label: 'Basemap', default: DEFAULT_BASEMAP },
  mapProjectionOpt,
  mapCropOpt,
  { key: 'center', type: ChartOptionType.Text, label: 'Center', default: '', placeholder: '2.35,48.85' },
  { key: 'zoom', type: ChartOptionType.Text, label: 'Zoom', default: '', placeholder: 'auto' },
  { key: 'fit', type: ChartOptionType.Text, label: 'Fit to region', default: '' },
  { key: 'clip', type: ChartOptionType.Text, label: 'Clip to region', default: '' },
  { key: 'tilt', type: ChartOptionType.Text, label: 'Tilt', default: '0', placeholder: '0' },
  { key: 'leaveOff', type: ChartOptionType.Text, label: 'Rows left off the map', default: '' },
]
const mapLayerOpts: ChartOptionDef[] = [
  mapTilesOpt,
  { key: 'relief', type: ChartOptionType.Boolean, label: 'Relief shading', default: false },
  { key: 'buildings', type: ChartOptionType.Boolean, label: 'Buildings', default: false },
  { key: 'scaleBar', type: ChartOptionType.Boolean, label: 'Scale bar', default: false },
  { key: 'interactive', type: ChartOptionType.Boolean, label: 'Zoom and pan', default: false },
  { key: 'rowNotice', type: ChartOptionType.Boolean, label: 'Name the rows left out', default: true },
]
registerChart(ChartType.Map, map, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, legendOpt, mapLegendPositionOpt, legendAnchorOpt, { ...tooltipsOpt, default: true }, ...mapViewOpts, ...mapLayerOpts])

// Aliases share the same entry
registerChart(ChartType.VerticalBar, barVertical, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, swapLabelValueOpt, negativeColorOpt, barBackgroundOpt, barSeparatorsOpt, barGapOpt, connectedColumnsOpt, connectionsOpacityOpt, waterfallOpt, waterfallTotalOpt, categoryLabelLineOpt, ...barVerticalAxisOpts, ...barOpts])
registerChart(ChartType.HorizontalBar, barHorizontal, [colorsOpt, paletteOpt, autoContrastOpt, allowDarkModeOpt, swapLabelValueOpt, barBackgroundOpt, barSeparatorsOpt, barGapOpt, connectedColumnsOpt, connectionsOpacityOpt, waterfallOpt, waterfallTotalOpt, categoryLabelLineOpt, ...barHorizontalAxisOpts, ...barHorizontalOpts])
