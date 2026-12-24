// ---------------------------------------------------------------------------
// Central enum definitions for @blueprint-chart/lib
// Every string-discriminator / option-value used across the charting library
// is declared here so that consumers never need to hard-code raw strings.
// ---------------------------------------------------------------------------

// --- Chart Type ---------------------------------------------------------------
export enum ChartType {
  BarVertical = 'bar-vertical',
  BarHorizontal = 'bar-horizontal',
  BarMulti = 'bar-multi',
  ColumnStacked = 'column-stacked',
  BarStacked = 'bar-stacked',
  BarSplit = 'bar-split',
  BarGrouped = 'bar-grouped',
  Line = 'line',
  LineMulti = 'line-multi',
  Area = 'area',
  AreaStacked = 'area-stacked',
  Donut = 'donut',
  Pie = 'pie',
  Scatter = 'scatter',
  DotPlot = 'dot-plot',
  Map = 'map',
  // Aliases (registered separately in registry)
  VerticalBar = 'vertical-bar',
  HorizontalBar = 'horizontal-bar',
}

// --- Axis --------------------------------------------------------------------
export enum AxisDirection {
  Left = 'left',
  Right = 'right',
}

export enum ScaleType {
  Linear = 'linear',
  Log = 'log',
  Symlog = 'symlog',
}

export enum GridStyle {
  Solid = 'solid',
  Dashed = 'dashed',
  Dotted = 'dotted',
  None = 'none',
}

export enum LabelPosition {
  Auto = 'auto',
  Inside = 'inside',
  Outside = 'outside',
  Off = 'off',
}

export enum LabelRotation {
  Auto = 'auto',
  Horizontal = 'horizontal',
  Vertical = 'vertical',
}

export enum TickPosition {
  Above = 'above',
  Below = 'below',
}

// --- Frame -------------------------------------------------------------------
/**
 * How the frame sizes itself, as the *renderer* names it.
 *
 * These are deliberately not the DSL's vocabulary. The `sizing` property in BPC
 * source takes `responsive`, `fixed` or `max-width`, and the two sets share no
 * value, so `sizing = standard` in a chart is not valid DSL. The mapping:
 *
 * | DSL `sizing` | FrameSizing    | meaning                                 |
 * |--------------|----------------|-----------------------------------------|
 * | `responsive` | `Auto`         | fill the container                      |
 * | `fixed`      | `Standard`     | a fixed width, set by `fixedWidth`      |
 * | `max-width`  | `Standard`     | fill up to `maxWidth`                   |
 * | (n/a)        | `AspectRatio`  | reached through `heightMode`, not `sizing` |
 *
 * Renaming either side is a breaking change with no automatic migration (it
 * would mean rewriting user BPC source), so the two vocabularies stay and this
 * table is the contract. See issue #122.
 */
export enum FrameSizing {
  Auto = 'auto',
  Standard = 'standard',
  AspectRatio = 'aspect-ratio',
}

// --- Compass & Annotation ----------------------------------------------------
export enum CompassDirection {
  NW = 'NW',
  N = 'N',
  NE = 'NE',
  E = 'E',
  SE = 'SE',
  S = 'S',
  SW = 'SW',
  W = 'W',
  Center = 'center',
}

export enum AnnotationLineStyle {
  Direct = 'direct',
  CurveLeft = 'curve-left',
  CurveRight = 'curve-right',
  Elbow = 'elbow',
}

export enum StrokeStyle {
  Solid = 'solid',
  Dotted = 'dotted',
  Dashed = 'dashed',
}

export enum AnnotationKind {
  Point = 'point',
  Range = 'range',
  Free = 'free',
}

/**
 * Maps an annotation kind to its DSL block keyword. Used by the serializer,
 * the editor's DSL output, and the validator so the three never drift apart
 * (e.g. `point` -> `annotation`, not the enum's raw value).
 */
export const ANNOTATION_KIND_KEYWORD: Record<AnnotationKind, string> = {
  [AnnotationKind.Point]: 'annotation',
  [AnnotationKind.Range]: 'range',
  [AnnotationKind.Free]: 'note',
}

