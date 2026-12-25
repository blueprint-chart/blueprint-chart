import { parseNumericCell } from '@blueprint-chart/lib'

function isNumber(text: string): boolean {
  return parseNumericCell(text) !== undefined
}

function isPositiveNumber(text: string): boolean {
  const number = parseNumericCell(text) ?? 0
  return number > 0
}

/** Leaves out the empty parts, such as the one after a comma just typed. */
function listParts(text: string): string[] {
  const parts = text.split(',')
  return parts.filter(part => part.trim() !== '')
}

/** The map ignores what it cannot read, so the form says it. */
export function numberError(text: string): string | undefined {
  return text.trim() === '' || isNumber(text) ? undefined : 'Enter a number.'
}

export function numberListError(text: string): string | undefined {
  return listParts(text).every(isNumber) ? undefined : 'Enter numbers separated by commas.'
}

export function positiveListError(text: string): string | undefined {
  return listParts(text).every(isPositiveNumber) ? undefined : 'Enter positive numbers separated by commas.'
}
