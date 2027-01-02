import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DslNodeType, AnnotationKind, ChartType } from '../enums'
import {
  validateChart,
  POINT_ANNOTATION_KEYS,
  RANGE_ANNOTATION_KEYS,
  FREE_ANNOTATION_KEYS,
} from './validate'
import { convertAnnotations } from './converter'
import { listThemes } from '../charts/themes'
import { clearAssets, setAssetLoader } from '../charts/types/map/asset-store'
import { loadBasemap } from '../charts/types/map/basemaps'
import { loadGeoAsset } from '../render/backends/geo-loader'
import { parse } from './parser'
import { TRANSFORM_TYPES } from '../transforms'
import type { ChartNode, SceneNode, PropertyNode, DataNode, AnnotationNode, TransformNode } from './types'

function prop(key: string, value: string | number | boolean, isPercentage = false): PropertyNode {
  return { type: DslNodeType.Property, key, value: value as string | number, isPercentage }
}

function data(...labels: string[]): DataNode {
  return {
    type: DslNodeType.Data,
    entries: labels.length
      ? labels.map((l, i) => prop(l, i + 1))
      : [prop('A', 1), prop('B', 2)],
  }
}

function transform(transformType: string): TransformNode {
  return { type: DslNodeType.Transform, transformType, properties: [] }
}

function chart(overrides: Partial<ChartNode> = {}): ChartNode {
  return {
    type: DslNodeType.Chart,
    chartType: ChartType.BarVertical,
    properties: [],
    data: data(),
    colorizes: [],
    highlights: [],
    areaFills: [],
    overlays: [],
    layers: [],
    annotations: [],

    series: [],
    scenes: [],
    transforms: [],
    ...overrides,
  }
}

function scene(overrides: Partial<SceneNode> = {}): SceneNode {
  return {
    type: DslNodeType.Scene,
    name: null,
    properties: [],
    data: null,
    colorizes: [],
    highlights: [],
    areaFills: [],
    overlays: [],
    layers: [],
    annotations: [],

    series: [],
    transforms: [],
    ...overrides,
  }
}

function pointAnnotation(props: PropertyNode[]): AnnotationNode {
  return { type: DslNodeType.Annotation, kind: AnnotationKind.Point, target: 'A', properties: props }
}
function rangeAnnotation(props: PropertyNode[]): AnnotationNode {
  return { type: DslNodeType.Annotation, kind: AnnotationKind.Range, properties: props }
}
function freeAnnotation(props: PropertyNode[]): AnnotationNode {
  return { type: DslNodeType.Annotation, kind: AnnotationKind.Free, properties: props }
}

function codes(issues: { code: string }[]): string[] {
  return issues.map(i => i.code)
}

