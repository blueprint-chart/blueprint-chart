import { describe, expect, it } from 'vitest'
import { keepComments } from './comments'

describe('keepComments', () => {
  it('returns the new text when the old text has no comments', () => {
    expect(keepComments('chart bar {\n  sort = asc\n}\n', 'chart bar {\n}\n')).toBe('chart bar {\n}\n')
  })

  it('keeps a comment above a line whose value changed', () => {
    const oldText = 'chart bar {\n  // the title\n  title = "A"\n  // the note\n  note = "N"\n}\n'
    const newText = 'chart bar {\n  title = "B"\n  note = "M"\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  // the title\n  title = "B"\n  // the note\n  note = "M"\n}\n')
  })

  it('keeps comments at the end of a line', () => {
    const oldText = 'chart bar {\n  title = "A" // one\n  note = "N" /* two */\n}\n'
    const newText = 'chart bar {\n  title = "B"\n  note = "N"\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  title = "B" // one\n  note = "N" /* two */\n}\n')
  })

  it('keeps a comment of several lines in one piece', () => {
    const oldText = 'chart bar {\n  /* one\n\n  } two */\n  title = "A"\n}\n'
    const newText = 'chart bar {\n  title = "A"\n  note = "N"\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  /* one\n\n  } two */\n  title = "A"\n  note = "N"\n}\n')
  })

  it('keeps the comments of a removed line', () => {
    const oldText = 'chart bar {\n  title = "A"\n  // why\n  note = "N"\n}\n'
    const newText = 'chart bar {\n  title = "A"\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  title = "A"\n  // why\n}\n')
  })

  it('keeps comments before and after the chart', () => {
    const oldText = '// first\nchart bar {\n}\n// last\n'
    const newText = 'chart bar {\n  title = "A"\n}\n'
    expect(keepComments(oldText, newText)).toBe('// first\nchart bar {\n  title = "A"\n}\n// last\n')
  })

  it('does not read a comment inside a quoted value of several lines', () => {
    const oldText = 'chart bar {\n  // why\n  note = "See\nhttps://a.org"\n}\n'
    const newText = 'chart bar {\n  title = "A"\n  note = "See\\nhttps://a.org"\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  title = "A"\n  // why\n  note = "See\\nhttps://a.org"\n}\n')
  })

  it('does not read a comment inside a quoted value', () => {
    const oldText = 'chart bar {\n  sourceUrl = "https://a.org/*"\n}\n'
    const newText = 'chart bar {\n  sourceUrl = "https://b.org"\n}\n'
    expect(keepComments(oldText, newText)).toBe(newText)
  })
})
