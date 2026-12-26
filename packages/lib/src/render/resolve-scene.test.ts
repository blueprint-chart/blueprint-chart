import { describe, it, expect, vi } from 'vitest'
import { resolveScene, resolveScenes, __resetTransformWarnings } from './resolve-scene'
import type { ChartDefinition } from './types'
import { DslNodeType, AnnotationKind, ChartType, SortMode, LabelPosition, GridStyle, Interpolation } from '../enums'
import { convertAnnotations } from '../dsl/converter'
import { astToDefinition } from './ast-to-definition'
import { parse } from '../dsl/parser'
import farmCompass from '../samples/farm-compass.bpc?raw'
import { resolveOverlays } from '../charts/overlays/overlays'
import { parseData } from '../charts/parse-data'

function baseDef(overrides: Partial<ChartDefinition> = {}): ChartDefinition {
  return {
    chartType: ChartType.BarVertical,
    data: { labels: ['a', 'b'], values: [1, 2] },
    colorizes: [],
    highlights: [],
    areaFills: [],
    annotations: [],
    seriesOverrides: [],
    scenes: [],
    ...overrides,
  }
}

describe('resolveScene', () => {
  it('returns base state unchanged when sceneIndex is undefined', () => {
    const def = baseDef({
      highlights: [{ target: 'a' }],
      annotations: [{ kind: AnnotationKind.Point, target: 'a', text: 't' }],
    })
    const state = resolveScene(def, undefined)
    expect(state.chartType).toBe(ChartType.BarVertical)
    expect(state.highlights).toEqual([{ target: 'a' }])
    // No-scene render still assigns anchor-0 keys to top-level annotations.
    expect(state.annotations).toHaveLength(1)
    expect(state.annotations[0].key).toBe('base:0:point')
  })

  it('returns base when sceneIndex is out of range', () => {
    const def = baseDef({ scenes: [] })
    const state = resolveScene(def, 0)
    expect(state.chartType).toBe(ChartType.BarVertical)
  })

  it('applies chartType override from the scene', () => {
    const def = baseDef({
      scenes: [{
        type: DslNodeType.Scene,
        name: null,
        properties: [{ type: DslNodeType.Property, key: 'type', value: ChartType.Line, isPercentage: false }],
        data: null,
        colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [], series: [], transforms: [],
      }],
    })
    const state = resolveScene(def, 0)
    expect(state.chartType).toBe(ChartType.Line)
  })

  it('makes highlights scene-only (not cascading from prior scenes)', () => {
    const def = baseDef({
      highlights: [{ target: 'base' }],
      scenes: [
        {
          type: DslNodeType.Scene, name: null, properties: [], data: null,
          colorizes: [], highlights: [{ type: DslNodeType.Highlight, target: 's0' }],
          areaFills: [], overlays: [], layers: [], annotations: [], series: [], transforms: [],
        },
        {
          type: DslNodeType.Scene, name: null, properties: [], data: null,
          colorizes: [], highlights: [],
          areaFills: [], overlays: [], layers: [], annotations: [], series: [], transforms: [],
        },
      ],
    })
    expect(resolveScene(def, 0).highlights).toEqual([{ target: 's0' }])
    // Scene 1 has no highlights of its own → no highlights (NOT inherited from scene 0)
    expect(resolveScene(def, 1).highlights).toEqual([])
  })

  // Windowing helpers used by the repeat tests below
  function ann(target: string, text: string, repeat?: string | number) {
    return {
      kind: AnnotationKind.Point,
      target,
      properties: [
        { type: DslNodeType.Property, key: 'text', value: text, isPercentage: false },
        ...(repeat === undefined
          ? []
          : [{ type: DslNodeType.Property, key: 'repeat', value: repeat, isPercentage: false }]),
      ],
    }
  }

  function makeScene(annotations: ReturnType<typeof ann>[] = []) {
    return {
      type: DslNodeType.Scene as const,
      name: null,
      properties: [],
      data: null,
      colorizes: [],
      highlights: [],
      areaFills: [],
      overlays: [],
      layers: [],
      annotations,

      series: [],
      transforms: [],
    }
  }

  function makeDef(partial: Partial<ChartDefinition> = {}): ChartDefinition {
    return baseDef(partial)
  }

  it('shows a repeat=false scene annotation only in its own scene', () => {
    const def = makeDef({
      scenes: [
        makeScene([ann('a', 'first')]), // repeat omitted → once
        makeScene([]),
      ],
    })
    expect(resolveScene(def, 0).annotations.map(a => a.text)).toEqual(['first'])
    expect(resolveScene(def, 1).annotations.map(a => a.text)).toEqual([])
  })

  it('shows a repeat=true scene annotation from its scene onward', () => {
    const def = makeDef({
      scenes: [
        makeScene([ann('a', 'persist', 'true')]),
        makeScene([]),
        makeScene([]),
      ],
    })
    expect(resolveScene(def, 0).annotations.map(a => a.text)).toEqual(['persist'])
    expect(resolveScene(def, 2).annotations.map(a => a.text)).toEqual(['persist'])
  })

  it('shows a repeat=N annotation for its own scene plus the next N', () => {
    const def = makeDef({
      scenes: [
        makeScene([]),
        makeScene([ann('a', 'span', 1)]), // repeat=1 → scenes 1 and 2 (own + next 1)
        makeScene([]),
        makeScene([]),
      ],
    })
    expect(resolveScene(def, 0).annotations.map(a => a.text)).toEqual([])
    expect(resolveScene(def, 1).annotations.map(a => a.text)).toEqual(['span'])
    expect(resolveScene(def, 2).annotations.map(a => a.text)).toEqual(['span'])
    expect(resolveScene(def, 3).annotations.map(a => a.text)).toEqual([])
  })

  it('top-level always annotation shows in every scene', () => {
    const def = makeDef({
      annotations: convertAnnotations([ann('top', 'banner', 'true')]),
      scenes: [makeScene([]), makeScene([])],
    })
    expect(resolveScene(def, 1).annotations.map(a => a.text)).toEqual(['banner'])
  })

  it('top-level repeat=false annotation shows only on the base frame, not in scenes', () => {
    // A top-level annotation belongs to the base chart (the first frame).
    // With no repeat it shows only there (sceneIndex == null), never in a scene.
    const def = makeDef({
      annotations: convertAnnotations([ann('top', 'once')]),
      scenes: [makeScene([]), makeScene([])],
    })
    expect(resolveScene(def, undefined).annotations.map(a => a.text)).toEqual(['once'])
    expect(resolveScene(def, 0).annotations.map(a => a.text)).toEqual([])
    expect(resolveScene(def, 1).annotations.map(a => a.text)).toEqual([])
  })

  it('top-level repeat=N carries from the base frame into the next N scenes', () => {
    const def = makeDef({
      annotations: convertAnnotations([ann('top', 'span', 1)]), // base + next 1 scene
      scenes: [makeScene([]), makeScene([])],
    })
    expect(resolveScene(def, undefined).annotations.map(a => a.text)).toEqual(['span'])
    expect(resolveScene(def, 0).annotations.map(a => a.text)).toEqual(['span'])
    expect(resolveScene(def, 1).annotations.map(a => a.text)).toEqual([])
  })

  it('assigns a stable key to a persisting annotation across scenes', () => {
    const def = makeDef({
      scenes: [makeScene([ann('a', 'persist', 'true')]), makeScene([])],
    })
    const k0 = resolveScene(def, 0).annotations[0].key
    const k1 = resolveScene(def, 1).annotations[0].key
    expect(k0).toBeDefined()
    expect(k0).toBe(k1)
  })

  it('clears inherited colorizes when scene supplies new data', () => {
    const def = baseDef({
      colorizes: [{ target: 'a', color: '#f00' }],
      scenes: [{
        type: DslNodeType.Scene, name: null, properties: [],
        data: { type: DslNodeType.Data, entries: [
          { type: DslNodeType.Property, key: 'x', value: '1', isPercentage: false },
        ] },
        colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [], series: [], transforms: [],
      }],
    })
    expect(resolveScene(def, 0).colorizes).toEqual([])
  })

  // S1: scenes that declare data override the resolved data
  it('reparses scene data so labels/values reflect the scene override', () => {
    const def = baseDef({
      data: { labels: ['A', 'B'], values: [1, 2] },
      scenes: [{
        type: DslNodeType.Scene, name: null, properties: [],
        data: { type: DslNodeType.Data, entries: [
          { type: DslNodeType.Property, key: 'A', value: 99, isPercentage: false },
        ] },
        colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [], series: [], transforms: [],
      }],
    })
    const state = resolveScene(def, 0)
    expect(state.data.labels).toEqual(['A'])
    expect(state.data.values).toEqual([99])
  })

  // S2/S9: a `transform sort` directive populates sortMode
  it('applies transform sort to sortMode = total', () => {
    const def = baseDef({
      scenes: [{
        type: DslNodeType.Scene, name: null, properties: [], data: null,
        colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [],
        series: [],
        transforms: [{
          type: DslNodeType.Transform, transformType: 'sort',
          properties: [
            { type: DslNodeType.Property, key: 'column', value: 'value', isPercentage: false },
            { type: DslNodeType.Property, key: 'direction', value: 'descending', isPercentage: false },
          ],
        }],
      }],
    })
    expect(resolveScene(def, 0).sortMode).toBe(SortMode.Total)
  })

  // Frame-property merge tests
  it('merges scene title into returned frame', () => {
    const def = baseDef({
      frame: { title: 'Base', description: 'BaseDesc' },
      scenes: [{
        type: DslNodeType.Scene, name: null, data: null,
        properties: [{ type: DslNodeType.Property, key: 'title', value: 'SceneTitle', isPercentage: false }],
        colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [], series: [], transforms: [],
      }],
    })
    const state = resolveScene(def, 0)
    expect(state.frame?.title).toBe('SceneTitle')
    expect(state.frame?.description).toBe('BaseDesc')
  })

  it('preserves base frame fields not overridden by scene', () => {
    const def = baseDef({
      frame: { title: 'Base', description: 'BaseDesc' },
      scenes: [{
        type: DslNodeType.Scene, name: null, data: null,
        properties: [{ type: DslNodeType.Property, key: 'description', value: 'SceneDesc', isPercentage: false }],
        colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [], series: [], transforms: [],
      }],
    })
    const state = resolveScene(def, 0)
    expect(state.frame?.title).toBe('Base')
    expect(state.frame?.description).toBe('SceneDesc')
  })

  it('does not leak non-frame scene properties into frame', () => {
    const def = baseDef({
      frame: { title: 'Base' },
      scenes: [{
        type: DslNodeType.Scene, name: null, data: null,
        properties: [{ type: DslNodeType.Property, key: 'padding', value: '32px', isPercentage: false }],
        colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [], series: [], transforms: [],
      }],
    })
    const state = resolveScene(def, 0)
    // `padding` is not in the FRAME_PROPERTY_KEYS whitelist; must not appear in frame.
    expect((state.frame as Record<string, unknown> | undefined)?.padding).toBeUndefined()
    expect(state.frame?.title).toBe('Base')
  })

  it('returns base.frame unchanged when no sceneIndex is provided', () => {
    const baseFrame = { title: 'Base' }
    const def = baseDef({ frame: baseFrame, scenes: [] })
    const state = resolveScene(def, undefined)
    expect(state.frame).toBe(baseFrame) // identity: early-return path passes base.frame through
  })

  it('preserves a caller-supplied annotation key on the no-scene path', () => {
    const def = baseDef({
      annotations: [{ kind: AnnotationKind.Point, target: 'a', text: 't', key: 'custom:key' }],
    })
    expect(resolveScene(def, undefined).annotations[0].key).toBe('custom:key')
  })

  it('falls back to base:i:kind when no key is supplied', () => {
    const def = baseDef({
      annotations: [{ kind: AnnotationKind.Point, target: 'a', text: 't' }],
    })
    expect(resolveScene(def, undefined).annotations[0].key).toBe('base:0:point')
  })

  it('reads a scene-level sortMode override into the resolved state', () => {
    const def = baseDef({
      chartType: ChartType.BarGrouped,
      scenes: [{
        type: DslNodeType.Scene, name: null, data: null,
        properties: [{ type: DslNodeType.Property, key: 'sortMode', value: SortMode.Total }],
        colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [],
        series: [], transforms: [],
      }],
    })
    expect(resolveScene(def, 0).sortMode).toBe(SortMode.Total)
  })

  it('warns once per unknown transform type', () => {
    __resetTransformWarnings()
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const defWithUnknown = baseDef({
      scenes: [{
        type: DslNodeType.Scene, name: null, properties: [], data: null,
        colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [],
        series: [],
        transforms: [{ type: DslNodeType.Transform, transformType: 'mystery', properties: [] }],
      }],
    })
    resolveScene(defWithUnknown, 0)
    resolveScene(defWithUnknown, 0)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0][0]).toContain('mystery')
    spy.mockRestore()
  })
})

