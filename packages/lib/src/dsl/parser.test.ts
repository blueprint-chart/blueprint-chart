import { describe, expect, it } from 'vitest'
import { DslNodeType, AnnotationKind } from '../enums'
import { parse } from './parser'
import { serialize } from './serializer'

const SIMPLE_CHART = `chart horizontal-bar {
  title = "Couverture médiatique"
  sort = descending

  data {
    "20 Minutes" = 61.11%
    "BFMTV"      = 53.85%
    "Guardian"   = 44.44%
    "LeMonde"    = 75.00%
  }

  colorize "Guardian" {
    color = "#e53e3e"
    label = "Leader"
  }
}`

const CHART_WITH_SCENES = `chart horizontal-bar {
  title = "Couverture médiatique en 2025"
  sort = descending

  data {
    "20 Minutes" = 61%
    "BFMTV"      = 53%
    "Guardian"   = 44%
    "LeMonde"    = 75%
  }

  scene "Le leader" {
    sort = descending

    colorize "LeMonde" {
      color = "#e53e3e"
      label = "Leader"
    }
  }

  scene "Le moins bon" {
    sort = ascending

    colorize "Guardian" {
      color = "#45a"
      label = "Le pire"
    }
  }

  scene "Année suivante" {
    title = "Couverture médiatique en 2026"

    data {
      "20 Minutes" = 51%
      "BFMTV"      = 73%
      "Guardian"   = 84%
      "LeMonde"    = 25%
    }
  }
}`

