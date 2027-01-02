import { describe, expect, it } from 'vitest'
import { BLOCKS, describeUnknownBlock, isUnknownBlock } from './blocks'
import { parse as peggyParse } from './grammar'
import { LAYER_KINDS } from './layer-kinds'
import { parse } from './parser'

interface Expectation {
  type: string
  text?: string
}

function readExpectedKeywords(code: string): string[] {
  try {
    peggyParse(code, { layerKinds: LAYER_KINDS, describeUnknownBlock, isUnknownBlock })
  }
  catch (error) {
    const { expected } = error as { expected: Expectation[] }
    const texts = expected.map(({ text }) => text ?? '')
    return texts.filter(text => /^[a-z-]+$/.test(text))
  }
  return []
}

describe('BLOCKS', () => {
  it('lists the block keywords of the grammar', () => {
    const keywords = readExpectedKeywords('chart map { !')
    expect(new Set(BLOCKS)).toEqual(new Set([...keywords, ...LAYER_KINDS]))
  })

  it.each(BLOCKS)('does not call a broken %s block unknown', (block) => {
    expect(() => parse(`chart map { ${block} { ! } }`)).toThrow(/^(?!Unknown block)/)
  })
})