const LABEL_POSITION_KEYS: string[] = ['verticalLabelPosition', 'horizontalLabelPosition']

describe('resolveScene chart-type option resolution', () => {
  function scene(properties: [string, string][]) {
    return {
      type: DslNodeType.Scene,
      name: null,
      properties: properties.map(([key, value]) => ({
        type: DslNodeType.Property, key, value, isPercentage: false,
      })),
      data: null,
      colorizes: [], highlights: [], areaFills: [], overlays: [], layers: [], annotations: [], series: [], transforms: [],
    }
  }

  it('lets a type-switching scene override the option it inherits', () => {
    const def = baseDef({
      properties: [],
      scenes: [scene([['type', ChartType.Line], ['verticalLabelPosition', LabelPosition.Auto]])],
    })
    expect(resolveScene(def, undefined).options.verticalLabelPosition).toBe(LabelPosition.Off)
    expect(resolveScene(def, 0).options.verticalLabelPosition).toBe(LabelPosition.Auto)
  })

  it('lets a type-switching scene set an option only its own type registers', () => {
    const def = baseDef({
      properties: [],
      scenes: [scene([['type', ChartType.Line], ['interpolation', Interpolation.Linear]])],
    })
    expect(resolveScene(def, 0).options.interpolation).toBe(Interpolation.Linear)
  })

  // The narrow #55 rule: exactly the two label positions come from the scene's
  // own chart type, and nothing else moves. Both halves are asserted here so a
  // later widening of the fix breaks this test.
  it('gives a type-switching scene its own label positions and nothing else', () => {
    const def = baseDef({
      properties: [],
      scenes: [scene([['type', ChartType.Line]])],
    })
    const base = resolveScene(def, undefined).options as Record<string, unknown>
    const options = resolveScene(def, 0).options as Record<string, unknown>

    expect(base.verticalLabelPosition).toBe(LabelPosition.Off)
    expect(options.verticalLabelPosition).toBe(LabelPosition.Auto)
    expect(options.horizontalLabelPosition).toBe(base.horizontalLabelPosition)

    for (const [key, value] of Object.entries(base)) {
      if (LABEL_POSITION_KEYS.includes(key)) {
        continue
      }
      expect({ key, value: options[key] }).toEqual({ key, value })
    }
  })

  // Reveal-only: the rule may only turn labels on. Both directions are asserted
  // here so restoring the symmetric rule breaks this test.
  it('adopts a visible scene label position but never an off one', () => {
    const toLine = baseDef({
      chartType: ChartType.BarVertical,
      properties: [],
      scenes: [scene([['type', ChartType.Line]])],
    })
    expect(resolveScene(toLine, undefined).options.verticalLabelPosition).toBe(LabelPosition.Off)
    expect(resolveScene(toLine, 0).options.verticalLabelPosition).toBe(LabelPosition.Auto)

    const toBar = baseDef({
      chartType: ChartType.Line,
      properties: [],
      scenes: [scene([['type', ChartType.BarVertical]])],
    })
    expect(resolveScene(toBar, undefined).options.verticalLabelPosition).toBe(LabelPosition.Auto)
    expect(resolveScene(toBar, 0).options.verticalLabelPosition).toBe(LabelPosition.Auto)
  })

  it('keeps an explicit base label position across a type switch', () => {
    const def = baseDef({
      properties: [{ type: DslNodeType.Property, key: 'verticalLabelPosition', value: LabelPosition.Off, isPercentage: false }],
      scenes: [scene([['type', ChartType.Line]])],
    })
    expect(resolveScene(def, 0).options.verticalLabelPosition).toBe(LabelPosition.Off)
  })

  it('lets a scene override the base type default without a type switch', () => {
    const def = baseDef({
      properties: [],
      scenes: [scene([['verticalLabelPosition', LabelPosition.Auto]])],
    })
    expect(resolveScene(def, 0).options.verticalLabelPosition).toBe(LabelPosition.Auto)
  })

  it('keeps an explicit base property that the scene chart type also registers', () => {
    const def = baseDef({
      properties: [{ type: DslNodeType.Property, key: 'verticalGridStyle', value: GridStyle.Dotted, isPercentage: false }],
      scenes: [scene([['type', ChartType.Line]])],
    })
    expect(resolveScene(def, 0).options.verticalGridStyle).toBe(GridStyle.Dotted)
  })

  // #55 is deliberately NOT fixed by adopting the scene type's registry
  // defaults: that restyles a scene that asked for nothing. This pins the
  // inherited option set of every farm-compass scene, five of which set a
  // chart type and four of which change it.
  it('does not restyle a farm-compass scene that sets no chart-type option', () => {
    const def = astToDefinition(parse(farmCompass))
    const baseOptions = resolveScene(def, undefined).options as Record<string, unknown>
    expect(def.scenes!.filter(s => s.properties.some(p => p.key === 'type'))).toHaveLength(5)

    def.scenes!.forEach((_, i) => {
      const explicit = new Set(def.scenes!.slice(0, i + 1).flatMap(s => s.properties.map(p => p.key)))
      const options = resolveScene(def, i).options as Record<string, unknown>
      for (const [key, value] of Object.entries(baseOptions)) {
        if (!explicit.has(key)) {
          expect({ scene: i, key, value: options[key] }).toEqual({ scene: i, key, value })
        }
      }
    })
  })
})

