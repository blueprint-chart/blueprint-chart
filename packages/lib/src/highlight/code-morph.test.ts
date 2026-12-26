import { expect, it } from 'vitest'
import { morphTokens, type CodeMorph } from './code-morph'

const BASE = 'chart bar {\n  title = "A"\n\n  scene "One" {\n    highlight "x"\n  }\n}'
const moved = (morph: CodeMorph) => morph.tokens.filter(t => t.from && t.to && (t.from.line !== t.to.line || t.from.column !== t.to.column))

it('keeps every token in place when nothing changes', () => {
  const morph = morphTokens(BASE, BASE)
  expect(moved(morph)).toEqual([])
  expect(morph.added).toEqual([])
  expect(morph.tokens.every(t => t.from && t.to)).toBe(true)
})
it('appending a scene moves only the closing brace', () => {
  const source = BASE.replace(/\n}$/, '\n\n  scene "Two" {\n    highlight "y"\n  }\n}')
  const morph = morphTokens(BASE, source)
  expect(moved(morph).map(t => t.text)).toEqual(['}'])
  expect(moved(morph)[0].from).toEqual({ line: 7, column: 0 })
  expect(moved(morph)[0].to).toEqual({ line: 11, column: 0 })
  expect(morph.tokens.filter(t => !t.to)).toEqual([])
  expect(morph.added).toEqual([8, 9, 10])
})
it('inserting a scene in the middle tints only the inserted lines', () => {
  const previous = BASE.replace(/\n}$/, '\n\n  scene "Three" {\n    highlight "z"\n  }\n}')
  const source = BASE.replace(/\n}$/, '\n\n  scene "Two" {\n    highlight "y"\n  }\n\n  scene "Three" {\n    highlight "z"\n  }\n}')
  expect(morphTokens(previous, source).added).toEqual([8, 9, 10])
})
it('removing a scene fades its tokens and glides the rest up', () => {
  const source = BASE.replace(/\n\n {2}scene "One" \{\n {4}highlight "x"\n {2}\}/, '')
  const morph = morphTokens(BASE, source)
  expect(morph.tokens.filter(t => !t.to).map(t => t.text)).toEqual(['scene', '"One"', '{', 'highlight', '"x"', '}'])
  expect(morph.tokens.find(t => t.text === '}' && t.to)!.to).toEqual({ line: 3, column: 0 })
})
it('pairs the unchanged tokens of an edited line and tints it', () => {
  const morph = morphTokens(BASE, BASE.replace('"A"', '"B"'))
  expect(morph.tokens.find(t => t.text === 'title')!.from).toEqual({ line: 2, column: 2 })
  expect(morph.tokens.find(t => t.text === '"A"')!.to).toBeUndefined()
  expect(morph.tokens.find(t => t.text === '"B"')!.from).toBeUndefined()
  expect(morph.added).toEqual([2])
})
it('counts columns in code points', () => {
  const source = 'chart bar {\n  data {\n    "CO₂" = 1\n  }\n}'
  const morph = morphTokens(source, source)
  expect(morph.tokens.find(t => t.text === '=')!.to).toEqual({ line: 3, column: 10 })
})
it('counts an astral character as one column', () => {
  const source = 'chart bar {\n  data {\n    "a😀" = 1\n  }\n}'
  const morph = morphTokens(source, source)
  expect(morph.tokens.find(t => t.text === '=')!.to).toEqual({ line: 3, column: 9 })
})
it('reports both line counts', () => {
  const morph = morphTokens(BASE, 'chart bar {\n}')
  expect([morph.previousLines, morph.sourceLines]).toEqual([7, 2])
})
