import type { ChartNode } from './types'
import { describeUnknownBlock, isUnknownBlock } from './blocks'
import { parse as peggyParse } from './grammar'
import { LAYER_KINDS } from './layer-kinds'

export function parse(input: string): ChartNode {
  try {
    return peggyParse(input, { layerKinds: LAYER_KINDS, describeUnknownBlock, isUnknownBlock })
  }
  catch (e: unknown) {
    if (e instanceof Error && 'location' in e) {
      const loc = (e as Error & { location: { start: { line: number, column: number } } }).location
      const err = new SyntaxError(`${e.message} at ${loc.start.line}:${loc.start.column}`)
      ;(err as SyntaxError & { location: typeof loc }).location = loc
      throw err
    }
    throw e
  }
}