describe('resolveScene overlays', () => {
  const head = 'chart bar-vertical {\n  overlay "A" {}\n'

  function build(body: string) {
    const ast = parse(head + body + '}')
    return astToDefinition(ast)
  }

  it('shows a chart overlay with no repeat only on the base frame', () => {
    const def = build('  scene "S" {\n  }\n')
    expect(resolveScene(def, undefined).overlays).toEqual([{ columns: ['A'] }])
    expect(resolveScene(def, 0).overlays).toEqual([{ columns: ['A'], hidden: true }])
  })

  it('keeps a hidden claim next to a scene overlay that redeclares its column', () => {
    const def = build('  scene "S" {\n    overlay "A" {\n      title = "Scene"\n    }\n  }\n')
    expect(resolveScene(def, 0).overlays).toEqual([{ columns: ['A'], hidden: true }, { columns: ['A'], title: 'Scene' }])
  })

  it('keeps the key of a scene overlay sharing its column once the chart overlay stops repeating', () => {
    const ast = parse('chart bar-vertical {\n  overlay "A" {\n    repeat = 1\n  }\n  scene "S1" {\n    overlay "A" {\n      title = "Scene"\n      repeat = 1\n    }\n  }\n  scene "S2" {\n  }\n}')
    const def = astToDefinition(ast)
    const data = parseData('series = "V","A"\n"x" = 1,2')
    const keyAt = (index: number) => resolveOverlays(data, resolveScene(def, index).overlays).overlays.find(overlay => overlay.title === 'Scene')?.key
    expect(keyAt(1)).toBe(keyAt(0))
  })

  it('claims a later scene overlay column, hidden, in earlier scenes', () => {
    const def = build('  scene "S1" {\n  }\n  scene "S2" {\n    overlay "B" {}\n  }\n')
    expect(resolveScene(def, 0).overlays).toEqual([{ columns: ['A'], hidden: true }, { columns: ['B'], hidden: true }])
  })

  it('carries a chart overlay into the next N scenes with repeat = N', () => {
    const ast = parse('chart bar-vertical {\n  overlay "A" {\n    repeat = 2\n  }\n  scene "S1" {\n  }\n  scene "S2" {\n  }\n  scene "S3" {\n  }\n}')
    const def = astToDefinition(ast)
    const seen = [0, 1, 2].map(i => resolveScene(def, i).overlays.map(o => o.columns[0]))
    expect(seen).toEqual([['A'], ['A'], ['A']])
    expect(resolveScene(def, 2).overlays[0].hidden).toBe(true)
  })

  it('shows a chart overlay in every scene with repeat = true', () => {
    const ast = parse('chart bar-vertical {\n  overlay "A" {\n    repeat = true\n  }\n  scene "S1" {\n  }\n  scene "S2" {\n  }\n}')
    const def = astToDefinition(ast)
    expect(resolveScene(def, 1).overlays.map(o => o.columns[0])).toEqual(['A'])
  })

  it('shows a scene overlay with no repeat only in its own scene', () => {
    const def = build('  scene "S1" {\n    overlay "B" {}\n  }\n  scene "S2" {\n  }\n')
    expect(resolveScene(def, 0).overlays.map(o => o.columns[0])).toEqual(['A', 'B'])
    expect(resolveScene(def, 1).overlays).toEqual([{ columns: ['A'], hidden: true }, { columns: ['B'], hidden: true }])
  })

  it('keeps a repeating chart overlay next to a scene overlay', () => {
    const ast = parse('chart bar-vertical {\n  overlay "A" {\n    repeat = true\n  }\n  scene "S" {\n    overlay "B" {}\n  }\n}')
    const def = astToDefinition(ast)
    expect(resolveScene(def, 0).overlays.map(o => o.columns[0])).toEqual(['A', 'B'])
  })
})