describe('validateChart', () => {
  it('passes a minimal valid chart', () => {
    const result = validateChart(chart())
    expect(result.valid).toBe(true)
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
  })

  describe('chart type', () => {
    it('flags an unknown chart type with a suggestion', () => {
      const result = validateChart(chart({ chartType: 'bar-verticl' }))
      const issue = result.errors.find(e => e.code === 'unknown-chart-type')
      expect(issue).toBeDefined()
      expect(issue?.suggestion).toBe('bar-vertical')
      expect(result.valid).toBe(false)
    })

    it('does not cascade unknown-property errors when the type is unknown', () => {
      const result = validateChart(chart({
        chartType: 'nonsense',
        properties: [prop('tooltips', 'true')],
      }))
      expect(codes(result.errors)).toContain('unknown-chart-type')
      expect(codes(result.errors)).not.toContain('unknown-property')
    })

    it('accepts a registered alias chart type', () => {
      const result = validateChart(chart({ chartType: ChartType.VerticalBar }))
      expect(result.valid).toBe(true)
    })
  })

  describe('unknown property keys', () => {
    it('flags an unknown property with a nearest-neighbour suggestion', () => {
      const result = validateChart(chart({ properties: [prop('tooltps', 'true')] }))
      const issue = result.errors.find(e => e.code === 'unknown-property')
      expect(issue).toBeDefined()
      expect(issue?.suggestion).toBe('tooltips')
    })

    it('allows FRAME_KEYS even though they are not option defs', () => {
      const result = validateChart(chart({
        properties: [
          prop('title', 'Hello'),
          prop('description', 'Sub'),
          prop('byline', 'Me'),
          prop('source', 'Src'),
          prop('sourceUrl', 'https://x'),
          prop('note', 'n'),
          prop('theme', 'blueprint-bold'),
          prop('heightMode', 'aspect-ratio'),
          prop('aspectRatio', '16:9'),
          prop('fixedHeight', 400),
          prop('transparentBackground', 'true'),
        ],
      }))
      expect(result.valid).toBe(true)
    })

    it('allows a known option key for the chart type', () => {
      const result = validateChart(chart({ properties: [prop('barGap', '0.2')] }))
      expect(result.valid).toBe(true)
    })
  })

  describe('series meta-row warnings', () => {
    it('warns when an unquoted series row has only numeric values', () => {
      const result = validateChart(chart({ data: { type: DslNodeType.Data, entries: [prop('series', 5), prop('movies', 9)] } }))
      const warning = result.warnings.find(w => w.code === 'numeric-series-meta-row')
      expect(warning).toBeDefined()
      expect(warning?.suggestion).toBe('"series" = 5')
      expect(result.valid).toBe(true)
    })

    it('warns when the series meta-row is not the first data entry', () => {
      const entries = [
        { ...prop('2023', 1), values: [1, 2] },
        { ...prop('series', 'A'), values: ['A', 'B'] },
      ]
      const result = validateChart(chart({ data: { type: DslNodeType.Data, entries } }))
      expect(result.warnings.find(w => w.code === 'misplaced-series-meta-row')).toBeDefined()
    })

    it('does not warn for a well-formed leading meta-row or a quoted series row', () => {
      const good = [
        { ...prop('series', 'A'), values: ['A', 'B'] },
        { ...prop('2023', 1), values: [1, 2] },
      ]
      expect(validateChart(chart({ data: { type: DslNodeType.Data, entries: good } })).warnings).toHaveLength(0)
      const quoted = [{ ...prop('series', 5), quotedKey: true }, prop('movies', 9)]
      expect(validateChart(chart({ data: { type: DslNodeType.Data, entries: quoted } })).warnings).toHaveLength(0)
    })
  })

  describe('duplicate data keys', () => {
    it('warns which rows share a label and how they are numbered', () => {
      const entries = [prop('Alpha', 42), prop('Alpha', 17), prop('Beta', 63), prop('Alpha', 8)]
      const result = validateChart(chart({ data: { type: DslNodeType.Data, entries } }))
      const warning = result.warnings.find(w => w.code === 'duplicate-data-key')
      expect(warning).toBeDefined()
      expect(warning?.path).toBe('data.Alpha')
      expect(warning?.message).toContain('3 rows')
      expect(warning?.suggestion).toBe('"Alpha (2)"')
      expect(result.valid).toBe(true)
    })

    it('does not warn when every row has its own label', () => {
      expect(validateChart(chart({ data: data('Alpha', 'Beta') })).warnings).toHaveLength(0)
    })
  })

  describe('unresolved highlight / colorize targets', () => {
    it('warns when a highlight target matches no category', () => {
      const result = validateChart(chart({
        data: data('Alpha', 'Beta'),
        highlights: [{ type: DslNodeType.Highlight, target: 'Betaa', properties: [] }],
      }))
      const warning = result.warnings.find(w => w.code === 'unresolved-target')
      expect(warning).toBeDefined()
      expect(warning?.path).toBe('chart.highlight[0]')
      expect(warning?.suggestion).toBe('Beta')
      expect(result.valid).toBe(true)
    })

    it('warns when a colorize target matches no category', () => {
      const result = validateChart(chart({
        colorizes: [{ type: DslNodeType.Colorize, target: 'Nope', properties: [] }],
      }))
      expect(result.warnings.find(w => w.code === 'unresolved-target')?.path).toBe('chart.colorize[0]')
    })

    it('does not warn for a target that names a category', () => {
      const result = validateChart(chart({
        highlights: [{ type: DslNodeType.Highlight, target: 'B', properties: [] }],
      }))
      expect(result.warnings).toHaveLength(0)
    })

    it('does not warn for a target that names a series', () => {
      const entries = [
        { ...prop('series', 'Alpha'), values: ['Alpha', 'Beta'] },
        { ...prop('Q1', 1), values: [1, 2] },
      ]
      const result = validateChart(chart({
        data: { type: DslNodeType.Data, entries },
        highlights: [{ type: DslNodeType.Highlight, target: 'Beta', properties: [] }],
      }))
      expect(result.warnings).toHaveLength(0)
    })

    it('does not warn when the target only exists in a scene data block', () => {
      const result = validateChart(chart({
        highlights: [{ type: DslNodeType.Highlight, target: 'Z', properties: [] }],
        scenes: [scene({ data: data('Y', 'Z') })],
      }))
      expect(result.warnings).toHaveLength(0)
    })
  })

  describe('boolean-typed options', () => {
    it('flags tooltips = yes', () => {
      const result = validateChart(chart({ properties: [prop('tooltips', 'yes')] }))
      const issue = result.errors.find(e => e.code === 'invalid-boolean')
      expect(issue).toBeDefined()
      expect(issue?.suggestion).toBe('true')
    })

    it('flags tooltips = no with a false suggestion', () => {
      const result = validateChart(chart({ properties: [prop('tooltips', 'no')] }))
      const issue = result.errors.find(e => e.code === 'invalid-boolean')
      expect(issue?.suggestion).toBe('false')
    })

    it('flags numeric and uppercase boolean spellings', () => {
      expect(validateChart(chart({ properties: [prop('tooltips', '1')] })).valid).toBe(false)
      expect(validateChart(chart({ properties: [prop('tooltips', 'TRUE')] })).valid).toBe(true)
    })

    it('suggests false for 0 and off spellings', () => {
      const zero = validateChart(chart({ properties: [prop('tooltips', '0')] }))
      expect(zero.errors.find(e => e.code === 'invalid-boolean')?.suggestion).toBe('false')
      const off = validateChart(chart({ properties: [prop('tooltips', 'off')] }))
      expect(off.errors.find(e => e.code === 'invalid-boolean')?.suggestion).toBe('false')
    })

    it('accepts true / false strings and real booleans', () => {
      expect(validateChart(chart({ properties: [prop('tooltips', 'true')] })).valid).toBe(true)
      expect(validateChart(chart({ properties: [prop('tooltips', 'false')] })).valid).toBe(true)
      expect(validateChart(chart({ properties: [prop('tooltips', true)] })).valid).toBe(true)
      // The real-boolean `false` branch (distinct from the string spelling).
      expect(validateChart(chart({ properties: [prop('tooltips', false)] })).valid).toBe(true)
    })

    it('preserves the valueLabels = percent special case', () => {
      const result = validateChart(chart({ properties: [prop('valueLabels', 'percent')] }))
      expect(result.valid).toBe(true)
    })

    it('still rejects a bogus valueLabels value', () => {
      const result = validateChart(chart({ properties: [prop('valueLabels', 'pct')] }))
      expect(result.errors.find(e => e.code === 'invalid-boolean')).toBeDefined()
    })
  })

  describe('choice-typed options', () => {
    it('flags lineSymbolShape = "diamondd" with nearest suggestion', () => {
      const result = validateChart(chart({
        chartType: ChartType.Line,
        properties: [prop('lineSymbolShape', 'diamondd')],
      }))
      const issue = result.errors.find(e => e.code === 'invalid-choice')
      expect(issue).toBeDefined()
      expect(issue?.suggestion).toBe('diamond')
    })

    it('accepts a valid choice value', () => {
      const result = validateChart(chart({
        chartType: ChartType.Line,
        properties: [prop('lineSymbolShape', 'square')],
      }))
      expect(result.valid).toBe(true)
    })

    it('accepts the empty-string choice (unset) for colorPalette', () => {
      // colorPalette lists '' among its choices (means "unset"); an explicitly
      // empty value must be accepted via the empty-string allowlist branch.
      const result = validateChart(chart({
        chartType: ChartType.Line,
        properties: [prop('colorPalette', '')],
      }))
      expect(result.valid).toBe(true)
    })

    it('omits the suggestion when nothing is close enough', () => {
      // A value far from every interpolation choice exceeds the edit-distance
      // threshold, so nearest() returns undefined and no suggestion is offered.
      const result = validateChart(chart({
        chartType: ChartType.Line,
        properties: [prop('interpolation', 'zzzzzzzzzz')],
      }))
      const issue = result.errors.find(e => e.code === 'invalid-choice')
      expect(issue).toBeDefined()
      expect(issue?.suggestion).toBeUndefined()
    })
  })

  describe('transforms', () => {
    it('accepts the sort transform', () => {
      const result = validateChart(chart({ transforms: [transform('sort')] }))
      expect(result.valid).toBe(true)
    })

    it('accepts every transform type the pipeline executes', () => {
      for (const type of TRANSFORM_TYPES) {
        const result = validateChart(chart({ transforms: [transform(type)] }))
        expect(result.errors.find(e => e.code === 'unknown-transform'), type).toBeUndefined()
      }
    })

    it('flags a bogus transform type and lists known types', () => {
      const result = validateChart(chart({ transforms: [transform('bogus')] }))
      const issue = result.errors.find(e => e.code === 'unknown-transform')
      expect(issue).toBeDefined()
      expect(issue?.message).toContain('"sort"')
    })

    it('suggests sort for a near miss', () => {
      const result = validateChart(chart({ transforms: [transform('srot')] }))
      const issue = result.errors.find(e => e.code === 'unknown-transform')
      expect(issue?.suggestion).toBe('sort')
    })
  })

  describe('annotation body keys', () => {
    it('flags fromX/toX silently-ignored on a range annotation', () => {
      const result = validateChart(chart({
        annotations: [rangeAnnotation([prop('fromX', '1'), prop('toX', '5')])],
      }))
      const issues = result.errors.filter(e => e.code === 'unknown-annotation-property')
      expect(issues).toHaveLength(2)
      expect(issues[0].path).toContain('range')
    })

    it('accepts valid range keys', () => {
      const result = validateChart(chart({
        annotations: [rangeAnnotation([prop('start', '1'), prop('end', '5'), prop('bgColor', '#eee')])],
      }))
      expect(result.valid).toBe(true)
    })

    it('flags an unknown key on a point annotation with a suggestion', () => {
      const result = validateChart(chart({
        annotations: [pointAnnotation([prop('text', 'hi'), prop('textColr', '#000')])],
      }))
      const issue = result.errors.find(e => e.code === 'unknown-annotation-property')
      expect(issue).toBeDefined()
      expect(issue?.suggestion).toBe('textColor')
    })

    it('accepts valid point keys', () => {
      const result = validateChart(chart({
        annotations: [pointAnnotation([prop('text', 'hi'), prop('showLine', 'true'), prop('lineWeight', 2)])],
      }))
      expect(result.valid).toBe(true)
    })

    it('flags a range-only key used on a note (free) annotation', () => {
      const result = validateChart(chart({
        annotations: [freeAnnotation([prop('text', 'hi'), prop('x', 1), prop('y', 2), prop('start', 0)])],
      }))
      const issue = result.errors.find(e => e.code === 'unknown-annotation-property')
      expect(issue).toBeDefined()
      expect(issue?.path).toContain('note')
    })

    it('accepts valid free/note keys', () => {
      const result = validateChart(chart({
        annotations: [freeAnnotation([prop('text', 'hi'), prop('x', 1), prop('y', 2), prop('maxWidth', 120)])],
      }))
      expect(result.valid).toBe(true)
    })
  })

  describe('data presence', () => {
    it('flags a missing data block', () => {
      const result = validateChart(chart({ data: null }))
      expect(result.errors.find(e => e.code === 'missing-data')).toBeDefined()
    })

    it('flags an empty data block', () => {
      const result = validateChart(chart({ data: { type: DslNodeType.Data, entries: [] } }))
      const issue = result.errors.find(e => e.code === 'missing-data')
      expect(issue?.message).toContain('empty')
    })

    it('does not flag missing chart data when a scene supplies data', () => {
      const result = validateChart(chart({
        data: null,
        scenes: [scene({ data: data() })],
      }))
      expect(result.errors.find(e => e.code === 'missing-data')).toBeUndefined()
    })
  })

  describe('scenes', () => {
    it('validates scene properties against the chart type', () => {
      const result = validateChart(chart({
        scenes: [scene({ properties: [prop('tooltips', 'yes')] })],
      }))
      const issue = result.errors.find(e => e.code === 'invalid-boolean')
      expect(issue).toBeDefined()
      expect(issue?.path).toContain('scene[0]')
    })

    it('uses the scene type override to pick the effective chart type', () => {
      // lineSymbolShape is a Line option, not a BarVertical one. With a scene
      // type override to line, the property becomes valid.
      const result = validateChart(chart({
        scenes: [scene({ properties: [prop('type', ChartType.Line), prop('lineSymbolShape', 'square')] })],
      }))
      expect(result.valid).toBe(true)
    })

    it('flags an unknown scene type override', () => {
      const result = validateChart(chart({
        scenes: [scene({ properties: [prop('type', 'bogus-type')] })],
      }))
      const issue = result.errors.find(e => e.code === 'unknown-chart-type')
      expect(issue?.path).toBe('scene[0].type')
    })

    it('validates annotations and transforms inside scenes', () => {
      const result = validateChart(chart({
        scenes: [scene({
          annotations: [rangeAnnotation([prop('fromX', '1')])],
          transforms: [transform('bogus')],
        })],
      }))
      expect(codes(result.errors)).toContain('unknown-annotation-property')
      expect(codes(result.errors)).toContain('unknown-transform')
    })
  })

  it('reports multiple independent issues at once', () => {
    const result = validateChart(chart({
      properties: [prop('tooltips', 'yes'), prop('madeUpKey', '1')],
      transforms: [transform('bogus')],
      annotations: [rangeAnnotation([prop('fromX', '1')])],
    }))
    expect(result.errors.length).toBeGreaterThanOrEqual(4)
    expect(result.valid).toBe(false)
  })
})

/**
 * Parity guard: every key in the validator's annotation allowlists must be a
 * key the converter actually consumes. If convertAnnotations stops reading a
 * key (or the allowlist gains a key the converter never reads), the validator
 * would wrongly approve a property that is silently dropped at render time.
 * This catches that drift without hand-maintaining a second mirror list.
 */
