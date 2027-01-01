import * as d3 from 'd3'

const MAX_DECIMALS = 20
/** Decimals the data always keeps. Beyond, computed numbers would make the limits hard to read. */
const KEPT_DECIMALS = 2
const RELATIVE_NOISE = 1e-12

function isWrittenWith(value: number, decimals: number): boolean {
  const written = Number(value.toFixed(decimals))
  return Math.abs(value - written) <= Math.abs(value) * RELATIVE_NOISE
}

/** The fewest decimals, from `least` to `most`, that write every value in full. */
export function decimalsOf(values: number[], least = 0, most = MAX_DECIMALS): number {
  const candidates = d3.range(least, most)
  return candidates.find(decimals => values.every(value => isWrittenWith(value, decimals))) ?? most
}

/** Decimals of the data, or enough for about four digits over its range when it has more. */
export function dataDecimals(numbers: number[]): number {
  const [min = 0, max = 0] = d3.extent(numbers)
  const range = max - min || Math.abs(max) || 1
  const readable = 3 - Math.floor(Math.log10(range))
  const most = Math.min(Math.max(readable, KEPT_DECIMALS), MAX_DECIMALS)
  return decimalsOf(numbers, 0, most)
}

/** Never above a value that only noise keeps from being round, so that this value stays past its limit. */
export function roundUp(value: number, decimals: number): number {
  if (isWrittenWith(value, decimals)) {
    return Math.min(value, Number(value.toFixed(decimals)))
  }
  const factor = 10 ** decimals
  return Math.ceil(value * factor) / factor || 0
}

function roundDown(value: number, decimals: number): number {
  const opposite = roundUp(-value, decimals)
  return -opposite || 0
}

/** The ends of the data, rounded outwards so that they still hold every value. */
export function outerLimits([min, max]: [number, number], decimals: number): [number, number] {
  return min === max ? [min, max] : [roundDown(min, decimals), roundUp(max, decimals)]
}

/** Rounds up, as a class holds its lower limit: no value changes class. Takes more decimals when it would. */
export function roundThresholds(thresholds: number[], numbers: number[]): number[] {
  const sorted = d3.sort(numbers)
  const nextValue = (threshold: number) => sorted[d3.bisectLeft(sorted, threshold)] ?? Infinity
  const keepsClasses = (decimals: number) => thresholds.every(threshold => roundUp(threshold, decimals) <= nextValue(threshold))
  const candidates = d3.range(dataDecimals(numbers), MAX_DECIMALS)
  const decimals = candidates.find(keepsClasses)
  return decimals === undefined ? thresholds : thresholds.map(threshold => roundUp(threshold, decimals))
}
