import { LAYER_KINDS } from '@blueprint-chart/lib'
// @ts-expect-error generated file
import { LayerKind } from './bpc-parser.terms.js'

const NO_TERM = -1
const KINDS: ReadonlySet<string> = new Set(LAYER_KINDS)

/** The generated parser calls this for each identifier. */
export function layerKind(word: string): number {
  return KINDS.has(word) ? LayerKind : NO_TERM
}