describe('annotation allowlist / converter parity', () => {
  /** Build a type-appropriate sample value for a given annotation key. */
  function sampleProp(key: string): PropertyNode {
    if (/offset|weight|size|distance|opacity|width/i.test(key)) {
      return prop(key, 1)
    }
    if (/^show/.test(key) || key === 'textOutline') {
      return prop(key, 'true')
    }
    return prop(key, 'sample')
  }

  const cases: Array<{
    name: string
    keys: Set<string>
    build: (props: PropertyNode[]) => AnnotationNode
  }> = [
    { name: 'point', keys: POINT_ANNOTATION_KEYS, build: pointAnnotation },
    { name: 'range', keys: RANGE_ANNOTATION_KEYS, build: rangeAnnotation },
    { name: 'free', keys: FREE_ANNOTATION_KEYS, build: freeAnnotation },
  ]

  for (const { name, keys, build } of cases) {
    for (const key of keys) {
      it(`converter consumes ${name} annotation key "${key}"`, () => {
        const node = build([sampleProp(key)])
        const [config] = convertAnnotations([node])
        // The converter maps every allowlisted key onto an identically-named
        // output field (maxWidth via readMaxWidth, start/end via coercion).
        expect(config).toHaveProperty(key)
      })
    }
  }
})

describe('comments do not affect validation', () => {
  it('a chart with // comments has no errors or warnings', () => {
    const ast = parse(`chart bar-vertical {
  // headline
  title = "Hi"
  // each row is a bar
  data {
    // the leader
    "A" = 10
    "B" = 5
  }
  // pop the leader
  highlight "A"
}`)
    const result = validateChart(ast)
    expect(result.errors).toEqual([])
    expect(result.warnings).toEqual([])
  })
})

describe('annotation id removal and repeat validation', () => {
  it('rejects the removed id property on an annotation', () => {
    const ast = parse(`chart line {\n  annotation "2020" { id = "x" text = "t" }\n  data { "2020" = 1 }\n}`)
    const { errors } = validateChart(ast)
    expect(errors.some(e => e.code === 'unknown-annotation-property')).toBe(true)
  })

  it('accepts repeat = true / false / positive int', () => {
    for (const r of ['true', 'false', '3']) {
      const ast = parse(`chart line {\n  annotation "2020" { text = "t" repeat = ${r} }\n  data { "2020" = 1 }\n}`)
      const { errors } = validateChart(ast)
      expect(errors.filter(e => e.code === 'invalid-annotation-repeat')).toHaveLength(0)
    }
  })

  it('accepts repeat in any case, matching what the converter reads', () => {
    for (const r of ['TRUE', 'True', 'FALSE', 'False']) {
      const ast = parse(`chart line {\n  annotation "2020" { text = "t" repeat = ${r} }\n  data { "2020" = 1 }\n}`)
      const { errors } = validateChart(ast)
      expect(errors.filter(e => e.code === 'invalid-annotation-repeat')).toHaveLength(0)
    }
  })

  it('rejects repeat = 0, negative, or non-integer', () => {
    for (const r of ['0', '-2', '1.5']) {
      const ast = parse(`chart line {\n  annotation "2020" { text = "t" repeat = ${r} }\n  data { "2020" = 1 }\n}`)
      const { errors } = validateChart(ast)
      expect(errors.some(e => e.code === 'invalid-annotation-repeat')).toBe(true)
    }
  })
})

describe('theme names', () => {
  it('accepts every registered theme', () => {
    for (const theme of listThemes()) {
      const result = validateChart(chart({ properties: [prop('theme', theme.name)] }))
      expect(result.errors, `theme "${theme.name}"`).toEqual([])
    }
  })

  it('rejects a theme with no stylesheet', () => {
    const result = validateChart(chart({ properties: [prop('theme', 'dark')] }))
    const issue = result.errors.find(e => e.code === 'invalid-choice')
    expect(issue).toBeDefined()
    expect(issue?.path).toBe('chart.theme')
  })

  it('suggests the nearest theme on a casing typo', () => {
    const result = validateChart(chart({ properties: [prop('theme', 'blueprint-Bold')] }))
    expect(result.errors.find(e => e.code === 'invalid-choice')?.suggestion).toBe('blueprint-bold')
  })
})

describe('layout properties written by the editor', () => {
  it('accepts the five layout keys useDslOutput emits', () => {
    const result = validateChart(chart({
      properties: [
        prop('sizing', 'fixed'),
        prop('fixedWidth', 700),
        prop('maxWidth', 900),
        prop('player', 'dot-stepper'),
        prop('playerPosition', 'center'),
      ],
    }))
    expect(result.errors).toEqual([])
  })

  it('rejects an unknown player with a nearest suggestion', () => {
    const result = validateChart(chart({ properties: [prop('player', 'dot-steper')] }))
    const issue = result.errors.find(e => e.code === 'invalid-choice')
    expect(issue?.path).toBe('chart.player')
    expect(issue?.suggestion).toBe('dot-stepper')
  })

  it('rejects an unknown playerPosition', () => {
    const result = validateChart(chart({ properties: [prop('playerPosition', 'bottom')] }))
    expect(result.errors.find(e => e.code === 'invalid-choice')?.path).toBe('chart.playerPosition')
  })
})

describe('sizes with a natural floor', () => {
  it('rejects a negative lineSymbolSize', () => {
    const result = validateChart(chart({
      chartType: ChartType.Line,
      properties: [prop('lineSymbolSize', '-5')],
    }))
    const issue = result.errors.find(e => e.code === 'invalid-number')
    expect(issue).toBeDefined()
    expect(issue?.path).toBe('chart.lineSymbolSize')
  })

  it('accepts a zero lineSymbolSize', () => {
    const result = validateChart(chart({
      chartType: ChartType.Line,
      properties: [prop('lineSymbolSize', '0')],
    }))
    expect(result.errors).toEqual([])
  })

  it('rejects a negative fixedHeight', () => {
    const result = validateChart(chart({ properties: [prop('fixedHeight', -400)] }))
    expect(result.errors.some(e => e.code === 'invalid-number')).toBe(true)
  })

  it('rejects a negative annotation circleSize', () => {
    const result = validateChart(chart({
      annotations: [pointAnnotation([prop('text', 'neg'), prop('showCircle', 'true'), prop('circleSize', -8)])],
    }))
    const issue = result.errors.find(e => e.code === 'invalid-number')
    expect(issue).toBeDefined()
    expect(issue?.message).toContain('circleSize')
  })

  it('accepts a positive annotation circleSize', () => {
    const result = validateChart(chart({
      annotations: [pointAnnotation([prop('text', 'ok'), prop('showCircle', 'true'), prop('circleSize', 8)])],
    }))
    expect(result.errors).toEqual([])
  })

  it('accepts a percentage maxWidth', () => {
    const result = validateChart(chart({ properties: [prop('maxWidth', '50%')] }))
    expect(result.errors).toEqual([])
  })
})

describe('an empty frame-choice value means unset', () => {
  it('accepts theme, player and playerPosition set to an empty string', () => {
    for (const key of ['theme', 'player', 'playerPosition']) {
      const result = validateChart(chart({ properties: [prop(key, '')] }))
      expect(result.errors, key).toEqual([])
    }
  })
})

describe('series override blocks', () => {
  function seriesNode(props: PropertyNode[]) {
    return { type: DslNodeType.Series, name: 'A', properties: props } as const
  }

  it('flags an unknown series property key', () => {
    const result = validateChart(chart({
      chartType: ChartType.Line,
      series: [seriesNode([prop('colour', 'red')])],
    }))
    const issue = result.errors.find(e => e.code === 'unknown-series-property')
    expect(issue).toBeDefined()
    expect(issue?.path).toBe('chart.series[0].colour')
    expect(issue?.suggestion).toBe('color')
  })

  it('flags an interpolation value the renderer does not know', () => {
    const result = validateChart(chart({
      chartType: ChartType.Line,
      series: [seriesNode([prop('interpolation', 'monotone')])],
    }))
    const issue = result.errors.find(e => e.code === 'invalid-choice')
    expect(issue).toBeDefined()
    expect(issue?.path).toBe('chart.series[0].interpolation')
    expect(issue?.suggestion).toBe('monotoneX')
  })

  it('accepts the series keys the converter reads', () => {
    const result = validateChart(chart({
      chartType: ChartType.Line,
      series: [seriesNode([
        prop('color', '#f00'),
        prop('lineWidth', 2),
        prop('dash', '4 2'),
        prop('interpolation', 'monotoneX'),
        prop('labelMode', 'auto'),
        prop('labelText', 'A'),
        prop('valueLabels', 'percent'),
        prop('lineSymbols', 'true'),
        prop('hidden', 'false'),
        prop('symbolShape', 'circle'),
        prop('symbolShowOn', 'firstLast'),
        prop('symbolStyle', 'filled'),
        prop('symbolSize', 4),
        prop('symbolOpacity', 0.5),
      ])],
    }))
    expect(result.errors).toEqual([])
  })

  it('validates series blocks inside a scene', () => {
    const result = validateChart(chart({
      chartType: ChartType.Line,
      scenes: [scene({ series: [seriesNode([prop('interpolation', 'monotone')])] })],
    }))
    expect(result.errors.some(e => e.path === 'scene[0].series[0].interpolation')).toBe(true)
  })
})

