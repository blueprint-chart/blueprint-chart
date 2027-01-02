import { buildNumberFormatter } from '../charts/format-helpers'
import { parseNumericCell } from '../charts/number-parse'
import { parseInRange, parseLonLat } from '../charts/types/map/config'

type Value = string | number

/** What a value must be, when it is not one of a list. */
export interface ValueRule {
  code: string
  expected: string
  accepts: (value: Value) => boolean
  suggest?: (value: Value) => string | undefined
}

function nearestBound(value: Value, [min, max]: [number, number]): string | undefined {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return undefined
  }
  const bound = number < min ? min : max
  return String(bound)
}

export function rangeRule(code: string, range: [number, number]): ValueRule {
  const [min, max] = range
  return {
    code,
    expected: max === Infinity ? `a number, ${min} or more` : `a number from ${min} to ${max}`,
    accepts: value => parseInRange(value, range) !== undefined,
    suggest: value => nearestBound(value, range),
  }
}

/** Leaves out the empty parts, such as the one after a last comma. */
export function listParts(value: Value | undefined): string[] {
  const parts = String(value ?? '').split(',')
  return parts.filter(part => part.trim() !== '')
}

function isNumber(text: string): boolean {
  return parseNumericCell(text) !== undefined
}

function isPositiveNumber(text: string): boolean {
  const number = parseNumericCell(text) ?? 0
  return number > 0
}

export const NUMBER_RULE: ValueRule = {
  code: 'invalid-number',
  expected: 'a number',
  accepts: value => isNumber(String(value)),
}

export const NUMBERS_RULE: ValueRule = {
  code: 'invalid-number',
  expected: 'numbers separated by commas, e.g. "10,20,50"',
  accepts: value => listParts(value).every(isNumber),
}

export const POSITIVE_NUMBERS_RULE: ValueRule = {
  code: 'invalid-number',
  expected: 'numbers above 0, separated by commas, e.g. "1000,5000"',
  accepts: value => listParts(value).every(isPositiveNumber),
}

export const LON_LAT_RULE: ValueRule = {
  code: 'invalid-lonlat',
  expected: 'a longitude and a latitude, e.g. "2.35,48.85"',
  accepts: value => parseLonLat(value) !== undefined,
}

export const NUMBER_FORMAT_RULE: ValueRule = {
  code: 'invalid-number-format',
  expected: 'a d3-format pattern, e.g. ",.1f"',
  accepts: value => buildNumberFormatter(String(value)) !== null,
}