describe('resolveScene layers', () => {
  function build(body: string) {
    const ast = parse(`chart map {\n${body}\n}`)
    return astToDefinition(ast)
  }

  it('merges a scene layer into the base layer of the same kind and target', () => {
    const def = build('regions { value = "A" palette = "Blues" }\nscene { regions { value = "B" } }')
    expect(resolveScene(def, 0).layers).toEqual([{ kind: 'regions', props: { value: 'B', palette: 'Blues' } }])
    expect(resolveScene(def, undefined).layers[0].props.value).toBe('A')
  })

  it('appends a scene layer that has no base match, and scenes accumulate', () => {
    const def = build('marker "W" { at = "0,0" }\nscene { marker "X" { at = "1,1" } }\nscene { marker "Y" { at = "2,2" } }')
    const targetsAt = (index: number) => resolveScene(def, index).layers.map(layer => layer.target)
    expect(targetsAt(0)).toEqual(['W', 'X'])
    expect(targetsAt(1)).toEqual(['W', 'X', 'Y'])
  })

  it('scene view properties and layer overrides accumulate across scenes', () => {
    const def = build('regions { value = "A" }\nscene { zoom = 4\nregions { value = "B" } }\nscene { tilt = 45\nregions { palette = "Reds" } }')
    const { options, layers } = resolveScene(def, 1)
    expect(options).toMatchObject({ zoom: '4', tilt: '45' })
    expect(layers).toEqual([{ kind: 'regions', props: { value: 'B', palette: 'Reds' } }])
    expect(resolveScene(def, 0).options).toMatchObject({ zoom: '4', tilt: '0' })
  })

  it('pairs repeated layers of one kind in order instead of collapsing them', () => {
    const def = build('area { fill = "a" }\narea { fill = "b" }\nscene { area { label = "1" }\narea { label = "2" }\narea { label = "3" } }')
    expect(resolveScene(def, 0).layers.map(layer => layer.props)).toEqual([
      { fill: 'a', label: '1' },
      { fill: 'b', label: '2' },
      { label: '3' },
    ])
  })

  it('resolves no layers when the chart has none', () => {
    expect(resolveScene(baseDef(), undefined).layers).toEqual([])
  })

  it('resolves the same layers in one pass as scene by scene', () => {
    const def = build('regions { value = "A" }\nscene { regions { value = "B" } }\nscene { regions { palette = "Reds" } }')
    const all = resolveScenes(def)
    expect(all.map(state => state.layers)).toEqual([
      [{ kind: 'regions', props: { value: 'B' } }],
      [{ kind: 'regions', props: { value: 'B', palette: 'Reds' } }],
    ])
    expect(def.layers).toEqual([{ kind: 'regions', props: { value: 'A' } }])
  })
})

describe('resolveScenes', () => {
  it('matches resolveScene for every scene', () => {
    const ast = parse(farmCompass)
    const def = astToDefinition(ast)
    const all = resolveScenes(def)
    expect(all).toHaveLength(def.scenes!.length)
    all.forEach((state, i) => {
      expect(state).toEqual(resolveScene(def, i))
    })
  })
})