export enum RangeAnchor {
  Start = 'start',
  Center = 'center',
  End = 'end',
}

export enum Orientation {
  Vertical = 'vertical',
  Horizontal = 'horizontal',
}

// --- Line Symbols ------------------------------------------------------------
export enum SymbolShape {
  Circle = 'circle',
  Square = 'square',
  Diamond = 'diamond',
  Triangle = 'triangle',
  TriangleDown = 'triangleDown',
  Cross = 'cross',
  Star = 'star',
}

export enum SymbolShowOn {
  All = 'all',
  First = 'first',
  Last = 'last',
  FirstLast = 'firstLast',
}

export enum SymbolStyle {
  Filled = 'filled',
  Hollow = 'hollow',
}

// --- Chart Options -----------------------------------------------------------
export enum SortDirection {
  Ascending = 'ascending',
  Descending = 'descending',
  None = 'none',
}

export enum ArrowDirection {
  None = 'none',
  Forward = 'forward',
  Backward = 'backward',
  Both = 'both',
}

export enum DotStyle {
  Dumbbell = 'dumbbell',
  Range = 'range',
}

export enum SortMode {
  Total = 'total',
  WithinGroups = 'within-groups',
  Series = 'series',
  None = 'none',
  Value = 'value',
  Gap = 'gap',
  Change = 'change',
}

export enum LegendPosition {
  Top = 'top',
  Bottom = 'bottom',
  Left = 'left',
  Right = 'right',
}

export enum Anchor {
  Start = 'start',
  Middle = 'middle',
  End = 'end',
}

export enum ValueLabelPosition {
  Inside = 'inside',
  Outside = 'outside',
  Auto = 'auto',
}

export enum CrosshairDirection {
  Both = 'both',
  Vertical = 'vertical',
  Horizontal = 'horizontal',
}

export enum CrosshairStyle {
  Solid = 'solid',
  Dashed = 'dashed',
  Dotted = 'dotted',
}

export enum StackMode {
  Normal = 'normal',
  Percent = 'percent',
}

export enum LineStyle {
  Solid = 'solid',
  Dashed = 'dashed',
  Dotted = 'dotted',
  None = 'none',
}

// --- ChartOptionDef type field -----------------------------------------------
export enum ChartOptionType {
  Colors = 'colors',
  Boolean = 'boolean',
  Select = 'select',
  Text = 'text',
  NumberFormat = 'numberFormat',
  DateFormat = 'dateFormat',
}

// --- Direct Labelling --------------------------------------------------------
export enum DirectLabelMode {
  Off = '',
  Auto = 'auto',
  Outside = 'outside',
  Inside = 'inside',
}

// --- Interpolation -----------------------------------------------------------
export enum Interpolation {
  Linear = 'linear',
  MonotoneX = 'monotoneX',
  Step = 'step',
  StepBefore = 'stepBefore',
  StepAfter = 'stepAfter',
  Basis = 'basis',
  Cardinal = 'cardinal',
  CatmullRom = 'catmullRom',
}

// --- DSL Node Types ----------------------------------------------------------
export enum DslNodeType {
  Property = 'property',
  Data = 'data',
  Colorize = 'colorize',
  Highlight = 'highlight',
  AreaFill = 'area-fill',
  Layer = 'layer',
  Overlay = 'overlay',
  Annotation = 'annotation',
  Series = 'series',
  Scene = 'scene',
  Transform = 'transform',
  Chart = 'chart',
}

// --- Data Transforms ---------------------------------------------------------
export enum TransformType {
  Sort = 'sort',
  Filter = 'filter',
  HideColumns = 'hide-columns',
  Transpose = 'transpose',
  Parse = 'parse',
  Rename = 'rename',
  GroupBy = 'group-by',
  Computed = 'computed',
}

export enum FilterCondition {
  Equals = 'equals',
  NotEquals = 'not-equals',
  Contains = 'contains',
  GreaterThan = 'greater-than',
  LessThan = 'less-than',
}

export enum ParseOperationCategory {
  Type = 'type',
  String = 'string',
  Numeric = 'numeric',
  Date = 'date',
}
