import { describe, expect, it } from 'vitest'
import { EditorState, Text } from '@codemirror/state'
import { buildDiagnostics, locationToOffset } from './diagnostics'

function docOf(text: string) {
  return EditorState.create({ doc: text }).doc
}

describe('locationToOffset', () => {
  const doc = docOf('chart bar {\n  title = "A"\n}\n') // line 1 starts at 0, line 2 at 12

  it('maps line/column (1-based) to an absolute offset', () => {
    expect(locationToOffset(doc, 2, 3)).toBe(doc.line(2).from + 2)
  })

  it('clamps an out-of-range line to the last line', () => {
    expect(locationToOffset(doc, 999, 1)).toBe(doc.line(doc.lines).from)
  })

  it('clamps a non-positive column to the line start', () => {
    expect(locationToOffset(doc, 2, 0)).toBe(doc.line(2).from)
  })

  it('clamps an out-of-range column to the line end', () => {
    expect(locationToOffset(doc, 2, 9999)).toBe(doc.line(2).to)
  })
})

describe('buildDiagnostics', () => {
  const doc = docOf('chart bar {\n  oops\n}\n')

  it('returns no diagnostics on success', () => {
    expect(buildDiagnostics({ success: true }, doc)).toEqual([])
  })

  it('reports validation warnings as lint warnings', () => {
    const doc = Text.of(['chart bar-vertical {', '  highlight "Nope"', '  data {', '    "a" = 1', '  }', '}'])
    const diags = buildDiagnostics({ success: true }, doc)
    expect(diags).toContainEqual(expect.objectContaining({ severity: 'warning' }))
  })

  it('returns no diagnostics for a null result', () => {
    expect(buildDiagnostics(null, doc)).toEqual([])
  })

  it('places an error diagnostic at the reported location', () => {
    const diags = buildDiagnostics(
      { success: false, error: 'Expected "}" at 2:3', location: { line: 2, column: 3 } },
      doc,
    )
    expect(diags).toHaveLength(1)
    expect(diags[0].severity).toBe('error')
    expect(diags[0].from).toBe(doc.line(2).from + 2)
    expect(diags[0].to).toBe(doc.line(2).to)
    expect(diags[0].message).toBe('Expected "}" at 2:3')
  })

  it('falls back to a document-wide diagnostic when there is no location', () => {
    const diags = buildDiagnostics({ success: false, error: 'broken' }, doc)
    expect(diags).toEqual([{ from: 0, to: doc.length, severity: 'error', message: 'broken' }])
  })

  it('underlines the last character for an end-of-line/EOF error (never zero-width)', () => {
    // 'expected }' / unexpected-end errors report a column past the line end.
    const oneLine = docOf('chart bar {')
    const diags = buildDiagnostics(
      { success: false, error: 'unexpected end', location: { line: 1, column: 99 } },
      oneLine,
    )
    expect(diags).toHaveLength(1)
    expect(diags[0].to).toBe(oneLine.line(1).to)
    expect(diags[0].from).toBe(oneLine.line(1).to - 1)
    expect(diags[0].from).toBeLessThan(diags[0].to) // visible underline, not a point
  })
})

describe('buildDiagnostics on semantic errors the parser accepts', () => {
  const VALID = 'chart bar-vertical {\n  data {\n    "A" = 1\n  }\n}\n'

  it('reports an unknown chart type on the chart header', () => {
    const doc = docOf('chart nope-o-gram {\n  data {\n    "A" = 1\n  }\n}\n')
    const [diagnostic, ...rest] = buildDiagnostics({ success: true }, doc)

    expect(rest).toEqual([])
    expect(diagnostic.severity).toBe('error')
    expect(diagnostic.message).toContain('nope-o-gram')
    expect(diagnostic.from).toBe(doc.line(1).from)
    expect(diagnostic.to).toBe(doc.line(1).to)
  })

  it('passes on the suggestion the validator already computed', () => {
    const doc = docOf('chart aera {\n  data {\n    "A" = 1\n  }\n}\n')
    const [diagnostic] = buildDiagnostics({ success: true }, doc)

    expect(diagnostic.message).toContain('Did you mean "area"?')
  })

  it('reports an unknown property', () => {
    const doc = docOf('chart bar-vertical {\n  flurbleWidth = 3\n\n  data {\n    "A" = 1\n  }\n}\n')
    const messages = buildDiagnostics({ success: true }, doc).map(d => d.message)

    expect(messages.join(' ')).toContain('flurbleWidth')
  })

  it.each([
    ['a bad value in an inset', 'inset {\n    // too large\n    size = 400\n  }', '    size = 400', 'inset size must be a number from 1 to 100; got "400".'],
    ['a bad value in a symbols layer', 'symbols {\n    cluster = 20\n    shape = "sqare"\n  }', '    shape = "sqare"', 'Did you mean "square"?'],
    ['unknown steps in a regions layer', 'regions {\n    steps = "wild"\n  }', '    steps = "wild"', 'regions steps must be one of'],
    ['an unknown scale in a regions layer', 'regions {\n    scale = "divergent"\n  }', '    scale = "divergent"', 'Did you mean "diverging"?'],
    ['an unknown label position of a marker', 'marker "A" {\n    at = "0,0"\n    labelPosition = "top"\n  }', '    labelPosition = "top"', 'marker labelPosition must be one of'],
    ['an unknown key in a scene', 'scene "a" {\n    zoom = 3\n    subtitel = "A"\n  }', '    subtitel = "A"', 'subtitel'],
    ['a chart option', 'zoom = 40', '  zoom = 40', 'zoom must be a number from 0 to 20; got "40".'],
    ['an unknown basemap', 'basemap = "world-country"', '  basemap = "world-country"', 'Unknown basemap "world-country". Did you mean "world-countries"?'],
    ['a marker without a position', 'marker "A" {\n    style = "pin"\n  }', '  marker "A" {', 'Marker "A" has no valid position'],
    ['an undefined geometry', 'basemap = "geometry:zone"', '  basemap = "geometry:zone"', 'Geometry "zone" is not defined'],
  ])('marks the line of %s', (_, body, markedLine, message) => {
    const doc = docOf(`chart map {\n  title = "A"\n\n  ${body}\n}\n`)
    const [diagnostic, ...rest] = buildDiagnostics({ success: true }, doc)

    expect(rest).toEqual([])
    expect(doc.sliceString(diagnostic.from, diagnostic.to)).toBe(markedLine)
    expect(diagnostic.message).toContain(message)
  })

  it.each([
    ['marker "A" { style = "pin" }', 'Marker "A" has no valid position. Add at = "longitude,latitude".'],
    ['geometry "route" { topojson = "{}" }\npath { stroke = "red" }', 'A path needs a geometry. Add geometry = "route".'],
  ])('says what to add to %j', (body, message) => {
    const [diagnostic] = buildDiagnostics({ success: true }, docOf(`chart map {\n${body}\n}\n`))

    expect(diagnostic.message).toBe(message)
  })

  it('stays quiet on a chart with nothing wrong with it', () => {
    expect(buildDiagnostics({ success: true }, docOf(VALID))).toEqual([])
  })

  it('stays quiet when the document does not parse, since the parse error is already reported', () => {
    expect(buildDiagnostics({ success: true }, docOf('!!!'))).toEqual([])
  })
})
