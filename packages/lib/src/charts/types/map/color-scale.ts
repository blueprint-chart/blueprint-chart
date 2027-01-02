import * as d3 from 'd3'
import chroma from 'chroma-js'
import { checkCvdColors } from '../../colorblind'
import { parseNumericCell } from '../../number-parse'
import { DEFAULT_COLORS, resolvePalette } from '../../palettes'
import { dataDecimals, decimalsOf, outerLimits, roundThresholds, roundUp } from './limits'

export const SCALE_KINDS = ['sequential', 'diverging', 'categorical'] as const
export const STEPS_KINDS = ['continuous', 'quantize', 'quantile', 'natural', 'custom'] as const

export type ScaleKind = typeof SCALE_KINDS[number]
export type StepsKind = typeof STEPS_KINDS[number]

/** `colors` holds finished ramp stops, or one color per category. */
export interface ColorScaleSpec {
  kind: ScaleKind
  steps: StepsKind
  classes: number
  breaks?: number[]
  midpoint?: number
  colors: string[]
}

export interface ColorBin {
  from: number
  to: number
  color: string
}

export interface ColorScale {
  kind: ScaleKind
  /** `undefined` means "no data". */
  color: (value: number | string | undefined) => string | undefined
  /** Empty when steps is `continuous`, kind is `categorical` or there is no numeric value. */
  bins: ColorBin[]
  /** Rounded outwards. `[0, 0]` when there is no numeric value. */
  domain: [number, number]
  /** Decimals that every limit needs. Undefined for the breaks of the author, which stay as written. */
  decimals?: number
  /** Categorical only. */
  categories: { label: string, color: string }[]
  /** Labels of the categories left without a color of their own. */
  extra: string[]
  /** The extra labels when they share the color of "Other". Empty when there is only one. */
  grouped: string[]
  /** Colors at regular intervals along the domain, for a continuous legend gradient. */
  ramp: string[]
}

type Cell = number | string | undefined
type Interpolator = (position: number) => string

const DEFAULT_CLASSES = 5
const RAMP_STOPS = 11
const NATURAL_SAMPLE_SIZE = 1000
export const OTHER_LABEL = 'Other'
/** All stay apart from "No data" in both themes, and the first one from the default palette. */
const OTHER_COLORS = ['#a0a0a0', '#7c7c7c', '#3d3d3d']

/** What the ramps add to the chosen colors. Low values are close to the ground, so that they recede. */
const LIGHT_GROUND = { color: '#fff', neutral: '#dededa', tintStrength: 0.12 }
/** A tint shows less on a dark ground. */
const DARK_GROUND = { color: '#1c1c1c', neutral: '#2a2a2a', tintStrength: 0.35 }
/** Below this contrast with the dark ground, a color is too close to it to stand for high values. */
const MIN_HIGH_CONTRAST = 2.5

function isNumeric(value: Cell): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function numericDomain(numbers: number[]): [number, number] {
  const [min = 0, max = 0] = d3.extent(numbers)
  return [min, max]
}

function rampInterpolator(colors: string[]): Interpolator {
  const scale = chroma.scale(colors).mode('lab')
  return position => scale(position).hex()
}

function evenSample(sorted: number[], size: number): number[] {
  if (sorted.length <= size) {
    return sorted
  }
  const step = (sorted.length - 1) / (size - 1)
  return d3.range(size).map(index => sorted[Math.round(index * step)])
}

/**
 * Jenks optimization: `starts[k][end]` is where the last of `k + 1` classes
 * begins in the split of `sorted[0..end]` with the least squared deviation.
 */
function naturalClassStarts(sorted: number[], classes: number): number[][] {
  const costs = d3.range(classes).map(() => new Array<number>(sorted.length).fill(Infinity))
  const starts = d3.range(classes).map(() => new Array<number>(sorted.length).fill(0))
  for (let end = 0; end < sorted.length; end++) {
    let mean = 0
    let deviation = 0
    for (let start = end; start >= 0; start--) {
      const delta = sorted[start] - mean
      mean += delta / (end - start + 1)
      deviation += delta * (sorted[start] - mean)
      if (start === 0) {
        costs[0][end] = deviation
        continue
      }
      for (let k = 1; k < classes; k++) {
        const cost = costs[k - 1][start - 1] + deviation
        if (cost < costs[k][end]) {
          costs[k][end] = cost
          starts[k][end] = start
        }
      }
    }
  }
  return starts
}

