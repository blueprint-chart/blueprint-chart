import { renderCode } from './render-code'

const SRC = 'chart line {\n  title = "A"\n\n  data {\n    "x" = 1\n  }\n}'
const BEFORE = 'chart line {\n}'
const AFTER = 'chart line {\n  title = "A"\n}'
const token = (html: string, text: string) => html.match(new RegExp(`<span class="bc-code__body__tokens__token[^"]*" style="([^"]*)">${text}</span>`))?.[1]
const morph = (progress: number, extra = {}) => renderCode({ file: 'a', source: AFTER, previous: BEFORE, progress, ...extra })

describe('renderCode', () => {
  it('draws a tab with the file name', () => {
    const html = renderCode({ file: 'a.bpc', source: SRC })
    expect(html).toContain('<span class="bc-code__bar__tab">a.bpc</span>')
  })

  it('numbers every line', () => {
    const html = renderCode({ file: 'a', source: SRC })
    const numbers = [...html.matchAll(/__number">(\d+)</g)].map(m => m[1])
    expect(numbers).toEqual(['1', '2', '3', '4', '5', '6', '7'])
  })

  it('keeps the final colour on a half-typed string', () => {
    const typed = SRC.indexOf('"A"') + 2
    expect(renderCode({ file: 'a', source: SRC, typed })).toContain('<span class="tok-string">"A</span>')
  })

  it('shows only the lines typed so far', () => {
    const typed = SRC.indexOf('title')
    expect(renderCode({ file: 'a', source: SRC, typed }).match(/__number"/g)).toHaveLength(2)
  })

  it('puts the caret on a new empty line right after a newline', () => {
    const typed = SRC.indexOf('\n') + 1
    const html = renderCode({ file: 'a', source: SRC, typed, caret: true })
    expect(html).toMatch(/__number">2<\/span><span class="bc-code__body__line__text"><\/span><span class="bc-code__body__line__caret">/)
  })

  it('clamps typed to the source', () => {
    expect(renderCode({ file: 'a', source: SRC, typed: -5 }).match(/__number"/g)).toHaveLength(1)
    expect(renderCode({ file: 'a', source: SRC, typed: 9999 })).toBe(renderCode({ file: 'a', source: SRC }))
  })

  it('draws no caret unless asked', () => {
    expect(renderCode({ file: 'a', source: SRC, typed: 5 })).not.toContain('__caret')
  })

  it('lights the focus range and dims the rest', () => {
    const html = renderCode({ file: 'a', source: SRC, focus: [4, 6] })
    expect(html.match(/__line--focus/g)).toHaveLength(3)
    expect(html.match(/__line--dim/g)).toHaveLength(4)
  })

  it('dims nothing without focus', () => {
    expect(renderCode({ file: 'a', source: SRC })).not.toMatch(/--dim|--focus/)
  })

  it('anchors the scroll on the last visible line, or the focus end', () => {
    expect(renderCode({ file: 'a', source: SRC, typed: SRC.indexOf('data') })).toContain('--bc-code-anchor: 4')
    expect(renderCode({ file: 'a', source: SRC, focus: [2, 3] })).toContain('--bc-code-anchor: 3')
  })

  it('splits a block comment across its lines', () => {
    const html = renderCode({ file: 'a', source: 'chart line {\n/* one\ntwo */\n}' })
    expect(html.match(/tok-comment/g)).toHaveLength(2)
  })

  it('escapes the file and the source', () => {
    const html = renderCode({ file: '<a>', source: 'chart line {\n  title = "<b>"\n}' })
    expect(html).toContain('&lt;a&gt;')
    expect(html).not.toContain('<b>')
  })

  it('shows the badge in the bar', () => {
    expect(renderCode({ file: 'a', source: SRC, badge: 'scene 1 of 3' })).toContain('<span class="bc-code__bar__badge">scene 1 of 3</span>')
  })
  it('glides a moved token from its old line to its new one', () => {
    expect(token(morph(0), '}')).toContain('translate(0ch, calc(1 * var(--bc-code-line-height, 1.6em)))')
    expect(token(morph(1), '}')).toContain('translate(0ch, calc(2 * var(--bc-code-line-height, 1.6em)))')
  })
  it('keeps entering tokens hidden until half way', () => {
    expect(token(morph(0.5), 'title')).toContain('opacity: 0')
    expect(token(morph(1), 'title')).toContain('opacity: 1')
  })
  it('fades leaving tokens out by half way', () => {
    const html = renderCode({ file: 'a', source: BEFORE, previous: AFTER, progress: 0.5 })
    expect(token(html, 'title')).toContain('opacity: 0')
  })
  it('tints added lines and keeps the tint at the end', () => {
    expect(morph(1).match(/__line--added/g)).toHaveLength(1)
  })
  it('clamps progress', () => {
    expect(morph(-1)).toBe(morph(0))
    expect(morph(2)).toBe(morph(1))
    expect(morph(0)).not.toBe(morph(1))
  })
  it('scrolls from the old anchor to the new one', () => {
    expect(morph(0)).toContain('--bc-code-anchor: 2')
    expect(morph(1)).toContain('--bc-code-anchor: 3')
  })
  it('ignores typed, caret and focus while morphing', () => {
    expect(morph(0.5, { typed: 3, caret: true, focus: [2, 2] })).toBe(morph(0.5))
  })
  it('escapes token text', () => {
    const html = renderCode({ file: 'a', source: 'chart line {\n  title = "<b>"\n}', previous: BEFORE })
    expect(html).not.toContain('<b>')
    expect(token(html, '"&lt;b&gt;"')).toBeDefined()
  })
})
