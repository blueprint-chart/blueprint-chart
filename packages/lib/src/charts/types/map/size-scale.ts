import * as d3 from 'd3'
import { parseNumericCell } from '../../number-parse'

type Cell = number | string | undefined

export interface SizeScale {
  radius: (value: Cell) => number
  max: number
}

const ROUND_DIGITS = [1, 2, 5]

/** A size below zero cannot be drawn, so it counts as none. */
function positiveValue(value: Cell): number {
  const number = parseNumericCell(String(value ?? '')) ?? 0
  return Math.max(number, 0)
}

/** Area-true: radius = maxRadius * sqrt(value / max). Zero, negative, missing and non-numeric values give 0. */
export function buildSizeScale(values: Cell[], maxRadius: number): SizeScale {
  const max = d3.max(values, positiveValue) ?? 0
  const radius = (value: Cell) => max > 0 ? maxRadius * Math.sqrt(positiveValue(value) / max) : 0
  return { radius, max }
}

/** Keeps the first digit, or a lower one from `digits`: 8.4M gives 8M. */
function roundDown(value: number, digits = d3.range(1, 10)): number {
  const [mantissa, exponent] = value.toExponential().split('e')
  const digit = d3.max(digits.filter(candidate => candidate <= Number(mantissa)))
  return Number(`${digit}e${exponent}`)
}

function parseValues(list: string): number[] {
  const values = list.split(',').map(positiveValue)
  return d3.sort(values.filter(value => value > 0))
}

/** Three round values by default, far enough apart for their circles to be told from each other. */
export function sizeLegendValues(max: number, custom = ''): number[] {
  const customValues = parseValues(custom)
  if (customValues.length > 0 || max <= 0) {
    return customValues
  }
  const largest = roundDown(max)
  const middle = roundDown(largest / 2)
  const smallest = roundDown(largest / 8, ROUND_DIGITS)
  return [smallest, middle, largest]
}