function naturalThresholds(numbers: number[], classes: number): number[] {
  const sorted = d3.sort(numbers)
  const sample = evenSample(sorted, NATURAL_SAMPLE_SIZE)
  const reachableClasses = Math.min(classes, new Set(sample).size)
  const starts = naturalClassStarts(sample, reachableClasses)
  const thresholds: number[] = []
  let end = sample.length - 1
  for (let k = reachableClasses - 1; k > 0; k--) {
    const start = starts[k][end]
    thresholds.unshift((sample[start - 1] + sample[start]) / 2)
    end = start - 1
  }
  return thresholds
}

function quantizeThresholds(domain: [number, number], classes: number): number[] {
  const scale = d3.scaleQuantize<number>().domain(domain).range(d3.range(classes))
  return scale.thresholds()
}

/** A threshold tied with the minimum moves up to the next value, or its bin would be empty. */
function quantileThresholds(numbers: number[], classes: number): number[] {
  const scale = d3.scaleQuantile<number>().domain(numbers).range(d3.range(classes))
  const [min] = numericDomain(numbers)
  const nextValue = d3.min(numbers.filter(value => value > min)) ?? min
  return scale.quantiles().map(threshold => Math.max(threshold, nextValue))
}

function computedThresholds(numbers: number[], spec: ColorScaleSpec): number[] {
  const classes = Math.min(spec.classes, new Set(numbers).size)
  if (spec.steps === 'quantize') {
    return quantizeThresholds(numericDomain(numbers), classes)
  }
  if (spec.steps === 'natural') {
    return naturalThresholds(numbers, classes)
  }
  return quantileThresholds(numbers, classes)
}

/** Moves the threshold that the fewest values separate from the midpoint, which keeps the number of classes and leaves none empty. */
function breakAtMidpoint(thresholds: number[], numbers: number[], midpoint: number): number[] {
  const distance = (threshold: number) => Math.abs(threshold - midpoint)
  const valuesBetween = (threshold: number) => {
    const [low, high] = d3.extent([threshold, midpoint]) as [number, number]
    return numbers.filter(value => value >= low && value < high).length
  }
  const [closest] = d3.sort(thresholds, valuesBetween, distance)
  return thresholds.map(threshold => threshold === closest ? midpoint : threshold)
}

function computedEdges(numbers: number[], spec: ColorScaleSpec): number[] {
  const [min, max] = numericDomain(numbers)
  const thresholds = computedThresholds(numbers, spec)
  const rounded = roundThresholds(thresholds, numbers)
  const reachable = rounded.filter(threshold => threshold > min && threshold <= max)
  const midpoint = spec.midpoint ?? 0
  const hasBothSides = min < midpoint && midpoint < max
  const inner = spec.kind === 'diverging' && hasBothSides
    ? breakAtMidpoint(reachable, numbers, midpoint)
    : reachable
  const decimals = decimalsOf(inner, dataDecimals(numbers))
  const [start, end] = outerLimits([min, max], decimals)
  return [start, ...new Set(inner), end]
}

/** Every break makes an edge, even beyond the data, so that the colors hold when the data changes. */
function customEdges(numbers: number[], breaks: number[]): number[] {
  const decimals = dataDecimals(numbers)
  const limits = outerLimits(numericDomain(numbers), decimals)
  const [min, max] = numericDomain([...limits, ...breaks])
  return [min, ...d3.sort(new Set(breaks)), max]
}

/** Drops the bins before the first break and after the last one when no value falls in them. */
function trimOuterBins(bins: ColorBin[], numbers: number[], breaks: number[]): ColorBin[] {
  const [min, max] = numericDomain(numbers)
  const firstBreak = d3.min(breaks) ?? Infinity
  const lastBreak = d3.max(breaks) ?? -Infinity
  const start = min >= firstBreak ? 1 : 0
  const end = max < lastBreak ? bins.length - 1 : bins.length
  return bins.slice(start, end)
}

function sequentialPositions(count: number): number[] {
  const position = d3.scaleLinear([0, count - 1], [0, 1])
  return d3.range(count).map(position)
}

/** Bins step away from the neutral center by rank, on the side of the midpoint they sit on. */
function divergingPositions(ranges: [number, number][], midpoint: number): number[] {
  const below = ranges.filter(([from, to]) => to <= midpoint && from < midpoint).length
  const above = ranges.filter(([from, to]) => from >= midpoint && to > midpoint).length
  const firstAbove = ranges.length - above
  const position = d3.scaleLinear([0, Math.max(below, above, 1)], [0.5, 1])
  return ranges.map((_, index) => {
    if (index < below) {
      return 1 - position(below - index)
    }
    return index < firstAbove ? 0.5 : position(index - firstAbove + 1)
  })
}

