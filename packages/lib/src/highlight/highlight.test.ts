import { highlightBpc } from './highlight'

describe('highlightBpc', () => {
  it('highlights keywords with tok-keyword class', () => {
    const html = highlightBpc('chart line {\n}')
    expect(html).toContain('<span class="tok-keyword">chart</span>')
  })

  it('highlights strings with tok-string class', () => {
    const html = highlightBpc('chart line {\ntitle = "Hello"\n}')
    expect(html).toContain('tok-string')
    expect(html).toContain('Hello')
  })

  it('highlights numbers with tok-number class', () => {
    const html = highlightBpc('chart line {\nwidth = 400\n}')
    expect(html).toContain('<span class="tok-number">400</span>')
  })

  it('highlights percentages with tok-number class', () => {
    const html = highlightBpc('chart bar {\ndata {\nA = 50%\n}\n}')
    expect(html).toContain('tok-number')
    expect(html).toContain('50%')
  })

  it('highlights block keywords', () => {
    const dsl = 'chart line {\ndata {\n}\ncolorize "A" {\n}\nseries "B" {\n}\n}'
    const html = highlightBpc(dsl)
    expect(html).toContain('<span class="tok-keyword">data</span>')
    expect(html).toContain('<span class="tok-keyword">colorize</span>')
    expect(html).toContain('<span class="tok-keyword">series</span>')
  })

  it('highlights highlight keyword (block form)', () => {
    const dsl = 'chart line {\nhighlight "A" {\n}\n}'
    const html = highlightBpc(dsl)
    expect(html).toContain('<span class="tok-keyword">highlight</span>')
  })

  it('highlights bodyless highlight keyword', () => {
    const html = highlightBpc('chart line {\nhighlight "2021"\n}')
    expect(html).toContain('<span class="tok-keyword">highlight</span>')
    expect(html).toContain('2021')
  })

  it('highlights the kebab-case area-fill keyword', () => {
    const html = highlightBpc('chart line {\narea-fill "A" "B" {\n}\n}')
    expect(html).toContain('<span class="tok-keyword">area-fill</span>')
  })

  it('highlights the overlay keyword', () => {
    const html = highlightBpc('chart bar-vertical {\noverlay "Min" "Max" {\n}\n}')
    expect(html).toContain('<span class="tok-keyword">overlay</span>')
  })

  it('highlights annotation as a keyword', () => {
    const html = highlightBpc('chart line {\nscene "s" {\nannotation "abc12" {\nrepeat = true\n}\n}\n}')
    expect(html).toContain('<span class="tok-keyword">annotation</span>')
  })

  it('highlights range as a keyword', () => {
    const html = highlightBpc('chart line {\nscene "s" {\nrange {\nrepeat = true\n}\n}\n}')
    expect(html).toContain('<span class="tok-keyword">range</span>')
  })

  it('highlights block comments with the tok-comment class', () => {
    const html = highlightBpc('chart line {\n/* a comment */\ntitle = "Hi"\n}')
    expect(html).toContain('<span class="tok-comment">/* a comment */</span>')
  })

  it('highlights note as a keyword in the block form', () => {
    const html = highlightBpc('chart line {\nnote {\ntext = "hi"\n}\n}')
    expect(html).toContain('<span class="tok-keyword">note</span>')
  })

  it('highlights a top-level note property key as an identifier, not a keyword', () => {
    const html = highlightBpc('chart line {\nnote = "footnote"\n}')
    expect(html).toContain('<span class="tok-variableName">note</span>')
    expect(html).not.toContain('<span class="tok-keyword">note</span>')
  })

  it('highlights scene keyword', () => {
    const html = highlightBpc('chart line {\nscene "intro" {\n}\n}')
    expect(html).toContain('<span class="tok-keyword">scene</span>')
  })

  it('treats series meta-row key as a plain identifier inside data', () => {
    const html = highlightBpc('chart bar {\ndata {\nseries = "X","Y"\n"2000" = 1,2\n}\n}')
    expect(html).toContain('series')
    expect(html).toContain('tok-string')
  })

  it('escapes HTML entities in plain text', () => {
    const html = highlightBpc('chart line {\ntitle = "<b>"\n}')
    expect(html).toContain('&lt;b&gt;')
    expect(html).not.toContain('<b>')
  })

  it('returns plain text when input is empty', () => {
    expect(highlightBpc('')).toBe('')
  })

  it('highlights identifiers with tok-variableName', () => {
    const html = highlightBpc('chart line {\ncolor = red\n}')
    expect(html).toContain('tok-variableName')
  })
})