describe('scatter validation', () => {
  const chart = (body: string) => validateChart(parse(`chart scatter {\n${body}\n  data {\n    series = "GDP","Life","Continent"\n    "France" = 44000, 82.3, "Europe"\n    "Chad" = 1500, "", "Africa"\n  }\n}`))

  it('errors on a mapping that names no column, with a suggestion', () => {
    const { errors } = chart('  x = "GPD"')
    expect(errors).toContainEqual(expect.objectContaining({ code: 'unknown-column', path: 'chart.x', suggestion: 'GDP' }))
  })
  it('warns about dropped rows', () => {
    expect(chart('').warnings).toContainEqual(expect.objectContaining({ code: 'dropped-rows', message: '1 row not drawn: "Chad" (missing y).' }))
  })
  it('warns when a trend cannot be fitted', () => {
    expect(chart('  trend = "overall"').warnings).toContainEqual(expect.objectContaining({ code: 'trend-skipped' }))
  })
  it('resolves a group name as a highlight target', () => {
    expect(chart('  highlight "Africa"').warnings.map(w => w.code)).not.toContain('unresolved-target')
  })
  it('errors with a single numeric column', () => {
    const { errors } = validateChart(parse('chart scatter {\n  data {\n    "a" = 1\n  }\n}'))
    expect(errors.map(e => e.code)).toContain('scatter-missing-y')
  })
  it('warns about a log range bound at or below zero', () => {
    expect(chart('  horizontalScaleType = "log"\n  horizontalRangeMin = 0').warnings.map(w => w.code)).toContain('log-range-ignored')
  })
  it('validates scene data with scene properties over chart properties', () => {
    const r = validateChart(parse('chart scatter {\n  data {\n    series = "a","b"\n    "p" = 1, 2\n  }\n  scene {\n    x = "zz"\n    data {\n      series = "a","b"\n      "p" = 1, 2\n    }\n  }\n}'))
    expect(r.errors).toContainEqual(expect.objectContaining({ code: 'unknown-column', path: 'scene[0].x' }))
  })
  it('adds no scatter issues to other chart types', () => {
    const r = validateChart(parse('chart bar-vertical {\n  data {\n    "a" = 1\n  }\n}'))
    expect(r).toEqual({ valid: true, errors: [], warnings: [] })
  })
})

describe('dot plot validation', () => {
  const data = 'data {\n    series = "Poll","High","Low"\n    "SPD" = 14,16,12\n    "AfD" = "",20,15\n  }'

  it('warns on a mapping that names no column, with a suggestion', () => {
    const { warnings, errors } = validateChart(parse(`chart dot-plot {\n  low = "Lwo"\n  ${data}\n}`))
    expect(errors).toEqual([])
    expect(warnings).toContainEqual(expect.objectContaining({ code: 'unknown-column', path: 'chart.low', suggestion: 'Low' }))
  })
  it('reads dotStyle to check range columns', () => {
    const noRange = 'data {\n    series = "Poll","Margin"\n    "SPD" = 14,2\n  }'
    const r = validateChart(parse(`chart dot-plot {\n  dotStyle = "range"\n  ${noRange}\n}`))
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: 'missing-range-columns', path: 'data' }))
  })
  it('warns about dropped rows in a scene typed dot-plot', () => {
    const r = validateChart(parse(`chart bar-vertical {\n  data {\n    "a" = 1\n  }\n  scene {\n    type = "dot-plot"\n    ${data}\n  }\n}`))
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: 'dropped-rows', path: 'scene[0].data' }))
  })
})

describe('scene playback keys', () => {
  it('accepts autoplay, sceneDuration and loop on the chart', () => {
    const result = validateChart(chart({ properties: [prop('autoplay', 'true'), prop('sceneDuration', 5), prop('loop', 'true')] }))
    expect(result.errors).toEqual([])
  })
  it.each([0, 10.5, 'fast'])('flags sceneDuration %s', (value) => {
    const result = validateChart(chart({ properties: [prop('sceneDuration', value)] }))
    const issue = result.errors.find(e => e.code === 'invalid-number')
    expect(issue?.path).toBe('chart.sceneDuration')
    expect(issue?.message).toBe(`sceneDuration must be a number of seconds from 1 to 10; got "${value}".`)
  })
  it.each(['autoplay', 'sceneDuration', 'loop'])('flags %s inside a scene', (key) => {
    const result = validateChart(chart({ scenes: [scene({ properties: [prop(key, key === 'sceneDuration' ? 5 : 'true')] })] }))
    const issue = result.errors.find(e => e.code === 'chart-level-only')
    expect(issue?.path).toBe(`scene[0].${key}`)
    expect(issue?.message).toBe(`${key} applies to the whole chart, so it has no effect inside a scene.`)
  })
  it.each(['autoplay', 'loop'])('flags a non-boolean %s', (key) => {
    const result = validateChart(chart({ properties: [prop(key, 'yes')] }))
    const issue = result.errors.find(e => e.code === 'invalid-choice')
    expect(issue?.path).toBe(`chart.${key}`)
  })
  it('reports a bad sceneDuration inside a scene once', () => {
    const result = validateChart(chart({ scenes: [scene({ properties: [prop('sceneDuration', 20)] })] }))
    expect(result.errors.map(e => e.code)).toEqual(['chart-level-only'])
  })
})

describe('overlay validation', () => {
  it('warns once for an overlay whose column a scene\'s data drops', () => {
    const ast = parse(`chart bar-vertical {\n  overlay "Min" "Max" {\n    repeat = true\n  }\n  data {\n    series = "V","Min","Max"\n    "A" = 1,0,2\n  }\n  scene "s" {\n    data {\n      series = "V","Min"\n      "A" = 1,0\n    }\n  }\n}`)
    const w = validateChart(ast).warnings.filter(x => x.code === 'overlay-unknown-column')
    expect(w).toHaveLength(1)
    expect(w[0].path).toBe('chart.overlay[0]')
  })

  it('does not warn about an overlay a scene does not show', () => {
    const ast = parse(`chart bar-vertical {\n  overlay "Min" "Max" {}\n  data {\n    series = "V","Min","Max"\n    "A" = 1,0,2\n  }\n  scene "s" {\n    data {\n      series = "V","Min"\n      "A" = 1,0\n    }\n  }\n}`)
    expect(validateChart(ast).warnings.filter(x => x.code === 'overlay-unknown-column')).toEqual([])
  })

  it('points a scene overlay warning at the scene\'s own overlay', () => {
    const ast = parse(`chart bar-multi {\n  overlay "T1" {\n    bar = "A"\n    repeat = true\n  }\n  data {\n    series = "A","B","T1","T2"\n    "x" = 1,2,3,4\n  }\n  scene "s" {\n    overlay "T2" {}\n  }\n}`)
    const paths = validateChart(ast).warnings.filter(x => x.code === 'overlay-bar-missing').map(x => x.path)
    expect(paths).toEqual(['scene[0].overlay[0]'])
  })

  it('warns for a chart overlay and a scene overlay that share a message', () => {
    const ast = parse(`chart bar-multi {\n  overlay "T1" {}\n  data {\n    series = "A","B","T1","T2"\n    "x" = 1,2,3,4\n  }\n  scene "s" {\n    overlay "T2" {}\n  }\n}`)
    const paths = validateChart(ast).warnings.filter(x => x.code === 'overlay-bar-missing').map(x => x.path)
    expect(paths).toEqual(['chart.overlay[0]', 'scene[0].overlay[0]'])
  })

  it('warns for every overlay that shares the same issue', () => {
    const ast = parse(`chart bar-multi {\n  overlay "T1" {}\n  overlay "T2" {}\n  data {\n    series = "A","B","T1","T2"\n    "x" = 1,2,3,4\n  }\n}`)
    const w = validateChart(ast).warnings.filter(x => x.code === 'overlay-bar-missing')
    expect(w.map(x => x.path)).toEqual(['chart.overlay[0]', 'chart.overlay[1]'])
  })

  it('does not warn for a valid overlay', () => {
    const ast = parse(`chart bar-vertical {\n  overlay "Min" "Max" {}\n  data {\n    series = "V","Min","Max"\n    "A" = 1,0,2\n  }\n}`)
    const w = validateChart(ast).warnings.filter(x => x.code.startsWith('overlay-'))
    expect(w).toEqual([])
  })

  it('keeps the chart valid: overlay issues are warnings, never errors', () => {
    const ast = parse(`chart bar-vertical {\n  overlay "Nope" {}\n  data {\n    series = "V","Min"\n    "A" = 1,0\n  }\n}`)
    const result = validateChart(ast)
    expect(result.warnings.some(x => x.code === 'overlay-unknown-column')).toBe(true)
    expect(result.errors.some(x => x.code.startsWith('overlay-'))).toBe(false)
  })

  it('warns that a percent stack drops overlays', () => {
    const ast = parse(`chart bar-stacked {\n  stackMode = "percent"\n  overlay "T" {}\n  data {\n    series = "V","W","T"\n    "A" = 1,2,3\n  }\n}`)
    const w = validateChart(ast).warnings.filter(x => x.code === 'overlay-percent-stack')
    expect(w).toHaveLength(1)
  })
})