describe('parser', () => {
  describe('simple chart', () => {
    it('parses the chart type', () => {
      const ast = parse(SIMPLE_CHART)
      expect(ast.type).toBe(DslNodeType.Chart)
      expect(ast.chartType).toBe('horizontal-bar')
    })

    it('parses chart properties', () => {
      const ast = parse(SIMPLE_CHART)
      expect(ast.properties).toHaveLength(2)
      expect(ast.properties[0]).toEqual({
        type: DslNodeType.Property,
        key: 'title',
        value: 'Couverture médiatique',
        isPercentage: false,
      })
      expect(ast.properties[1]).toEqual({
        type: DslNodeType.Property,
        key: 'sort',
        value: 'descending',
        isPercentage: false,
      })
    })

    it('parses data block', () => {
      const ast = parse(SIMPLE_CHART)
      expect(ast.data).not.toBeNull()
      expect(ast.data!.entries).toHaveLength(4)
      expect(ast.data!.entries[0]).toEqual({
        type: DslNodeType.Property,
        key: '20 Minutes',
        value: 61.11,
        isPercentage: true,
      })
      expect(ast.data!.entries[3]).toEqual({
        type: DslNodeType.Property,
        key: 'LeMonde',
        value: 75,
        isPercentage: true,
      })
    })

    it('parses colorize block', () => {
      const ast = parse(SIMPLE_CHART)
      expect(ast.colorizes).toHaveLength(1)
      expect(ast.colorizes[0].target).toBe('Guardian')
      expect(ast.colorizes[0].properties).toHaveLength(2)
      expect(ast.colorizes[0].properties[0]).toEqual({
        type: DslNodeType.Property,
        key: 'color',
        value: '#e53e3e',
        isPercentage: false,
      })
    })

    it('has no scenes', () => {
      const ast = parse(SIMPLE_CHART)
      expect(ast.scenes).toHaveLength(0)
    })
  })

  describe('chart with scenes', () => {
    it('parses three scenes', () => {
      const ast = parse(CHART_WITH_SCENES)
      expect(ast.scenes).toHaveLength(3)
    })

    it('parses scene names', () => {
      const ast = parse(CHART_WITH_SCENES)
      expect(ast.scenes[0].name).toBe('Le leader')
      expect(ast.scenes[1].name).toBe('Le moins bon')
      expect(ast.scenes[2].name).toBe('Année suivante')
    })

    it('parses scene properties', () => {
      const ast = parse(CHART_WITH_SCENES)
      expect(ast.scenes[0].properties).toEqual([
        { type: DslNodeType.Property, key: 'sort', value: 'descending', isPercentage: false },
      ])
    })

    it('parses colorizes inside scenes', () => {
      const ast = parse(CHART_WITH_SCENES)
      expect(ast.scenes[0].colorizes).toHaveLength(1)
      expect(ast.scenes[0].colorizes[0].target).toBe('LeMonde')
      expect(ast.scenes[1].colorizes).toHaveLength(1)
      expect(ast.scenes[1].colorizes[0].target).toBe('Guardian')
    })

    it('parses highlight block', () => {
      const ast = parse('chart line {\n  highlight "China"\n}')
      expect(ast.highlights).toHaveLength(1)
      expect(ast.highlights[0].type).toBe(DslNodeType.Highlight)
      expect(ast.highlights[0].target).toBe('China')
    })

    it('parses highlight inside scenes', () => {
      const ast = parse('chart line {\n  scene "focus" {\n    highlight "China"\n  }\n}')
      expect(ast.scenes[0].highlights).toHaveLength(1)
      expect(ast.scenes[0].highlights[0].target).toBe('China')
    })

    it('parses data inside scenes', () => {
      const ast = parse(CHART_WITH_SCENES)
      expect(ast.scenes[2].data).not.toBeNull()
      expect(ast.scenes[2].data!.entries).toHaveLength(4)
      expect(ast.scenes[2].data!.entries[0]).toEqual({
        type: DslNodeType.Property,
        key: '20 Minutes',
        value: 51,
        isPercentage: true,
      })
    })

    it('has no data in scenes without data block', () => {
      const ast = parse(CHART_WITH_SCENES)
      expect(ast.scenes[0].data).toBeNull()
    })

    it('parses scene with no name', () => {
      const ast = parse('chart bar {\n  scene {\n    title = "unnamed"\n  }\n}')
      expect(ast.scenes).toHaveLength(1)
      expect(ast.scenes[0].name).toBeNull()
      expect(ast.scenes[0].properties).toHaveLength(1)
    })

    it('parses scene with series', () => {
      const ast = parse('chart line {\n  scene "S1" {\n    series "Revenue" {\n      color = "#f00"\n    }\n  }\n}')
      expect(ast.scenes).toHaveLength(1)
      expect(ast.scenes[0].series).toHaveLength(1)
      expect(ast.scenes[0].series[0].name).toBe('Revenue')
    })

    it('parses scene with transforms', () => {
      const ast = parse('chart line {\n  scene "S1" {\n    transform cumulative {\n      enabled = true\n    }\n  }\n}')
      expect(ast.scenes).toHaveLength(1)
      expect(ast.scenes[0].transforms).toHaveLength(1)
      expect(ast.scenes[0].transforms[0].transformType).toBe('cumulative')
    })

    it('rejects the dropped "step" alias for scene', () => {
      expect(() => parse('chart bar {\n  step "Old" {\n    title = "compat"\n  }\n}')).toThrow(SyntaxError)
    })
  })

  describe('error handling', () => {
    it('throws on missing chart keyword', () => {
      expect(() => parse('foo {}')).toThrow(/Expected "chart"/)
    })

    it.each([
      ['region { }', 'region', 'regions'],
      ['choropleth { }', 'choropleth', 'regions'],
      ['markers "Paris" { }', 'markers', 'marker'],
      ['overlays "Min" "Max" { }', 'overlays', 'overlay'],
    ])('names the unknown block of %s and suggests the nearest one', (block, name, suggestion) => {
      const message = `Unknown block \`${name}\`. Did you mean \`${suggestion}\`?`
      expect(() => parse(`chart map {\n  ${block}\n}`)).toThrow(`${message} at 2:3`)
      expect(() => parse(`chart map {\n  scene "S" {\n    ${block}\n  }\n}`)).toThrow(`${message} at 3:5`)
    })

    it('names an unknown block that is close to no other', () => {
      expect(() => parse('chart map { whatever { } }')).toThrow('Unknown block `whatever`. at 1:13')
    })

    it.each(['data "x" { }', 'scene "S" { scene "T" { } }', 'regions "a" "b" { }', 'constructor = { }'])('does not call the block of %s unknown', (block) => {
      expect(() => parse(`chart map { ${block} }`)).toThrow(/^Expected/)
    })

    it('throws on missing opening brace', () => {
      expect(() => parse('chart bar }')).toThrow(/Expected "\{"/)
    })

    it('throws on missing closing brace', () => {
      expect(() => parse('chart bar { title = "x"')).toThrow(/Expected/)
    })

    it('throws on missing equals in property', () => {
      expect(() => parse('chart bar { title "x" }')).toThrow(/Expected "="/)
    })

    it('throws on invalid property value', () => {
      expect(() => parse('chart bar { title = { } }')).toThrow(/Expected/)
    })

    it('throws a friendly error on missing colorize target', () => {
      expect(() => parse('chart bar { colorize { } }')).toThrow(/colorize needs a quoted target/)
    })

    it('throws a friendly error on missing annotation target', () => {
      expect(() => parse('chart bar { annotation { } }')).toThrow(/annotation needs a quoted target/)
    })

    it('throws a friendly error on missing area-fill targets', () => {
      expect(() => parse('chart line-multi { area-fill { } }')).toThrow(/area-fill needs two quoted targets/)
    })

    it('throws a friendly error on missing series name', () => {
      expect(() => parse('chart line { series { } }')).toThrow(/series needs a quoted name/)
    })

    it('throws a friendly error on missing highlight target', () => {
      expect(() => parse('chart line { highlight { } }')).toThrow(/highlight needs a quoted target/)
    })

    it('throws a friendly error on one-target area-fill', () => {
      expect(() => parse('chart line-multi { area-fill "Revenue" { } }')).toThrow(/two quoted targets/)
    })

    it('reports an in-body error for a malformed highlight body, not a target hint', () => {
      let message = ''
      try {
        parse('chart line { highlight "X" { color = } }')
      }
      catch (e) {
        message = (e as Error).message
      }
      expect(message).not.toBe('')
      // The bodyless alternative must not mask the malformed body: we should
      // not see the friendly "needs a quoted target" hint, nor a stray-`{` shape.
      expect(message).not.toMatch(/highlight needs a quoted target/)
      expect(message).not.toMatch(/Expected .*"\{"/)
      // Error should point past the opening brace, into the body.
      const loc = message.match(/(\d+):(\d+)$/)
      expect(loc).not.toBeNull()
      const column = Number(loc![2])
      // `chart line { highlight "X" { ` — the `{` of the body is at column 28.
      expect(column).toBeGreaterThan(28)
    })

    it('parses a bodyless highlight followed by another member on the next line', () => {
      const ast = parse('chart line {\n  highlight "X"\n  title = "t"\n}')
      expect(ast.highlights).toHaveLength(1)
      expect(ast.highlights[0].target).toBe('X')
      expect(ast.properties.some(p => p.key === 'title' && p.value === 't')).toBe(true)
    })

    it('parses a bodyless highlight as the last member before the closing brace', () => {
      const ast = parse('chart line {\n  highlight "X"\n}')
      expect(ast.highlights).toHaveLength(1)
      expect(ast.highlights[0].target).toBe('X')
    })

    it('still parses a bodied highlight after the lookahead fix', () => {
      const ast = parse('chart line {\n  highlight "X" {\n    color = "#f00"\n  }\n}')
      // bodied highlight becomes a colorize node with fromHighlight
      expect(ast.colorizes).toHaveLength(1)
      expect(ast.colorizes[0].target).toBe('X')
    })

    it('includes line and column in error', () => {
      try {
        parse('chart bar {\n  title "x"\n}')
        expect.fail('Should have thrown')
      }
      catch (e) {
        expect((e as Error).message).toMatch(/2:\d+/)
      }
    })

    it('reports duplicate data block with line and column', () => {
      const src = 'chart bar {\n  data {\n    "A" = 1\n  }\n  data {\n    "B" = 2\n  }\n}'
      try {
        parse(src)
        expect.fail('Should have thrown')
      }
      catch (e) {
        expect((e as Error).message).toMatch(/duplicate data block/)
        expect((e as Error).message).toMatch(/\d+:\d+/)
      }
    })
  })

  describe('tabular/TSV data syntax', () => {
    it('parses tab-separated data entries', () => {
      const ast = parse('chart bar {\n  data {\n    Apple\t42\n    Banana\t58\n  }\n}')
      expect(ast.data).not.toBeNull()
      expect(ast.data!.entries).toHaveLength(2)
      expect(ast.data!.entries[0]).toEqual({
        type: DslNodeType.Property,
        key: 'Apple',
        value: 42,
        isPercentage: false,
      })
      expect(ast.data!.entries[1]).toEqual({
        type: DslNodeType.Property,
        key: 'Banana',
        value: 58,
        isPercentage: false,
      })
    })

    it('parses tab-separated percentage values', () => {
      const ast = parse('chart bar {\n  data {\n    Sales\t75%\n  }\n}')
      expect(ast.data!.entries[0]).toEqual({
        type: DslNodeType.Property,
        key: 'Sales',
        value: 75,
        isPercentage: true,
      })
    })

    it('parses tab-separated labels with spaces', () => {
      const ast = parse('chart bar {\n  data {\n    New York\t100\n    Los Angeles\t80\n  }\n}')
      expect(ast.data!.entries[0].key).toBe('New York')
      expect(ast.data!.entries[1].key).toBe('Los Angeles')
    })

    it('parses tab-separated string values', () => {
      const ast = parse('chart bar {\n  data {\n    Item\t"hello world"\n  }\n}')
      expect(ast.data!.entries[0]).toEqual({
        type: DslNodeType.Property,
        key: 'Item',
        value: 'hello world',
        isPercentage: false,
      })
    })

    it('mixes tabular and standard data entries', () => {
      const ast = parse('chart bar {\n  data {\n    "Quoted" = 10\n    Unquoted\t20\n  }\n}')
      expect(ast.data!.entries).toHaveLength(2)
      expect(ast.data!.entries[0].key).toBe('Quoted')
      expect(ast.data!.entries[0].value).toBe(10)
      expect(ast.data!.entries[1].key).toBe('Unquoted')
      expect(ast.data!.entries[1].value).toBe(20)
    })
  })

  describe('multi-value data entries', () => {
    it('parses comma-separated numeric values', () => {
      const ast = parse('chart bar {\n  data {\n    "USA" = 40,44,42\n  }\n}')
      expect(ast.data!.entries).toHaveLength(1)
      expect(ast.data!.entries[0].key).toBe('USA')
      expect(ast.data!.entries[0].values).toEqual([40, 44, 42])
    })

    it('parses comma-separated string values', () => {
      const ast = parse('chart bar {\n  data {\n    series = "Gold","Silver","Bronze"\n  }\n}')
      expect(ast.data!.entries).toHaveLength(1)
      expect(ast.data!.entries[0].key).toBe('series')
      expect(ast.data!.entries[0].values).toEqual(['Gold', 'Silver', 'Bronze'])
    })

    it('parses negative numbers in multi-value entries', () => {
      const ast = parse('chart bar {\n  data {\n    "2020" = -2.8,2.2,-3.7\n  }\n}')
      expect(ast.data!.entries[0].values).toEqual([-2.8, 2.2, -3.7])
    })

    it('still parses legacy quoted multi-value strings', () => {
      const ast = parse('chart bar {\n  data {\n    "USA" = "40,44,42"\n  }\n}')
      expect(ast.data!.entries[0].value).toBe('40,44,42')
      expect(ast.data!.entries[0].values).toBeUndefined()
    })
  })

  describe('series meta-row vs quoted "series" data row', () => {
    it('marks a quoted "series" data row with quotedKey', () => {
      const ast = parse('chart bar {\n  data {\n    "series" = 5\n  }\n}')
      expect(ast.data!.entries[0].key).toBe('series')
      expect(ast.data!.entries[0].quotedKey).toBe(true)
    })

    it('does not mark the unquoted series meta-row', () => {
      const ast = parse('chart bar {\n  data {\n    series = "Gold","Silver"\n  }\n}')
      expect(ast.data!.entries[0].key).toBe('series')
      expect(ast.data!.entries[0].quotedKey).toBeUndefined()
    })

    it('does not mark quoted keys other than series', () => {
      const ast = parse('chart bar {\n  data {\n    "USA" = 5\n  }\n}')
      expect(ast.data!.entries[0].quotedKey).toBeUndefined()
    })

    it('round-trips a quoted "series" data row without turning it into the meta-row', () => {
      const source = 'chart bar {\n  data {\n    "series" = 5\n    "movies" = 9\n  }\n}'
      const once = serialize(parse(source))
      expect(once).toContain('"series" = 5')
      const twice = parse(once)
      expect(twice.data!.entries[0].key).toBe('series')
      expect(twice.data!.entries[0].quotedKey).toBe(true)
      expect(twice.data!.entries[0].value).toBe(5)
    })
  })

  describe('annotation id property', () => {
    it('parses annotation id property', () => {
      const ast = parse('chart bar {\n  annotation "X" {\n    id = "abc"\n  }\n}')
      expect(ast.annotations).toHaveLength(1)
      expect(ast.annotations[0].properties).toContainEqual({
        type: DslNodeType.Property,
        key: 'id',
        value: 'abc',
        isPercentage: false,
      })
    })
  })

  describe('overlay', () => {
    it('parses a value overlay', () => {
      const ast = parse('chart bar-vertical {\n  overlay "Last year" {\n    title = "2022"\n  }\n}')
      expect(ast.overlays).toEqual([{ type: 'overlay', columns: ['Last year'], properties: [{ type: 'property', key: 'title', value: '2022', isPercentage: false }] }])
    })

    it('parses a range overlay with an empty body', () => {
      const ast = parse('chart bar-vertical {\n  overlay "Min" "Max" {}\n}')
      expect(ast.overlays[0].columns).toEqual(['Min', 'Max'])
    })

    it('keeps a third column so validation can warn', () => {
      const ast = parse('chart bar-vertical {\n  overlay "A" "B" "C" {}\n}')
      expect(ast.overlays[0].columns).toEqual(['A', 'B', 'C'])
    })

    it('parses overlays inside a scene', () => {
      const ast = parse('chart bar-vertical {\n  scene "s" {\n    overlay "Min" "Max" {}\n  }\n}')
      expect(ast.scenes[0].overlays[0].columns).toEqual(['Min', 'Max'])
    })

    it('defaults overlays to an empty list', () => {
      const ast = parse('chart bar-vertical {\n}')
      expect(ast.overlays).toEqual([])
    })

    it('rejects an overlay without a quoted column', () => {
      expect(() => parse('chart bar-vertical {\n  overlay {}\n}')).toThrow(/overlay needs one or two quoted columns/)
    })
  })

  describe('area-fill block', () => {
    it('parses area-fill with two targets and properties', () => {
      const ast = parse(`chart line-multi {
  area-fill "Revenue" "Cost" {
    color = "#0000ff"
    opacity = 0.3
  }
}`)
      expect(ast.areaFills).toHaveLength(1)
      expect(ast.areaFills[0]).toMatchObject({
        type: DslNodeType.AreaFill,
        from: 'Revenue',
        to: 'Cost',
      })
      expect(ast.areaFills[0].properties).toHaveLength(2)
      expect(ast.areaFills[0].properties[0]).toMatchObject({ key: 'color', value: '#0000ff' })
      expect(ast.areaFills[0].properties[1]).toMatchObject({ key: 'opacity', value: 0.3 })
    })

    it('parses multiple area-fills', () => {
      const ast = parse(`chart line-multi {
  area-fill "A" "B" { color = "#f00" }
  area-fill "C" "D" { color = "#0f0" }
}`)
      expect(ast.areaFills).toHaveLength(2)
    })
  })

  describe('layer blocks', () => {
    it('parses layer blocks with and without a target', () => {
      const ast = parse('chart map {\n regions { value = "Rate" }\n marker "Paris" { at = "2.35,48.85" }\n data { FRA = 1 }\n}')
      expect(ast.layers).toHaveLength(2)
      expect(ast.layers[0]).toMatchObject({ type: 'layer', kind: 'regions', target: null })
      expect(ast.layers[1]).toMatchObject({ kind: 'marker', target: 'Paris' })
      expect(ast.layers[1].properties[0]).toMatchObject({ key: 'at', value: '2.35,48.85' })
    })

    it('parses layers inside a scene', () => {
      const ast = parse('chart map {\n data { FRA = 1 }\n scene "a" { regions { value = "B" } }\n}')
      expect(ast.scenes[0].layers[0].kind).toBe('regions')
    })

    it('keeps area-fill and plain properties named like a layer working', () => {
      expect(parse('chart line {\n area-fill "A" "B" { }\n data { x = 1 }\n}').areaFills).toHaveLength(1)
      expect(parse('chart line {\n path = 1\n data { x = 1 }\n}').properties[0].key).toBe('path')
    })
  })

  describe('annotation types', () => {
    it('parses point annotation with all properties', () => {
      const ast = parse(`chart line {
  annotation "Q3" {
    id = "ann-1"
    text = "Peak"
    anchorDirection = NE
    textOffsetX = 10
    textOffsetY = -5
    showLine = true
  }
}`)
      expect(ast.annotations).toHaveLength(1)
      expect(ast.annotations[0]).toMatchObject({ type: DslNodeType.Annotation, kind: AnnotationKind.Point, target: 'Q3' })
      expect(ast.annotations[0].properties).toHaveLength(6)
    })

    it('parses range annotation', () => {
      const ast = parse(`chart line {
  range {
    start = 2
    end = 5
    orientation = vertical
    bgColor = "#eee"
  }
}`)
      expect(ast.annotations).toHaveLength(1)
      expect(ast.annotations[0]).toMatchObject({ type: DslNodeType.Annotation, kind: AnnotationKind.Range })
      expect(ast.annotations[0].properties).toHaveLength(4)
    })

    it('parses note (free) annotation', () => {
      const ast = parse(`chart line {
  note {
    text = "Important"
    x = 50%
    y = 25%
    textColor = "#333"
  }
}`)
      expect(ast.annotations).toHaveLength(1)
      expect(ast.annotations[0]).toMatchObject({ type: DslNodeType.Annotation, kind: AnnotationKind.Free })
      expect(ast.annotations[0].properties).toHaveLength(4)
      expect(ast.annotations[0].properties[1]).toMatchObject({ key: 'x', value: 50, isPercentage: true })
    })

    it('parses mixed annotation types', () => {
      const ast = parse(`chart line {
  annotation "X" { text = "point" }
  range { start = 1 end = 3 }
  note { text = "free" x = 0 y = 0 }
}`)
      expect(ast.annotations).toHaveLength(3)
      expect(ast.annotations[0].kind).toBe(AnnotationKind.Point)
      expect(ast.annotations[1].kind).toBe(AnnotationKind.Range)
      expect(ast.annotations[2].kind).toBe(AnnotationKind.Free)
    })
  })

  describe('series block', () => {
    it('parses series with multiple properties', () => {
      const ast = parse(`chart line-multi {
  series "Revenue" {
    color = "#e15759"
    lineWidth = 3
    dash = dashed
    interpolation = monotoneX
  }
}`)
      expect(ast.series).toHaveLength(1)
      expect(ast.series[0]).toMatchObject({ type: DslNodeType.Series, name: 'Revenue' })
      expect(ast.series[0].properties).toHaveLength(4)
    })

    it('parses multiple series blocks', () => {
      const ast = parse(`chart line-multi {
  series "A" { color = "#f00" }
  series "B" { color = "#0f0" }
}`)
      expect(ast.series).toHaveLength(2)
      expect(ast.series[0].name).toBe('A')
      expect(ast.series[1].name).toBe('B')
    })
  })

  describe('transform block', () => {
    it('parses transform at chart level', () => {
      const ast = parse(`chart line {
  transform rolling-average {
    window = 7
  }
}`)
      expect(ast.transforms).toHaveLength(1)
      expect(ast.transforms[0]).toMatchObject({ type: DslNodeType.Transform, transformType: 'rolling-average' })
      expect(ast.transforms[0].properties[0]).toMatchObject({ key: 'window', value: 7 })
    })

    it('parses multiple transforms', () => {
      const ast = parse(`chart line {
  transform rolling-average { window = 5 }
  transform cumulative { enabled = true }
}`)
      expect(ast.transforms).toHaveLength(2)
    })
  })

  describe('string edge cases', () => {
    it('handles escaped quotes', () => {
      const ast = parse('chart line { title = "say \\"hello\\"" }')
      expect(ast.properties[0].value).toBe('say "hello"')
    })

    it('handles escaped backslash', () => {
      const ast = parse('chart line { path = "C:\\\\Users" }')
      expect(ast.properties[0].value).toBe('C:\\Users')
    })

    it('handles unicode', () => {
      const ast = parse('chart line { title = "Année suivante" }')
      expect(ast.properties[0].value).toBe('Année suivante')
    })

    it('handles newline escape', () => {
      const ast = parse('chart line { text = "line1\\nline2" }')
      expect(ast.properties[0].value).toBe('line1\nline2')
    })

    it('handles tab escape', () => {
      const ast = parse('chart line { text = "col1\\tcol2" }')
      expect(ast.properties[0].value).toBe('col1\tcol2')
    })

    it('handles empty string', () => {
      const ast = parse('chart line { title = "" }')
      expect(ast.properties[0].value).toBe('')
    })
  })

  describe('negative numbers', () => {
    it('parses negative integer', () => {
      const ast = parse('chart line { min = -10 }')
      expect(ast.properties[0].value).toBe(-10)
    })

    it('parses negative decimal', () => {
      const ast = parse('chart line { min = -3.14 }')
      expect(ast.properties[0].value).toBe(-3.14)
    })

    it('parses negative percentage', () => {
      const ast = parse('chart bar { data { "Loss" = -25% } }')
      expect(ast.data!.entries[0]).toMatchObject({ value: -25, isPercentage: true })
    })
  })

  describe('edge cases', () => {
    it('parses chart with no properties or blocks', () => {
      const ast = parse('chart bar {}')
      expect(ast.chartType).toBe('bar')
      expect(ast.properties).toHaveLength(0)
      expect(ast.data).toBeNull()
      expect(ast.colorizes).toHaveLength(0)
      expect(ast.scenes).toHaveLength(0)
    })

    it('parses integer percentage values', () => {
      const ast = parse('chart bar { data { "A" = 50% } }')
      expect(ast.data!.entries[0].value).toBe(50)
      expect(ast.data!.entries[0].isPercentage).toBe(true)
    })

    it('parses non-percentage numbers', () => {
      const ast = parse('chart bar { width = 100 }')
      expect(ast.properties[0].value).toBe(100)
      expect(ast.properties[0].isPercentage).toBe(false)
    })

    it('parses string property values', () => {
      const ast = parse('chart bar { title = "Hello World" }')
      expect(ast.properties[0].value).toBe('Hello World')
    })

    it('parses multiple colorizes', () => {
      const input = `chart bar {
        colorize "A" { color = "#f00" }
        colorize "B" { color = "#0f0" }
      }`
      const ast = parse(input)
      expect(ast.colorizes).toHaveLength(2)
    })

    it('handles identifier property values', () => {
      const ast = parse('chart bar { sort = descending }')
      expect(ast.properties[0].value).toBe('descending')
    })

    it('handles hash color as identifier', () => {
      const ast = parse('chart bar { colorize "X" { color = #e53e3e } }')
      expect(ast.colorizes[0].properties[0].value).toBe('#e53e3e')
    })

    it('handles excessive whitespace', () => {
      const ast = parse('  \n  chart   bar   {  \n  title   =   "test"  \n  }  \n  ')
      expect(ast.chartType).toBe('bar')
      expect(ast.properties[0].value).toBe('test')
    })

    it('throws on empty input', () => {
      expect(() => parse('')).toThrow()
    })

    it('throws on missing chart keyword', () => {
      expect(() => parse('foo {}')).toThrow()
    })

    it('throws on unterminated string', () => {
      expect(() => parse('chart bar { title = "unclosed }')).toThrow()
    })
  })

  describe('highlight with body', () => {
    it('parses an empty body as a plain highlight', () => {
      const ast = parse('chart map {\n  highlight "MLI" { }\n  scene {\n    highlight "NER" {\n    }\n  }\n}')
      expect(ast.colorizes).toEqual([])
      expect(ast.highlights).toEqual([{ type: DslNodeType.Highlight, target: 'MLI', properties: [] }])
      expect(ast.scenes[0].colorizes).toEqual([])
      expect(ast.scenes[0].highlights.map(h => h.target)).toEqual(['NER'])
    })

    it('keeps the comments of an empty highlight body', () => {
      const dsl = 'chart map {\n  highlight "MLI" {\n    // the focus\n  } // closing\n}'
      const ast = parse(dsl)
      expect(ast.highlights).toHaveLength(1)
      const serialized = serialize(ast)
      expect(serialized).toContain('  highlight "MLI" {\n    // the focus\n  } // closing')
      expect(parse(serialized)).toEqual(ast)
    })

    it('parses body-form "highlight" as a ColorizeNode tagged fromHighlight', () => {
      const ast = parse('chart bar {\n  highlight "X" {\n    color = "#ff0"\n  }\n}')
      expect(ast.highlights).toHaveLength(0)
      expect(ast.colorizes).toHaveLength(1)
      expect(ast.colorizes[0].type).toBe(DslNodeType.Colorize)
      expect(ast.colorizes[0].target).toBe('X')
      expect(ast.colorizes[0].fromHighlight).toBe(true)
      expect(ast.colorizes[0].properties).toHaveLength(1)
      expect(ast.colorizes[0].properties[0].value).toBe('#ff0')
    })

    it('round-trips body-form highlight back to the highlight keyword via fromHighlight', () => {
      const dsl = 'chart bar {\n  highlight "X" {\n    color = "#f00"\n  }\n}'
      const ast1 = parse(dsl)
      const serialized = serialize(ast1)
      expect(serialized).toContain('highlight "X"')
      expect(serialized).not.toContain('colorize "X"')
      const ast2 = parse(serialized)
      expect(ast2.colorizes).toHaveLength(1)
      expect(ast2.colorizes[0].fromHighlight).toBe(true)
      expect(ast2.colorizes[0].properties[0].key).toBe('color')
      expect(ast2.colorizes[0].properties[0].value).toBe('#f00')
    })
  })

  describe('numeric edge cases', () => {
    it('parses scientific notation', () => {
      const ast = parse('chart bar { x = 1e10 }')
      expect(ast.properties[0].value).toBe(1e10)
    })

    it('parses decimal scientific notation', () => {
      const ast = parse('chart bar { x = 1.5e6 }')
      expect(ast.properties[0].value).toBe(1.5e6)
    })

    it('parses leading-decimal numbers', () => {
      const ast = parse('chart bar { x = .5 }')
      expect(ast.properties[0].value).toBe(0.5)
    })

    it('parses trailing-decimal numbers', () => {
      const ast = parse('chart bar { x = 5. }')
      expect(ast.properties[0].value).toBe(5)
    })

    it('rejects double negative sign', () => {
      expect(() => parse('chart bar { x = --5 }')).toThrow()
    })

    it('rejects truncated exponent', () => {
      expect(() => parse('chart bar { x = 5e }')).toThrow()
    })
  })

  describe('string escape sequences', () => {
    it('parses \\r escape', () => {
      const ast = parse('chart bar { x = "a\\rb" }')
      expect(ast.properties[0].value).toBe('a\rb')
    })

    it('parses \\u unicode escape', () => {
      const ast = parse('chart bar { x = "\\u0041" }')
      expect(ast.properties[0].value).toBe('A')
    })

    it('rejects unknown escape sequences', () => {
      expect(() => parse('chart bar { x = "\\z" }')).toThrow(/Unknown escape/)
    })
  })

  describe('duplicate data blocks', () => {
    it('throws on duplicate chart-level data block', () => {
      expect(() => parse('chart bar { data { "A" = 1 } data { "B" = 2 } }')).toThrow(/duplicate data block/)
    })

    it('throws on duplicate scene-level data block', () => {
      expect(() => parse('chart bar { scene "S" { data { "A" = 1 } data { "B" = 2 } } }')).toThrow(/duplicate data block/)
    })
  })

  describe('comments', () => {
    it('parses line comment between members', () => {
      const ast = parse('chart bar {\n  // foo\n  x = 1\n}')
      expect(ast.properties).toHaveLength(1)
      expect(ast.properties[0].key).toBe('x')
    })

    it('parses block comment inside data block', () => {
      const ast = parse('chart bar {\n  data {\n    /* block comment */\n    "A" = 1\n  }\n}')
      expect(ast.data!.entries).toHaveLength(1)
    })

    it('parses line comment at end of file', () => {
      const ast = parse('chart bar {\n  x = 1\n} // trailing comment')
      expect(ast.properties[0].value).toBe(1)
    })

    it('parses block comment spanning multiple lines', () => {
      const ast = parse('chart bar {\n  /* multi\n     line\n     comment */\n  x = 1\n}')
      expect(ast.properties[0].key).toBe('x')
    })
  })

  describe('leading comments', () => {
    it('attaches a comment above a top-level property', () => {
      const ast = parse(`chart bar {
  // shown above the title
  title = "Hi"
  data {
    "A" = 1
  }
}`)
      const title = ast.properties.find(p => p.key === 'title')
      expect(title?.leadingComments).toEqual(['shown above the title'])
    })

    it('attaches a comment above the data block', () => {
      const ast = parse(`chart bar {
  // each row is a bar
  data {
    "A" = 1
  }
}`)
      expect(ast.data?.leadingComments).toEqual(['each row is a bar'])
    })

    it('attaches a comment above a data row', () => {
      const ast = parse(`chart bar {
  data {
    // the outlier
    "A" = 99
    "B" = 1
  }
}`)
      const a = ast.data?.entries.find(e => e.key === 'A')
      const b = ast.data?.entries.find(e => e.key === 'B')
      expect(a?.leadingComments).toEqual(['the outlier'])
      expect(b?.leadingComments).toBeUndefined()
    })

    it('attaches a comment above a highlight', () => {
      const ast = parse(`chart bar {
  data {
    "A" = 1
  }
  // pop the winner
  highlight "A"
}`)
      expect(ast.highlights[0]?.leadingComments).toEqual(['pop the winner'])
    })

    it('keeps consecutive comments as separate entries in order', () => {
      const ast = parse(`chart bar {
  // line one
  // line two
  title = "Hi"
  data { "A" = 1 }
}`)
      const title = ast.properties.find(p => p.key === 'title')
      expect(title?.leadingComments).toEqual(['line one', 'line two'])
    })

    it('leaves uncommented charts with no leadingComments field', () => {
      const ast = parse(`chart bar {
  title = "Hi"
  data { "A" = 1 }
}`)
      const title = ast.properties.find(p => p.key === 'title')
      expect(title?.leadingComments).toBeUndefined()
    })
  })
})