function buildBins(numbers: number[], spec: ColorScaleSpec, interpolate: Interpolator): ColorBin[] {
  if (spec.steps === 'continuous' || numbers.length === 0) {
    return []
  }
  if (spec.steps === 'custom') {
    const breaks = spec.breaks ?? []
    const bins = colorBins(customEdges(numbers, breaks), spec, interpolate)
    return trimOuterBins(bins, numbers, breaks)
  }
  return colorBins(computedEdges(numbers, spec), spec, interpolate)
}

function colorBins(edges: number[], spec: ColorScaleSpec, interpolate: Interpolator): ColorBin[] {
  const ranges = d3.pairs(edges)
  const positions = spec.kind === 'diverging'
    ? divergingPositions(ranges, spec.midpoint ?? 0)
    : sequentialPositions(ranges.length)
  return ranges.map(([from, to], index) => ({ from, to, color: interpolate(positions[index]) }))
}

/** Both sides of a diverging midpoint share one reach, so equal distances get equal intensity. */
function positionDomain(domain: [number, number], spec: ColorScaleSpec): [number, number] {
  if (spec.kind !== 'diverging') {
    return domain
  }
  const midpoint = spec.midpoint ?? 0
  const reach = Math.max(Math.abs(domain[0] - midpoint), Math.abs(domain[1] - midpoint))
  return [midpoint - reach, midpoint + reach]
}

function sampleRamp(domain: [number, number], colorAt: (value: number) => string): string[] {
  const valueAt = d3.scaleLinear([0, RAMP_STOPS - 1], domain)
  return d3.range(RAMP_STOPS).map(stop => colorAt(valueAt(stop)))
}

function buildNumericScale(values: Cell[], spec: ColorScaleSpec): ColorScale {
  const numbers = values.filter(isNumeric)
  const domain = numericDomain(numbers)
  const interpolate = rampInterpolator(spec.colors)
  const position = d3.scaleLinear(positionDomain(domain, spec), [0, 1]).clamp(true)
  const continuousColor = (value: number) => interpolate(position(value))
  const bins = buildBins(numbers, spec, interpolate)
  const thresholds = bins.slice(1).map(bin => bin.from)
  const binnedColor = d3.scaleThreshold(thresholds, bins.map(bin => bin.color))
  const colorAt = bins.length > 0 ? binnedColor : continuousColor
  const decimals = decimalsOf(thresholds, dataDecimals(numbers))
  return {
    kind: spec.kind,
    color: value => isNumeric(value) ? colorAt(value) : undefined,
    bins,
    domain: outerLimits(domain, decimals),
    decimals: spec.steps === 'custom' ? undefined : decimals,
    categories: [],
    extra: [],
    grouped: [],
    ramp: sampleRamp(domain, continuousColor),
  }
}

function categoryLabel(value: Cell): string {
  return String(value ?? '')
}

export function isOtherLabel(label: string): boolean {
  return label.toLowerCase() === OTHER_LABEL.toLowerCase()
}

/** The most common categories get a color. Any spelling of "Other" goes with the rest. */
function splitCategories(labels: string[], colorCount: number): { kept: string[], extra: string[] } {
  const countByLabel = d3.rollup(labels, rows => rows.length, label => label)
  const distinct = [...countByLabel.keys()]
  if (distinct.length <= colorCount) {
    return { kept: distinct, extra: [] }
  }
  const named = distinct.filter(label => !isOtherLabel(label))
  const ranked = d3.sort(named, label => -countByLabel.get(label)!)
  const common = new Set(ranked.slice(0, colorCount))
  const kept = distinct.filter(label => common.has(label))
  const extra = distinct.filter(label => !common.has(label))
  return { kept, extra }
}

/** Infinity when color blind readers can tell the gray from every color. */
function closestDistance(gray: string, colors: string[]): number {
  const issues = colors.flatMap(color => checkCvdColors([gray, color]))
  const pairs = issues.flatMap(issue => issue.pairs)
  return d3.min(pairs, pair => pair.distance) ?? Infinity
}

function otherColor(colors: string[]): string {
  const [first] = OTHER_COLORS
  return d3.greatest(OTHER_COLORS, gray => closestDistance(gray, colors)) ?? first
}

