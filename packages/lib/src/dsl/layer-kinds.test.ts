import { describe, expect, it, vi } from 'vitest'
import { parse } from './parser'

vi.mock('./layer-kinds', async (importOriginal) => {
  const original = await importOriginal<typeof import('./layer-kinds')>()
  return { LAYER_KINDS: [...original.LAYER_KINDS, 'flow'] }
})

describe('layer kinds', () => {
  it('parses a kind as soon as it is in the list', () => {
    const { layers } = parse('chart map { flow "x" { } }')
    expect(layers).toEqual([{ type: 'layer', kind: 'flow', target: 'x', properties: [] }])
  })

  it.each(['stream', 'flows', 'region', 'Regions'])('rejects a %s block, which is not in the list', (word) => {
    expect(() => parse(`chart map { ${word} "x" { } }`)).toThrow(SyntaxError)
  })
})
