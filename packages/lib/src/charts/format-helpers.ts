import * as d3 from 'd3'

export interface ParsedNumberFormat {
  prefix: string
  d3Spec: string
  suffix: string
}

/**
 * Fix legacy d3-format specifiers.
 * Converts wrapping parens `(,.0f)` to d3-correct prefix-only `(,.0f`.
 */
export function safeD3Spec(fmt: string): string {
  if (!fmt) {
    return fmt
  }
  if (fmt.startsWith('(') && fmt.endsWith(')')) {
    return fmt.slice(0, -1)
  }
  return fmt
}

/** @deprecated Use safeD3Spec instead */
export const safeFormat = safeD3Spec

/**
 * Parse a number format string into its components.
 *
 * Supports two formats:
 * - Plain d3-format: `,.0f`, `(,.2f`
 * - Pipe-delimited with prefix/suffix: `$|,.0f|`, `|,.0f|%`, `$|,.2f|M`
 *
 * Legacy paren format `(,.0f)` is auto-corrected to `(,.0f`.
 */
export function parseNumberFormat(fmt: string): ParsedNumberFormat {
  if (!fmt) {
    return { prefix: '', d3Spec: '', suffix: '' }
  }

  if (fmt.includes('|')) {
    const parts = fmt.split('|')
    return {
      prefix: parts[0] ?? '',
      d3Spec: safeD3Spec(parts[1] ?? ''),
      suffix: parts[2] ?? '',
    }
  }

  return { prefix: '', d3Spec: safeD3Spec(fmt), suffix: '' }
}

function parseD3Format(spec: string): ((value: number | { valueOf(): number }) => string) | null {
  try {
    return d3.format(spec)
  }
  catch {
    return null
  }
}

/**
 * Build a tick formatter function from a number format string.
 * Returns null if the format string is empty, or invalid, as it is while the author types it.
 *
 * Handles prefix/suffix via pipe syntax: `$|,.0f|M` → "$1,234M"
 */
export function buildNumberFormatter(fmt: string): ((value: number | { valueOf(): number }) => string) | null {
  if (!fmt) {
    return null
  }

  const { prefix, d3Spec, suffix } = parseNumberFormat(fmt)

  if (!d3Spec) {
    return null
  }

  const d3Fn = parseD3Format(d3Spec)

  if (!d3Fn || (!prefix && !suffix)) {
    return d3Fn
  }

  return (value: number | { valueOf(): number }) => `${prefix}${d3Fn(value)}${suffix}`
}

export function formatValueLabel(value: number, format?: string): string {
  return (buildNumberFormatter(format ?? '') ?? String)(value)
}

/** Render `value` as an integer percentage of `total`, e.g. 10/60 → "17%". 0% when total ≤ 0. */
export function percentValueLabel(value: number, total: number): string {
  if (!Number.isFinite(total) || total <= 0) {
    return '0%'
  }
  return `${Math.round((value / total) * 100)}%`
}
