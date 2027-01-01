import { highlightDsl } from '.'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, LAYER_KINDS: [...lib.LAYER_KINDS, 'flow'] }
})

describe('highlighting of layer kinds', () => {
  it('highlights a kind as soon as it is in the list', () => {
    const html = highlightDsl('chart map {\nflow "x" {\n}\n}')
    expect(html).toContain('<span class="tok-keyword">flow</span>')
  })

  it.each(['stream', 'flows', 'region', 'Regions'])('leaves %s, which is not in the list, as an identifier', (word) => {
    const html = highlightDsl(`chart map {\n${word} "x" {\n}\n}`)
    expect(html).toContain(`<span class="tok-variableName">${word}</span>`)
  })
})
