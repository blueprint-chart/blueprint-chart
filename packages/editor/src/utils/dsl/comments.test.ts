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

  it('keeps a comment above its block when the blocks change places', () => {
    const oldText = 'chart map {\n  // my note\n  regions {\n    value = "Rate"\n  }\n  data {\n    "FR" = 1\n  }\n}\n'
    const newText = 'chart map {\n  description = "D"\n\n  data {\n    "FR" = 1\n  }\n\n  regions {\n    value = "Rate"\n  }\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart map {\n  description = "D"\n\n  data {\n    "FR" = 1\n  }\n\n  // my note\n  regions {\n    value = "Rate"\n  }\n}\n')
  })

  it('keeps comments next to their properties when the properties change places', () => {
    const oldText = 'chart bar {\n  // biggest first\n  sort = desc\n  title = "A" // short\n}\n'
    const newText = 'chart bar {\n  title = "A"\n  description = "D"\n  sort = desc\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  title = "A" // short\n  description = "D"\n  // biggest first\n  sort = desc\n}\n')
  })

  it('keeps comments next to blocks written on one line', () => {
    const oldText = 'chart map {\n  // my note\n  regions { value = "Rate" /* per person */ } // end\n  data { "FR" = 1 }\n}\n'
    const newText = 'chart map {\n  data {\n    "FR" = 1\n  }\n  regions {\n    value = "Rate"\n  }\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart map {\n  data {\n    "FR" = 1\n  }\n  // my note\n  regions {\n    value = "Rate" /* per person */\n  } // end\n}\n')
  })

  it('does not mix up the same property in the chart and in a scene', () => {
    const oldText = 'chart bar {\n  scene "One" {\n    // in the scene\n    title = "S"\n  }\n  // in the chart\n  title = "A"\n}\n'
    const newText = 'chart bar {\n  title = "B"\n  scene "One" {\n    title = "S"\n  }\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  // in the chart\n  title = "B"\n  scene "One" {\n    // in the scene\n    title = "S"\n  }\n}\n')
  })

  it('keeps comments in place when the chart type and a scene name change', () => {
    const oldText = 'chart bar { // type\n  scene "One" {\n    // why\n    title = "S"\n  }\n}\n'
    const newText = 'chart line {\n  scene "Two" {\n    title = "S"\n  }\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart line { // type\n  scene "Two" {\n    // why\n    title = "S"\n  }\n}\n')
  })

  it('keeps the comment of the second block when the first one is removed', () => {
    const oldText = 'chart bar {\n  range {\n    // one\n    start = 1\n  }\n  range {\n    // two\n    start = 2\n  }\n}\n'
    const newText = 'chart bar {\n  range {\n    start = 2\n  }\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n    // one\n  range {\n    // two\n    start = 2\n  }\n}\n')
  })

  it('matches data rows whose labels are written in another way', () => {
    const oldText = 'chart bar {\n  data {\n    // home\n    "France" = 1\n    New Zealand\t2 // far\n  }\n}\n'
    const newText = 'chart bar {\n  data {\n    "New Zealand" = 2\n    France = 1\n  }\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  data {\n    "New Zealand" = 2 // far\n    // home\n    France = 1\n  }\n}\n')
  })

  it('indents the comment at the end of a removed line', () => {
    const oldText = 'chart bar {\n  title = "A" // why\n  sort = asc\n}\n'
    const newText = 'chart bar {\n  sort = asc\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  // why\n  sort = asc\n}\n')
  })

  it('does not read a block comment that is never closed', () => {
    const oldText = 'chart bar {\n  // why\n  title = "A"\n  /* open\n}\n'
    const newText = 'chart bar {\n  title = "B"\n}\n'
    expect(keepComments(oldText, newText)).toBe('chart bar {\n  // why\n  title = "B"\n}\n')
  })

  it('keeps comments when thousands of data rows change', () => {
    const rowsFrom = (value: number) => Array.from({ length: 20000 }, (_, index) => `    "Row ${index}" = ${index + value}`)
    const textWith = (rows: string[]) => ['chart bar {', '  data {', ...rows, '  }', '}', ''].join('\n')
    const oldText = textWith(['    // first', ...rowsFrom(1)])
    const newText = textWith(rowsFrom(2))
    const kept = keepComments(oldText, newText)
    expect(kept).toBe(textWith(['    // first', ...rowsFrom(2)]))
  })
})