function buildCategoricalScale(values: Cell[], spec: ColorScaleSpec): ColorScale {
  const labels = values.map(categoryLabel).filter(label => label !== '')
  const { kept, extra } = splitCategories(labels, spec.colors.length)
  const categories = kept.map((label, index) => ({ label, color: spec.colors[index] }))
  const grouped = extra.length > 1 ? extra : []
  const colorByLabel = new Map(categories.map(({ label, color }) => [label, color]))
  if (extra.length > 0) {
    const [label] = grouped.length > 0 ? [OTHER_LABEL] : extra
    const color = otherColor(spec.colors)
    categories.push({ label, color })
    extra.forEach(name => colorByLabel.set(name, color))
  }
  return {
    kind: spec.kind,
    color: value => colorByLabel.get(categoryLabel(value)),
    bins: [],
    domain: numericDomain(values.filter(isNumeric)),
    categories,
    extra,
    grouped,
    ramp: sampleRamp([0, 1], rampInterpolator(spec.colors)),
  }
}

export function buildColorScale(values: Cell[], spec: ColorScaleSpec): ColorScale {
  return spec.kind === 'categorical'
    ? buildCategoricalScale(values, spec)
    : buildNumericScale(values, spec)
}

export function isTextOnly(values: Cell[]): boolean {
  const hasText = values.some(value => typeof value === 'string' && value !== '')
  return hasText && !values.some(isNumeric)
}

function defaultKind(values: Cell[]): ScaleKind {
  const [min, max] = numericDomain(values.filter(isNumeric))
  return min < 0 && max > 0 ? 'diverging' : 'sequential'
}

function defaultMidpoint(values: Cell[]): number {
  const numbers = values.filter(isNumeric)
  const [min, max] = numericDomain(numbers)
  if (min <= 0 && max >= 0) {
    return 0
  }
  const middle = (min + max) / 2
  const rounded = roundUp(middle, dataDecimals(numbers))
  return rounded < max ? rounded : middle
}

function parseClasses(prop: string | number | undefined): number {
  const classes = Math.round(parseNumericCell(String(prop ?? '')) ?? 0)
  return classes >= 1 ? classes : DEFAULT_CLASSES
}

function parseBreaks(prop: string | number): number[] {
  const cells = String(prop).split(',')
  return cells.map(parseNumericCell).filter(isNumeric)
}

function standsOutOnDark(color: string): boolean {
  return chroma.contrast(color, DARK_GROUND.color) >= MIN_HIGH_CONTRAST
}

/** From the color that recedes into the ground to the one that stands out. */
function sequentialColors(color: string, isDark: boolean): string[] {
  const tintOn = (ground: typeof LIGHT_GROUND) => chroma.mix(ground.color, color, ground.tintStrength, 'lab').hex()
  if (!isDark) {
    return [tintOn(LIGHT_GROUND), color]
  }
  return standsOutOnDark(color) ? [tintOn(DARK_GROUND), color] : [color, tintOn(LIGHT_GROUND)]
}

function specColors(kind: ScaleKind, candidates: string[], isDark: boolean): string[] {
  const valid = candidates.filter(color => chroma.valid(color))
  const colors = valid.length > 0 ? valid : DEFAULT_COLORS
  if (kind === 'categorical') {
    return [...colors]
  }
  const [first] = colors
  if (kind === 'sequential') {
    return sequentialColors(first, isDark)
  }
  const second = colors[1] ?? DEFAULT_COLORS.find(color => color !== first)
  const ends = [first, second]
  // A dark end would be lost beside a dark middle.
  const hasDarkMiddle = isDark && ends.every(standsOutOnDark)
  const { neutral } = hasDarkMiddle ? DARK_GROUND : LIGHT_GROUND
  return [first, neutral, second]
}

/**
 * Builds the spec from layer props (`scale`, `steps`, `classes`, `breaks`,
 * `midpoint`, `palette`) and the chart colors. Defaults: sequential, quantile,
 * 5 classes. Text has no order, so its scale is always categorical.
 */
export function colorScaleSpec(
  props: Record<string, string | number>,
  chartColors: string[],
  values: Cell[],
  isDark = false,
): ColorScaleSpec {
  const requestedKind = SCALE_KINDS.find(name => name === props.scale) ?? defaultKind(values)
  const kind = isTextOnly(values) ? 'categorical' : requestedKind
  const steps = STEPS_KINDS.find(name => name === props.steps) ?? 'quantile'
  const palette = resolvePalette(String(props.palette ?? ''))
  const spec: ColorScaleSpec = {
    kind,
    steps,
    classes: parseClasses(props.classes),
    colors: specColors(kind, palette ?? chartColors, isDark),
  }
  if (props.breaks !== undefined) {
    spec.breaks = parseBreaks(props.breaks)
  }
  if (kind === 'diverging') {
    spec.midpoint = parseNumericCell(String(props.midpoint ?? '')) ?? defaultMidpoint(values)
  }
  return spec
}
