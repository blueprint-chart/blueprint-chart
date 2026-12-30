import type { ChartNode } from './types'

export interface ParseOptions {
  isUnknownBlock: (name: string) => boolean
  describeUnknownBlock: (name: string) => string
}

export function parse(input: string, options?: ParseOptions): ChartNode
