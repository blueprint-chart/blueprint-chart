import { describe, expect, it } from 'vitest'
import { LAYER_KEY_SPECS, LAYER_KEYS, LAYER_KINDS, LAYERS_NEEDING_TARGET } from './layer-keys'
import { parse } from './parser'

describe('layer keys', () => {
  it('lists every layer kind', () => {
    expect(LAYER_KINDS).toEqual(['regions', 'symbols', 'marker', 'area', 'path', 'inset', 'geometry', 'pattern'])
    expect(Object.keys(LAYER_KEYS)).toEqual([...LAYER_KINDS])
  })

  it.each(LAYER_KINDS)('parses a %s block', (kind) => {
    const ast = parse(`chart map {\n ${kind} "x" { }\n}`)
    expect(ast.layers).toEqual([{ type: 'layer', kind, target: 'x', properties: [] }])
  })

  it.each(LAYER_KINDS)('accepts visible on %s', (kind) => {
    expect(LAYER_KEYS[kind].has('visible')).toBe(true)
  })

  it.each(LAYER_KINDS)('gives every key of %s a type, and a check unless it is free text', (kind) => {
    const specs = LAYER_KEY_SPECS[kind]
    expect(Object.keys(specs)).toEqual([...LAYER_KEYS[kind]])
    for (const [key, { type, choices, rule }] of Object.entries(specs)) {
      const isFree = ['text', 'column', 'color'].includes(type)
      const isChecked = Boolean(choices ?? rule)
      expect(isFree || isChecked, `${kind}.${key}`).toBe(true)
    }
  })

  it('needs a target on the layers that are referred to by name', () => {
    expect([...LAYERS_NEEDING_TARGET]).toEqual(['marker', 'geometry', 'pattern'])
  })
})