describe('layer validation', () => {
  function errorsOf(source: string) {
    const ast = parse(source)
    return validateChart(ast).errors
  }

  it('flags an unknown layer key with a suggestion', () => {
    const errors = errorsOf('chart map {\n  regions { valeu = "Rate" }\n}')
    expect(errors).toContainEqual(expect.objectContaining({
      code: 'unknown-layer-key',
      path: 'chart.regions[0].valeu',
      suggestion: 'value',
    }))
  })

  it('accepts the known keys of a layer, visible included', () => {
    const errors = errorsOf('chart map {\n  regions { value = "Rate" visible = false }\n  marker "A" { at = "0,0" }\n}')
    expect(errors.filter(e => e.code.includes('layer'))).toEqual([])
  })

  it('flags a marker without a target', () => {
    const errors = errorsOf('chart map {\n  regions { }\n  marker { at = "0,0" }\n}')
    expect(errors).toContainEqual(expect.objectContaining({ code: 'layer-needs-target', path: 'chart.marker[0]' }))
  })

  it('flags layers on a non-map chart', () => {
    const errors = errorsOf('chart line {\n  regions { }\n  data { x = 1 }\n}')
    expect(errors.map(e => e.code)).toEqual(['layer-not-supported'])
  })

  it('applies the same checks to scene layers', () => {
    const errors = errorsOf('chart map {\n  scene { regions { valeu = "Rate" }\n  marker { } }\n}')
    expect(errors).toContainEqual(expect.objectContaining({ code: 'unknown-layer-key', path: 'scene[0].regions[0].valeu' }))
    expect(errors).toContainEqual(expect.objectContaining({ code: 'layer-needs-target', path: 'scene[0].marker[0]' }))
    const lineErrors = errorsOf('chart line {\n  data { x = 1 }\n  scene { regions { } }\n}')
    expect(lineErrors.map(e => e.code)).toEqual(['layer-not-supported'])
  })

  describe('basemap = "geometry:..."', () => {
    const GEOMETRY = 'geometry "districts" { topojson = "{}" }'
    const BASEMAP = 'basemap = "geometry:districts"'

    function geometryErrors(body: string) {
      const errors = errorsOf(`chart map {\n  ${body}\n}`)
      return errors.filter(e => e.code === 'unknown-geometry')
    }

    it('flags a geometry without a block', () => {
      expect(geometryErrors('basemap = "geometry:x"')).toEqual([
        { code: 'unknown-geometry', path: 'chart.basemap', line: 2, message: 'Geometry "x" is not defined.' },
      ])
    })

    it('suggests the nearest geometry', () => {
      const [error] = geometryErrors(`basemap = "geometry:district"\n  ${GEOMETRY}`)
      expect(error.suggestion).toBe('geometry:districts')
    })

    it('accepts a defined geometry and a core basemap', () => {
      expect(geometryErrors(`${BASEMAP}\n  ${GEOMETRY}`)).toEqual([])
      expect(geometryErrors('basemap = "world-countries"')).toEqual([])
    })

    it('accepts in a scene what the chart or an earlier scene defines, not a later one', () => {
      expect(geometryErrors(`${GEOMETRY}\n  scene { ${BASEMAP} }`)).toEqual([])
      expect(geometryErrors(`scene { ${GEOMETRY} }\n  scene { ${BASEMAP} }`)).toEqual([])
      const errors = geometryErrors(`scene { ${BASEMAP} }\n  scene { ${GEOMETRY} }`)
      expect(errors.map(e => e.path)).toEqual(['scene[0].basemap'])
    })
  })

  it('flags an invalid marker position and an unknown style', () => {
    const errors = errorsOf('chart map {\n  marker "A" { at = "abc" style = "pim" }\n  scene { marker "A" { at = "200,0" } }\n}')
    expect(errors).toEqual([
      expect.objectContaining({ code: 'invalid-lonlat', path: 'chart.marker[0].at' }),
      expect.objectContaining({ code: 'unknown-marker-style', path: 'chart.marker[0].style', suggestion: 'pin' }),
      expect.objectContaining({ code: 'invalid-lonlat', path: 'scene[0].marker[0].at' }),
    ])
  })

  it('accepts a scene that only restyles a marker, and the place column of symbols', () => {
    const errors = errorsOf('chart map {\n  marker "A" { at = "2.35, 48.85" }\n  symbols { at = "place" }\n  scene { marker "A" { style = "pin" } }\n}')
    expect(errors).toEqual([])
  })

  it('does not call the highlight of a marker unresolved', () => {
    const source = 'chart map {\n  marker "A" { at = "0,0" }\n  highlight "A"\n  data { "FRA" = 1 }\n  scene { marker "B" { at = "0,0" }\n  highlight "B" }\n}'
    const { warnings } = validateChart(parse(source))
    expect(warnings.map(w => w.code)).not.toContain('unresolved-target')
  })

  it.each([
    ['area "FRA" { }', 'FRA'],
    ['area { geometry = "flood-zone" }', 'flood-zone'],
    ['path { geometry = "route" }', 'route'],
  ])('does not call the highlight of a shape unresolved: %s', (layer, target) => {
    const source = `chart map {\n  ${layer}\n  highlight "${target}"\n  data { "Poland" = 1 }\n}`
    const { warnings } = validateChart(parse(source))
    expect(warnings.map(w => w.code)).not.toContain('unresolved-target')
  })

  describe('highlight of an area under another name', () => {
    const AT_HIGHLIGHT = expect.objectContaining({ path: 'chart.highlight[0]' })

    function targetIssues(target: string, area = 'area "Poland" { }') {
      const source = `chart map {\n  ${area}\n  highlight "${target}"\n  data { "France" = 1 }\n}`
      const { warnings } = validateChart(parse(source))
      return warnings.filter(({ code }) => code === 'unresolved-target')
    }

    beforeEach(() => {
      clearAssets()
      setAssetLoader(loadGeoAsset)
    })

    afterEach(() => {
      clearAssets()
      setAssetLoader(null)
    })

    it('resolves codes and names to the same region', async () => {
      await loadBasemap('world-countries')
      expect(targetIssues('POL')).toEqual([])
      expect(targetIssues('Poland', 'area "POL" { }')).toEqual([])
      expect(targetIssues('DEU')).toEqual([AT_HIGHLIGHT])
      expect(targetIssues('Nowhere')).toEqual([AT_HIGHLIGHT])
    })

    it('claims nothing until the basemap is loaded', () => {
      expect(targetIssues('POL')).toEqual([])
      expect(targetIssues('POL', 'area { geometry = "flood-zone" }')).toEqual([AT_HIGHLIGHT])
    })
  })

  it('still warns that colorizing a marker has no effect', () => {
    const source = 'chart map {\n  marker "A" { at = "0,0" }\n  colorize "A" { color = "#c0392b" }\n  data { "Poland" = 1 }\n}'
    const { warnings } = validateChart(parse(source))
    expect(warnings.map(w => w.code)).toContain('unresolved-target')
  })

  it('does not require data on a map', () => {
    const errors = errorsOf('chart map {\n  marker "A" { at = "0,0" }\n}')
    expect(errors.map(e => e.code)).not.toContain('missing-data')
  })
})

describe('map raw counts', () => {
  const REGIONS = 'regions { value = "Cases" }'

  function countIssues(source: string) {
    const { warnings } = validateChart(parse(source))
    return warnings.filter(issue => issue.code === 'map-raw-counts')
  }

  function mapSource(values: [string, string], column = 'Cases', layers = `regions { value = "${column}" }`): string {
    return `chart map {\n  ${layers}\n  data {\n    series = "${column}","Other"\n    "FRA" = ${values[0]},1\n    "DEU" = ${values[1]},2\n  }\n}`
  }

  it('warns on raw counts in a choropleth', () => {
    expect(countIssues(mapSource(['250000', '1200']))).toEqual([{
      code: 'map-raw-counts',
      path: 'chart.regions[0].value',
      message: 'Regions are colored by what looks like raw counts. Normalize the values (per capita, per km², share) or use a symbols layer.',
    }])
  })

  it('does not read the rows left off the map', () => {
    const source = 'chart map {\n  leaveOff = "World"\n  regions { }\n  data {\n    World = 250000\n    FRA = 12\n  }\n}'
    expect(countIssues(source)).toEqual([])
  })

  it('warns when the regions layer names no column', () => {
    expect(countIssues('chart map {\n  regions { }\n  data {\n    FRA = 250000\n    DEU = 1200\n  }\n}')).toHaveLength(1)
  })

  it.each([
    ['a name with "per" inside a word', mapSource(['250000', '1200'], 'Persons displaced')],
    ['a name with "ratio" inside a word', mapSource(['250000', '1200'], 'Immigration')],
    ['a name that starts with "ratio"', mapSource(['250000', '1200'], 'Rations')],
    ['decimals', mapSource(['2500.5', '1200'], 'Amount')],
    ['small totals', mapSource(['100', '12'])],
    ['small totals with decimals', mapSource(['68.2', '83.1'], 'Population (millions)')],
    ['a small total in snake case', mapSource(['100', '12'], 'total_deaths')],
    ['a small total in camel case', mapSource(['100', '12'], 'numberOfVotes')],
  ])('warns for %s', (_, source) => {
    expect(countIssues(source)).toHaveLength(1)
  })

  it.each([
    'Cases per million',
    'Rate',
    'Death rates',
    'death_rate',
    'birthRate',
    'Deaths, %',
    'Percentage of people',
    'People (pct)',
    'Share of votes',
    'Population density',
    'Cases/100k',
    'Average number of children',
  ])('does not warn for the rate "%s"', (column) => {
    expect(countIssues(mapSource(['2500.5', '12'], column))).toEqual([])
    expect(countIssues(mapSource(['82.5', '12'], column))).toEqual([])
  })

  it.each([
    ['small values under a name that says nothing', mapSource(['82.5', '74'], 'Life expectancy')],
    ['small values under a year', mapSource(['82.5', '74'], '2023')],
    ['a small growth', mapSource(['1.2', '-0.4'], 'Population growth')],
    ['a map without regions', mapSource(['250000', '1200'], 'Cases', '')],
    ['a hidden layer', mapSource(['250000', '1200'], 'Cases', 'regions { value = "Cases" visible = false }')],
  ])('does not warn for %s', (_, source) => {
    expect(countIssues(source)).toEqual([])
  })

  it('points at the scene that switches to raw counts, once', () => {
    const layers = `regions { value = "Other" }\n  scene "a" { ${REGIONS} }\n  scene "b" { zoom = 3 }`
    const paths = countIssues(mapSource(['250000', '1200'], 'Cases', layers)).map(issue => issue.path)
    expect(paths).toEqual(['scene[0].regions[0].value'])
  })
})

