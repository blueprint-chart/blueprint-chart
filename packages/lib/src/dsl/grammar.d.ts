import type { ChartNode } from './types'

export interface ParseOptions {
  layerKinds: readonly string[]
}

export function parse(input: string, options: ParseOptions): ChartNode