describe('inline trailing comments are discarded', () => {
  it('does not reattach a same-line trailing comment to the next member', () => {
    const ast = parse(`chart bar {
  title = "Hi" // inline trailing
  data {
    "A" = 1
  }
}`)
    expect(ast.properties.find(p => p.key === 'title')?.leadingComments).toBeUndefined()
    expect(ast.data?.leadingComments).toBeUndefined()
  })

  it('does not reattach a same-line trailing comment on a data row', () => {
    const ast = parse(`chart bar {
  data {
    "A" = 1 // first row
    "B" = 2
  }
}`)
    expect(ast.data?.entries.find(e => e.key === 'A')?.leadingComments).toBeUndefined()
    expect(ast.data?.entries.find(e => e.key === 'B')?.leadingComments).toBeUndefined()
  })

  it('still captures a standalone leading comment on the next line', () => {
    const ast = parse(`chart bar {
  title = "Hi"
  // about the data
  data {
    "A" = 1
  }
}`)
    expect(ast.data?.leadingComments).toEqual(['about the data'])
  })
})

describe('property lines', () => {
  it('keeps the line of a property, out of sight of comparisons and copies', () => {
    const [title] = parse('chart map {\n  // note\n\n  title = "A"\n}').properties
    expect(title.line).toBe(4)
    expect(Object.keys(title)).not.toContain('line')
  })
})

describe('parse error location', () => {
  it('attaches the structured Peggy location to the thrown SyntaxError', () => {
    let caught: unknown
    try {
      parse('!!!')
    }
    catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(SyntaxError)
    const err = caught as SyntaxError & { location?: { start: { line: number, column: number } } }
    expect(typeof err.location?.start.line).toBe('number')
    expect(typeof err.location?.start.column).toBe('number')
  })

  it('keeps the message suffix as " at line:column"', () => {
    let message = ''
    try {
      parse('!!!')
    }
    catch (e) {
      message = (e as Error).message
    }
    expect(message).toMatch(/ at \d+:\d+$/)
  })

  it('rejects the removed hide-annotation verb', () => {
    expect(() => parse(`chart line {\n  scene "s" {\n    hide-annotation "x"\n  }\n}`))
      .toThrow()
  })
})