describe('map layer value validation', () => {
  function issuesOf(source: string) {
    const { errors } = validateChart(parse(source))
    return errors.map(({ code, path, suggestion }) => ({ code, path, suggestion }))
  }

  it.each([
    ['symbols', 'cluster = "20px"', 'invalid-cluster'],
    ['symbols', 'cluster = "near"', 'invalid-cluster'],
    ['symbols', 'cluster = -20', 'invalid-cluster', '0'],
    ['inset', 'position = "middle"', 'invalid-choice'],
    ['inset', 'size = 400', 'invalid-inset-size', '100'],
    ['inset', 'projection = "flat"', 'invalid-choice'],
    ['regions', 'labels = "everything"', 'invalid-choice'],
    ['symbols', 'labels = "value"', 'invalid-choice'],
    ['symbols', 'shape = "blob"', 'invalid-choice'],
    ['symbols', 'callouts = "maybe"', 'invalid-choice'],
    ['symbols', 'key = "banana"', 'invalid-choice'],
    ['regions', 'key = "banana"', 'invalid-choice'],
    ['symbols', 'maxSize = "abc"', 'invalid-max-size'],
    ['symbols', 'maxSize = -5', 'invalid-max-size', '0'],
  ])('flags %s { %s } on the chart and on a scene', (kind, property, code, suggestion?: string) => {
    const [key] = property.split(' ')
    const layer = `${kind} { ${property} }`
    const issue = { code, suggestion }
    expect(issuesOf(`chart map { ${layer} }`)).toEqual([{ ...issue, path: `chart.${kind}[0].${key}` }])
    expect(issuesOf(`chart map { scene "a" { ${layer} } }`)).toEqual([{ ...issue, path: `scene[0].${kind}[0].${key}` }])
  })

  it.each([
    'symbols { cluster = 20 }',
    'symbols { cluster = 0 }',
    'symbols { cluster = "" }',
    'inset { position = "top-left" size = 1 projection = "mercator" }',
    'inset { position = "" size = "" projection = "" }',
    'inset { position = " " size = " " projection = " " }',
    ...['name', 'value', 'both', 'none', '""'].map(labels => `regions { labels = ${labels} }`),
    ...['name', 'none', '""'].map(labels => `symbols { labels = ${labels} }`),
    ...['circle', 'square', 'triangle', 'diamond', 'spike', 'arrow', '""'].map(shape => `symbols { shape = ${shape} }`),
    ...['true', 'false', '""'].map(callouts => `symbols { callouts = ${callouts} }`),
    ...['auto', 'name', 'iso2', 'iso3', 'fips', 'nuts', '""'].flatMap(key => [`symbols { key = ${key} }`, `regions { key = ${key} }`]),
    ...['20', '"20"', '0', '""'].map(maxSize => `symbols { maxSize = ${maxSize} }`),
  ])('accepts %s', (layer) => {
    expect(issuesOf(`chart map { ${layer} }`)).toEqual([])
  })

  it.each([
    ['inset { position = "top-lft" }', 'top-left'],
    ['inset { projection = "mercatr" }', 'mercator'],
    ['regions { labels = "nme" }', 'name'],
    ['symbols { shape = "sqare" }', 'square'],
    ['symbols { callouts = "ture" }', 'true'],
  ])('suggests the closest value for %s', (layer, suggestion) => {
    const [issue] = issuesOf(`chart map { ${layer} }`)
    expect(issue?.suggestion).toBe(suggestion)
  })

  it.each([
    ['regions { scale = "divergent" }', 'invalid-choice', 'diverging'],
    ['regions { steps = "jenks" }', 'invalid-choice', undefined],
    ['regions { steps = "wild" }', 'invalid-choice', undefined],
    ['regions { palette = "Egipt" }', 'invalid-choice', 'Egypt'],
    ['regions { classes = "many" }', 'invalid-number', undefined],
    ['regions { classes = 0 }', 'invalid-number', '1'],
    ['regions { breaks = "10,b" }', 'invalid-number', undefined],
    ['regions { midpoint = "half" }', 'invalid-number', undefined],
    ['regions { strokeWidth = -1 }', 'invalid-number', '0'],
    ['regions { numberFormat = "zzz" }', 'invalid-number-format', undefined],
    ['symbols { at = "city" }', 'invalid-choice', undefined],
    ['symbols { opacity = 5 }', 'invalid-number', '1'],
    ['symbols { scale = "sequental" }', 'invalid-choice', 'sequential'],
    ['symbols { sizeLegend = "off" }', 'invalid-choice', 'false'],
    ['symbols { sizeLegendValues = "0,100" }', 'invalid-number', undefined],
    ['marker "A" { icon = "factry" at = "0,0" }', 'invalid-choice', 'factory'],
    ['marker "A" { labelPosition = "top" at = "0,0" }', 'invalid-choice', undefined],
    ['marker "A" { labelPosition = "ne" at = "0,0" }', 'invalid-choice', 'NE'],
    ['marker "A" { size = -3 at = "0,0" }', 'invalid-number', '1'],
    ['marker "A" { callout = "ture" at = "0,0" }', 'invalid-choice', 'true'],
    ['area "FRA" { opacity = 40 }', 'invalid-number', '1'],
    ['path { dash = "dashd" geometry = "route" }', 'invalid-choice', 'dashed'],
    ['pattern "FRA" { type = "stripes" }', 'invalid-choice', undefined],
    ['regions { visible = "no" }', 'invalid-choice', 'false'],
  ])('reports %s once, with its line and the closest value', (layer, code, suggestion) => {
    const [kind] = layer.split(' ')
    const [, key] = layer.match(/{ (\w+)/) ?? []
    const { errors, warnings } = validateChart(parse(`chart map {\n  title = "A"\n  ${layer}\n  geometry "route" { topojson = "{}" }\n}`))
    const issues = [...errors, ...warnings].map(({ code, path, suggestion, line }) => ({ code, path, suggestion, line }))
    expect(issues).toEqual([{ code, path: `chart.${kind}[0].${key}`, suggestion, line: 3 }])
  })

  it.each([
    'regions { scale = "categorical" steps = "natural" classes = "4" palette = "Egypt" }',
    'regions { steps = "custom" breaks = "10, 1 000,50%," midpoint = "-1.5" }',
    'regions { steps = "custom" breaks = 10 }',
    'regions { numberFormat = "$|,.0f|M" strokeWidth = 0 visible = false }',
    'regions { scale = "" steps = "" classes = "" breaks = "" palette = "" numberFormat = "" visible = "" }',
    'symbols { at = "lonlat" opacity = 0 sizeLegend = false sizeLegendValues = "1000,5000" lon = "X" lat = "Y" size = "Z" } data { series = "X","Y","Z"\n "A" = 1,2,3 }',
    'marker "A" { labelPosition = "C" callout = true icon = "train" size = 1 at = "0,0" }',
    'path { dash = "solid" strokeWidth = 1.5 geometry = "route" } geometry "route" { topojson = "{}" }',
    'pattern "FRA" { type = "dots" }',
  ])('accepts the values of %s', (layer) => {
    expect(issuesOf(`chart map { ${layer} }`)).toEqual([])
  })

  describe('custom steps without breaks', () => {
    const CUSTOM = 'regions { steps = "custom" }'
    const BREAKS = 'regions { breaks = "10,20" }'

    function breaksIssues(source: string) {
      const { errors } = validateChart(parse(source))
      return errors.map(({ code, path, line }) => ({ code, path, line }))
    }

    it.each([
      CUSTOM,
      'regions { steps = "custom" breaks = "" }',
      'symbols { steps = "custom" breaks = "," }',
    ])('reports %s', (layer) => {
      const [kind] = layer.split(' ')
      const source = `chart map {\n  ${layer}\n}`
      expect(breaksIssues(source)).toEqual([{ code: 'missing-breaks', path: `chart.${kind}[0].steps`, line: 2 }])
    })

    it('reports breaks that are no numbers once', () => {
      const source = 'chart map {\n  regions { steps = "custom" breaks = "a,b" }\n}'
      expect(breaksIssues(source)).toEqual([{ code: 'invalid-number', path: 'chart.regions[0].breaks', line: 2 }])
    })

    it('needs no breaks for categories', () => {
      expect(breaksIssues('chart map { regions { scale = "categorical" steps = "custom" } }')).toEqual([])
    })

    it('reads what a scene inherits', () => {
      expect(breaksIssues(`chart map {\n  ${BREAKS}\n  scene "a" { ${CUSTOM} }\n}`)).toEqual([])
      expect(breaksIssues(`chart map {\n  scene "a" { ${BREAKS} }\n  scene "b" { ${CUSTOM} }\n}`)).toEqual([])
    })

    it('points at the block that is at fault, once', () => {
      const atChart = `chart map {\n  ${CUSTOM}\n  scene "a" { regions { stroke = "red" } }\n  scene "b" { ${BREAKS} }\n}`
      expect(breaksIssues(atChart)).toEqual([{ code: 'missing-breaks', path: 'chart.regions[0].steps', line: 2 }])
      const atScene = 'chart map {\n  regions { steps = "custom" breaks = "10,20" }\n  scene "a" { regions { breaks = "" } }\n}'
      expect(breaksIssues(atScene)).toEqual([{ code: 'missing-breaks', path: 'scene[0].regions[0].breaks', line: 3 }])
    })

    it('says nothing about breaks where the layer is not drawn', () => {
      const codesOf = (source: string) => breaksIssues(source).map(({ code }) => code)
      expect(codesOf(`chart bar-vertical { data { "A" = 1 } ${CUSTOM} }`)).toEqual(['layer-not-supported'])
      expect(codesOf(`chart map { scene "a" { type = "bar-vertical" ${CUSTOM} } }`)).toEqual(['layer-not-supported'])
    })

    it('tells repeated layers apart', () => {
      const custom = 'symbols { steps = "custom" }'
      const source = `chart map {\n  symbols { breaks = "1,2" }\n  symbols { }\n  scene "a" {\n    ${custom}\n    ${custom}\n  }\n}`
      expect(breaksIssues(source)).toEqual([{ code: 'missing-breaks', path: 'scene[0].symbols[1].steps', line: 6 }])
    })
  })

  it('names the values a match key can have', () => {
    const { errors } = validateChart(parse('chart map { symbols { key = "banana" } }'))
    expect(errors[0]?.message).toBe('symbols key must be one of: "auto", "iso3", "iso2", "fips", "nuts", "name"; got "banana".')
  })

  it('suggests the name that starts with what was typed when two are as close', () => {
    const [issue] = issuesOf('chart map { tile = "light" }')
    expect(issue.suggestion).toBe('tiles')
  })
})

describe('line of an issue', () => {
  function linesOf(source: string) {
    const { errors, warnings } = validateChart(parse(source))
    return [...errors, ...warnings].map(({ line }) => line)
  }

  it.each([
    ['an unknown chart property', 'chart bar-vertical {\n  // note\n  nope = 1\n  data { a = 1 }\n}'],
    ['a frame choice', 'chart map {\n  title = "A"\n  theme = "nope"\n}'],
    ['an option choice', 'chart map {\n  title = "A"\n  tiles = "nope"\n}'],
    ['a boolean', 'chart map {\n  title = "A"\n  relief = "maybe"\n}'],
    ['a negative length', 'chart map {\n  title = "A"\n  fixedHeight = -4\n}'],
    ['a scene duration', 'chart map {\n  title = "A"\n  sceneDuration = 99\n}'],
    ['an annotation key', 'chart map {\n  annotation "FRA" {\n    nope = 1\n  }\n}'],
    ['an annotation repeat', 'chart map {\n  annotation "FRA" {\n    repeat = 0\n  }\n}'],
    ['a series key', 'chart line {\n  series "a" {\n    nope = 1\n  }\n  data { a = 1 }\n}'],
    ['a series choice', 'chart line {\n  series "a" {\n    symbolShape = "blob"\n  }\n  data { a = 1 }\n}'],
    ['a layer key', 'chart map {\n  inset {\n    nope = 1\n  }\n}'],
    ['a marker position', 'chart map {\n  marker "A" {\n    at = "x"\n  }\n}'],
    ['a marker style', 'chart map {\n  marker "A" { at = "0,0"\n    style = "x"\n  }\n}'],
    ['a scene type', 'chart map {\n  scene {\n    type = "nope"\n  }\n}'],
    ['a chart-only key in a scene', 'chart map {\n  scene {\n    loop = true\n  }\n}'],
    ['the bad value of a repeated key', 'chart map {\n  inset {\n    size = 400\n    size = 20\n  }\n}'],
    ['a scatter column', 'chart scatter {\n  title = "A"\n  x = "Nope"\n  data {\n    series = X, Y\n    a = 1, 2\n    b = 3, 4\n  }\n}'],
  ])('is the line of %s', (_, source) => {
    expect(linesOf(source)).toEqual([3])
  })

  it('is left out when no property is at fault', () => {
    expect(linesOf('chart bar-vertical {\n  title = "A"\n}')).toEqual([undefined])
  })
})

describe('map reference validation', () => {
  const DATA = 'data {\n    series = "Rate","Estimate","Longitude","Latitude"\n    "FRA" = 1.5,1,2,48\n    "DEU" = 2.5,0,10,51\n  }'
  const GEOMETRY = 'geometry "route" { topojson = "{}" }'

  function errorsOf(body: string) {
    const ast = parse(`chart map {\n${body}\n}`)
    return validateChart(ast).errors
  }

  it.each([
    ['basemap = "world-country"', 'unknown-basemap', 'basemap', 'world-countries'],
    ['basemap = "atlantis"', 'unknown-basemap', 'basemap', undefined],
    ['inset {\nbasemap = "continent" }', 'unknown-basemap', 'inset[0].basemap', 'continents'],
    ['inset {\nbasemap = "geometry:rout" }', 'unknown-geometry', 'inset[0].basemap', 'geometry:route'],
    ['regions {\nvalue = "Rat" }', 'unknown-column', 'regions[0].value', 'Rate'],
    ['regions {\npattern = "Estimat" }', 'unknown-column', 'regions[0].pattern', 'Estimate'],
    ['symbols {\nsize = "rate" }', 'unknown-column', 'symbols[0].size', 'Rate'],
    ['symbols {\ncolor = "Rat" }', 'unknown-column', 'symbols[0].color', 'Rate'],
    ['symbols {\nangle = "Rat" }', 'unknown-column', 'symbols[0].angle', 'Rate'],
    ['symbols { at = "place"\nplace = "Rat" }', 'unknown-column', 'symbols[0].place', 'Rate'],
    ['symbols { at = "lonlat" size = "Rate" lat = "Latitude"\nlon = "Longitud" }', 'unknown-column', 'symbols[0].lon', 'Longitude'],
    ['area {\ngeometry = "rout" }', 'unknown-geometry', 'area[0].geometry', 'route'],
    ['path {\ngeometry = "rout" }', 'unknown-geometry', 'path[0].geometry', 'route'],
  ])('flags %j at its line, on the chart and on a scene', (source, code, path, suggestion) => {
    const shared = `${DATA} ${GEOMETRY}`
    const linesBefore = shared.split('\n').length + 1
    const line = linesBefore + source.split('\n').length
    const chartErrors = errorsOf(`${shared}\n${source}`)
    const sceneErrors = errorsOf(`${shared}\nscene { ${source} }`)
    expect(chartErrors).toEqual([expect.objectContaining({ code, path: `chart.${path}`, line })])
    expect(sceneErrors).toEqual([expect.objectContaining({ code, path: `scene[0].${path}`, line })])
    expect(chartErrors[0].suggestion).toBe(suggestion)
    expect(sceneErrors[0].suggestion).toBe(suggestion)
  })

  it.each([
    ['marker "A" { style = "pin" }', 'missing-position', 'marker[0]', 'Marker "A" has no valid position. Add at = "longitude,latitude".'],
    ['marker "A" { at = "" }', 'missing-position', 'marker[0].at', 'Marker "A" has no valid position. Add at = "longitude,latitude".'],
    ['path { stroke = "red" }', 'missing-geometry', 'path[0]', 'A path needs a geometry. Add geometry = "route".'],
    ['area { fill = "red" }', 'missing-geometry', 'area[0]', 'An area needs a region or a geometry. Add geometry = "route".'],
    ['symbols { at = "lonlat" size = "Rate" lat = "Latitude" }', 'missing-column', 'symbols[0]', 'Symbols need a lon column.'],
  ])('flags what %j lacks at the line of the block', (source, code, path, message) => {
    const body = `${GEOMETRY}\n${DATA}\n${source}`
    const line = body.split('\n').length + 1
    const errors = errorsOf(body)
    expect(errors).toEqual([{ code, path: `chart.${path}`, line, message }])
  })

  it('reports a basemap that points to a geometry without a name', () => {
    const errors = errorsOf('basemap = "geometry:"\ngeometry { topojson = "{}" }')
    const found = errors.map(({ code, path }) => ({ code, path }))
    expect(found).toContainEqual({ code: 'unknown-geometry', path: 'chart.basemap' })
    expect(found).toContainEqual(expect.objectContaining({ code: 'layer-needs-target' }))
  })

  it.each([
    ['known references', `basemap = "gb:FRA-ADM1" ${DATA} ${GEOMETRY} regions { value = "Rate" pattern = "Estimate" } path { geometry = "route" }`],
    ['a map without regions', 'basemap = "none" marker "A" { at = "0,0" }'],
    ['layers that name no column', `${DATA} regions { } symbols { at = "place" } area "FRA" { }`],
    ['hidden layers', `${DATA} regions { value = "Nope" visible = false } marker "A" { visible = false } path { visible = false }`],
    ['a second regions layer, which is not drawn', `${DATA} regions { value = "Rate" } regions { value = "Nope" }`],
    ['a column made by a transform', `${DATA} transform rename { column = "Rate" newName = "Share" } regions { value = "Share" }`],
    ['data that only a scene has', `regions { value = "Rate" }\nscene { zoom = 2 }\nscene { ${DATA} }`],
    ['a geometry of an earlier scene', `scene { ${GEOMETRY} }\nscene { path { geometry = "route" } }`],
  ])('accepts %s', (_, body) => {
    expect(errorsOf(body)).toEqual([])
  })

  it('reports the columns of a map without data, as the map does', () => {
    const [error] = errorsOf('regions { value = "Rate" }')
    expect(error).toMatchObject({ code: 'unknown-column', path: 'chart.regions[0].value' })
  })

  it('reports a wrong column even when the basemap has no regions to draw', () => {
    const [error] = errorsOf(`basemap = "none" ${DATA} regions { value = "Nope" }`)
    expect(error).toMatchObject({ code: 'unknown-column', path: 'chart.regions[0].value' })
  })

  it.each(['#C94044', 'red'])('explains that the color of symbols is a column when it is given %s', (color) => {
    expect(errorsOf(`${DATA}\nsymbols { color = "${color}" }`)).toEqual([{
      code: 'color-not-a-column',
      path: 'chart.symbols[0].color',
      line: 7,
      message: `"${color}" is a color, but the color of symbols is a column. To set the color, use colors on the chart.`,
    }])
  })

  it.each([
    ['gold', 'Gold'],
    ['blue', 'Value'],
    ['#202020', undefined],
  ])('explains the color and suggests the column close to it when the color of symbols is %s', (color, suggestion) => {
    const data = 'data {\nseries = "Gold","2020","Value"\n"FRA" = 1,2,3 }'
    const [error] = errorsOf(`${data}\nsymbols { color = "${color}" }`)
    expect(error.code).toBe('color-not-a-column')
    expect(error.suggestion).toBe(suggestion)
  })

  it('reports a wrong name once, although every scene inherits it', () => {
    const scenes = 'scene { zoom = 2 }\nscene { regions { labels = "name" } marker "A" { style = "pin" } }'
    const errors = errorsOf(`${DATA} basemap = "atlantis" regions { value = "Rat" } marker "A" { }\n${scenes}`)
    const paths = errors.map(({ path }) => path)
    expect(paths).toEqual(['chart.basemap', 'chart.regions[0].value', 'chart.marker[0]'])
  })

  it('names the scene whose data lacks the column of the chart', () => {
    const sceneData = 'data {\nseries = "Rates","Other"\n"FRA" = 1,2 }'
    expect(errorsOf(`${DATA}\nregions { value = "Rate" }\nscene {\n${sceneData}\n}`)).toEqual([{
      code: 'unknown-column',
      path: 'chart.regions[0].value',
      line: 7,
      message: 'In scene 2: Column "Rate" not found.',
      suggestion: 'Rates',
    }])
  })
})

describe('map view validation', () => {
  function issuesOf(properties: string, scene = '') {
    const source = `chart map {\n  ${properties}\n  marker "A" { at = "0,0" }\n  ${scene}\n}`
    const { errors } = validateChart(parse(source))
    return errors.map(({ code, path }) => ({ code, path }))
  }

  it.each([
    ['center = "abc"', 'invalid-lonlat', 'center'],
    ['center = "200,10"', 'invalid-lonlat', 'center'],
    ['zoom = 40', 'invalid-zoom', 'zoom'],
    ['zoom = -1', 'invalid-zoom', 'zoom'],
    ['zoom = "close"', 'invalid-zoom', 'zoom'],
    ['tilt = 90', 'invalid-tilt', 'tilt'],
  ])('rejects %s on the chart and on a scene', (property, code, key) => {
    expect(issuesOf(property)).toEqual([{ code, path: `chart.${key}` }])
    expect(issuesOf('', `scene "a" { ${property} }`)).toEqual([{ code, path: `scene[0].${key}` }])
  })

  it.each([
    'center = "2.35, 48.85" zoom = 0 tilt = 0',
    'center = "-180,90" zoom = 20 tilt = 60',
    'center = "" zoom = "" tilt = ""',
  ])('accepts %s', (properties) => {
    expect(issuesOf(properties)).toEqual([])
  })
})

describe('map area distortion', () => {
  function distortionIssues(body: string) {
    const data = 'data {\n    "FRA" = 1.5\n    "DEU" = 2.5\n  }'
    const { warnings } = validateChart(parse(`chart map {\n  ${body}\n  ${data}\n}`))
    return warnings.filter(issue => issue.code === 'map-area-distortion')
  }

  it('warns when a world choropleth uses mercator', () => {
    expect(distortionIssues('projection = "mercator"\n  regions { }')).toEqual([{
      code: 'map-area-distortion',
      path: 'chart.projection',
      message: 'Mercator inflates areas far from the equator. Use an equal-area projection such as equal-earth for a world choropleth.',
    }])
  })

  it.each([
    ['an equal-area projection', 'regions { }'],
    ['a map without regions', 'projection = "mercator"'],
    ['a hidden layer', 'projection = "mercator"\n  regions { visible = false }'],
    ['a map framed on a region', 'projection = "mercator" fit = "FRA"\n  regions { }'],
    ['a map cropped to its data', 'projection = "mercator" crop = "data"\n  regions { }'],
    ['a zoomed map', 'projection = "mercator" zoom = 5\n  regions { }'],
  ])('does not warn for %s', (_, body) => {
    expect(distortionIssues(body)).toEqual([])
  })

  it('does not warn for regions without data', () => {
    const { warnings } = validateChart(parse('chart map {\n  projection = "mercator"\n  regions { }\n}'))
    expect(warnings).toEqual([])
  })

  const MERCATOR_CANADA = 'basemap = "gb:CAN-ADM1" projection = "mercator"'

  it.each([
    ['as a whole', MERCATOR_CANADA],
    ['cropped to its data', `${MERCATOR_CANADA} crop = "data"`],
    ['with a saved view', `${MERCATOR_CANADA} center = "-96,62" zoom = 3.5`],
    ['picked over street tiles', `${MERCATOR_CANADA} tiles = "light"`],
  ])('warns when a choropleth of a large or northern country uses mercator (%s)', (_, properties) => {
    expect(distortionIssues(`${properties}\n  regions { }`)).toEqual([{
      code: 'map-area-distortion',
      path: 'chart.projection',
      message: 'Mercator inflates areas far from the equator. Use an equal-area projection such as conic-equal-area for a choropleth of this country.',
    }])
  })

  const TILES_ADVICE = 'Street tiles set this projection. Use conic-equal-area for a choropleth of this country: the tiles stay.'
  const RELIEF_ADVICE = 'The relief sets this projection. Remove it and use conic-equal-area for a choropleth of this country.'

  it.each([
    ['tiles = "light"', TILES_ADVICE],
    ['relief = true', RELIEF_ADVICE],
    ['tiles = "light" relief = true', RELIEF_ADVICE],
  ])('names the background that sets mercator (%s)', (background, advice) => {
    const [issue] = distortionIssues(`basemap = "gb:CAN-ADM1" ${background}\n  regions { }`)
    expect(issue.message).toBe(`Mercator inflates areas far from the equator. ${advice}`)
  })

  it.each([
    ['the default projection', 'basemap = "gb:CAN-ADM1"'],
    ['a small country', 'basemap = "gb:KEN-ADM1" projection = "mercator"'],
    ['a country framed on a region', `${MERCATOR_CANADA} fit = "Ontario"`],
    ['a country zoomed on a city', `${MERCATOR_CANADA} center = "-79,43" zoom = 8`],
  ])('does not warn for a hosted map with %s', (_, properties) => {
    expect(distortionIssues(`${properties}\n  regions { }`)).toEqual([])
  })

  it('points at the scene that switches to mercator, once', () => {
    const scenes = 'scene "a" { projection = "mercator" }\n  scene "b" { title = "B" }'
    const paths = distortionIssues(`regions { }\n  ${scenes}`).map(issue => issue.path)
    expect(paths).toEqual(['scene[0].projection'])
  })
})

describe('map annotation validation', () => {
  it.each(['FRA', 'France', '2.35,48.85'])('accepts map annotation targets and still rejects unknown annotation keys (%s)', (target) => {
    const validate = (body: string) => validateChart(parse(`chart map {\n  annotation "${target}" { ${body} }\n}`))
    const known = validate('text = "Highest rate" anchorDirection = "NE" showArrow = 1')
    expect([...known.errors, ...known.warnings]).toEqual([])
    const unknown = validate('text = "Highest rate" labelPosition = "NE"')
    expect(unknown.errors.map(({ code }) => code)).toEqual(['unknown-annotation-property'])
  })
})

describe('overlay repeat validation', () => {
  it('accepts repeat = true / false / positive int', () => {
    for (const r of ['true', 'false', '3']) {
      const ast = parse(`chart bar-vertical {\n  overlay "T" { repeat = ${r} }\n  scene "s" {\n    overlay "T" { repeat = ${r} }\n  }\n}`)
      const { errors } = validateChart(ast)
      expect(errors.filter(e => e.code === 'invalid-overlay-repeat')).toHaveLength(0)
    }
  })

  it('rejects repeat = 0, negative, or non-integer on chart and scene overlays', () => {
    for (const r of ['0', '-2', '1.5']) {
      const ast = parse(`chart bar-vertical {\n  overlay "T" { repeat = ${r} }\n  scene "s" {\n    overlay "T" { repeat = ${r} }\n  }\n}`)
      const paths = validateChart(ast).errors.filter(e => e.code === 'invalid-overlay-repeat').map(e => e.path)
      expect(paths).toEqual(['chart.overlay[0].repeat', 'scene[0].overlay[0].repeat'])
    }
  })
})
