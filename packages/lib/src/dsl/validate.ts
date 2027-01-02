import type { ChartNode, DataNode, SceneNode, PropertyNode, AnnotationNode, LayerNode, OverlayNode, SeriesNode, TransformNode } from './types'
import type { ChartOptionDef, ChartOptions, LayerConfig, OverlayConfig } from '../charts/types'
import { getChartOptions, listCharts } from '../charts/registry'
import { listThemes } from '../charts/themes'
import { ChartOptionType, ChartType, DotStyle, ScaleType, AnnotationKind, ANNOTATION_KIND_KEYWORD } from '../enums'
import { nearest } from './suggest'
import { LAYER_KEY_SPECS, LAYER_KEYS, LAYERS_NEEDING_TARGET, type LayerKeySpec, type LayerKind } from './layer-keys'
import { listParts, LON_LAT_RULE, rangeRule, type ValueRule } from './value-rules'
import { convertLayers, convertOverlays, dataEntriesToString, propertyMap } from './converter'
import { parseData } from '../charts/parse-data'
import { scatterIssues } from '../charts/types/scatter/issues'
import { overlayIssues } from '../charts/overlays/overlays'
import { astToDefinition } from '../render/ast-to-definition'
import { mergeLayers, resolveScene, resolveScenes, sceneOverlays } from '../render/resolve-scene'
import type { ResolvedChartState } from '../render/types'
import { dotPlotIssues } from '../charts/types/dot-plot/issues'
import { geometryName, hostedCountry, peekMapBasemap } from '../charts/types/map/basemaps'
import { columnValues } from '../charts/types/map/columns'
import { DEFAULT_BASEMAP, layersOf, readMapConfig, TILT_RANGE, ZOOM_RANGE } from '../charts/types/map/config'
import { UNEVEN_IN_MERCATOR } from '../charts/types/map/distortion'
import { withoutLeftOff } from '../charts/types/map/left-off'
import { findRegion } from '../charts/types/map/match'
import { TRANSFORM_TYPES } from '../transforms'
import { SCENE_DURATION_MIN, SCENE_DURATION_MAX } from '../runtime/playback'

/**
 * A single validation finding. `code` is a stable machine-readable identifier,
 * `path` locates the offending node (dotted, scene-prefixed where relevant),
 * `message` is human-readable, and `suggestion` is an optional nearest-match
 * hint ("did you mean …"). `line` is the source line of the property at fault,
 * counted from 1, when there is one and the AST comes from `parse`.
 */
export interface ValidationIssue {
  code: string
  path: string
  message: string
  suggestion?: string
  line?: number
}

export interface ValidationResult {
  valid: boolean
  errors: ValidationIssue[]
  warnings: ValidationIssue[]
}

/**
 * Property keys that are read by the frame/render/layout code rather than by a
 * chart-type option def, so they are always allowed on a chart (and on scenes).
 * Built by grepping the property reads in src/render and src/charts/frame:
 *   - frame (ast-to-definition buildFrame): title, description, altText, byline, note,
 *     source, sourceUrl, padding, transparentBackground, getTheData
 *   - chart-level render fields (ast-to-definition): type, sort, sortMode, theme
 *   - layout-constraints: heightMode, aspectRatio, fixedHeight
 *   - editor layout/player fields (written by useDslOutput, read back by
 *     useDslSync): sizing, fixedWidth, maxWidth, player, playerPosition, autoplay,
 *     sceneDuration, loop
 */
const FRAME_KEYS = new Set<string>([
  'title',
  'description',
  'altText',
  'byline',
  'note',
  'source',
  'sourceUrl',
  'padding',
  'transparentBackground',
  'getTheData',
  'type',
  'sort',
  'sortMode',
  'theme',
  'heightMode',
  'aspectRatio',
  'fixedHeight',
  'sizing',
  'fixedWidth',
  'maxWidth',
  'player',
  'playerPosition',
  'autoplay',
  'sceneDuration',
  'loop',
])

const CHART_ONLY_KEYS = new Set<string>(['autoplay', 'sceneDuration', 'loop'])

/**
 * Frame keys that only accept a fixed set of values. Theme names come from the
 * theme registry: a name with no stylesheet renders unstyled. The player values
 * are the ones the editor's ChartLayout accepts and useDslSync reads back;
 * anything else is silently dropped there.
 */
const FRAME_CHOICES = new Map<string, string[]>([
  ['theme', listThemes().map(t => t.name)],
  ['player', ['buttons', 'progress-bar', 'dot-stepper', 'minimal-arrows', 'none']],
  ['playerPosition', ['left', 'center', 'right']],
  ['autoplay', ['true', 'false']],
  ['loop', ['true', 'false']],
])

/**
 * Keys whose value is a length in pixels. A negative one never means what it
 * says: renderLineSymbols and renderTargetCircle fall back to the default
 * radius, and applyLayoutConstraints emits a `height: -400px` the browser drops.
 */
const NON_NEGATIVE_KEYS = new Set<string>([
  'lineSymbolSize',
  'circleSize',
  'fixedHeight',
  'fixedWidth',
  'maxWidth',
])

/**
 * Known transform types: the set the pipeline executes, so the validator cannot
 * report a step the renderer honours (see transforms/index.ts).
 */
const KNOWN_TRANSFORM_TYPES = TRANSFORM_TYPES

/**
 * Per-kind allowlists for annotation body property keys, derived from the keys
 * convertAnnotations() in converter.ts actually reads for each kind. Anything
 * not listed is silently ignored by the converter, so we flag it. This is what
 * catches the `fromX`/`toX`-on-a-range bug.
 */
export const POINT_ANNOTATION_KEYS = new Set<string>([
  'text',
  'repeat',
  'textColor',
  'maxWidth',
  'textOutline',
  'showLine',
  'anchorDirection',
  'textOffsetX',
  'textOffsetY',
  'lineStyle',
  'lineWeight',
  'showArrow',
  'lineTargetDistance',
  'showCircle',
  'circleSize',
  'circleStyle',
  'circleColor',
])
/**
 * Series override body property keys, derived from the keys
 * convertSeriesOverrides() in converter.ts actually reads. Anything not listed
 * never reaches SeriesOverride, so the renderer cannot honour it.
 */
export const SERIES_OVERRIDE_KEYS = new Set<string>([
  'color',
  'lineWidth',
  'dash',
  'interpolation',
  'labelMode',
  'labelText',
  'valueLabels',
  'lineSymbols',
  'hidden',
  'connectGaps',
  'symbolShape',
  'symbolShowOn',
  'symbolStyle',
  'symbolSize',
  'symbolOpacity',
])

/**
 * Series keys that carry the same enumeration as a differently-named
 * chart-level option, so their values can be checked against that option's
 * choices. Keys spelled the same on both sides need no entry.
 */
const SERIES_KEY_OPTION = new Map<string, string>([
  ['symbolShape', 'lineSymbolShape'],
  ['symbolShowOn', 'lineSymbolShowOn'],
  ['symbolStyle', 'lineSymbolStyle'],
])

export const RANGE_ANNOTATION_KEYS = new Set<string>([
  'start',
  'end',
  'repeat',
  'orientation',
  'startAnchor',
  'endAnchor',
  'bgColor',
  'bgOpacity',
  'direction',
  'text',
  'textColor',
])
export const FREE_ANNOTATION_KEYS = new Set<string>([
  'text',
  'x',
  'y',
  'repeat',
  'textColor',
  'maxWidth',
  'textOutline',
])

function findDef(defs: ChartOptionDef[], key: string): ChartOptionDef | undefined {
  return defs.find(d => d.key === key)
}

/** The last property of a key wins, as in propertyMap(). */
function propertyLine(properties: PropertyNode[], key: string | undefined): number | undefined {
  const matches = properties.filter(prop => prop.key === key)
  return matches.at(-1)?.line
}

/** What authors write for `false`, too far from it for a nearest match. */
const NO_WORDS = ['no', '0', 'off']

function nearestChoice(value: string, allowed: readonly string[]): string | undefined {
  const meansFalse = allowed.includes('false') && NO_WORDS.includes(value.toLowerCase())
  return meansFalse ? 'false' : nearest(value, allowed.filter(v => v !== ''))
}

function pushInvalidChoice(
  { key, value, line }: PropertyNode,
  allowed: readonly string[],
  path: string,
  errors: ValidationIssue[],
  label = key,
  code = 'invalid-choice',
): void {
  errors.push({
    code,
    path,
    message: `${label} must be one of: ${allowed.map(v => `"${v}"`).join(', ')}; got "${value}".`,
    suggestion: nearestChoice(String(value), allowed),
    line,
  })
}

/** Reject a negative length on the keys that cannot carry one. */
function validateNonNegative(prop: PropertyNode, path: string, errors: ValidationIssue[]): void {
  if (!NON_NEGATIVE_KEYS.has(prop.key)) {
    return
  }
  const num = parseFloat(String(prop.value))
  if (Number.isFinite(num) && num < 0) {
    errors.push({
      code: 'invalid-number',
      path,
      message: `${prop.key} must not be negative; got "${prop.value}".`,
      line: prop.line,
    })
  }
}

function validateSceneDuration(prop: PropertyNode, path: string, errors: ValidationIssue[]): void {
  if (prop.key !== 'sceneDuration') {
    return
  }
  const value = prop.value
  const isNumber = typeof value === 'number'
  const inRange = isNumber && value >= SCENE_DURATION_MIN && value <= SCENE_DURATION_MAX
  if (inRange) {
    return
  }
  errors.push({
    code: 'invalid-number',
    path,
    message: `sceneDuration must be a number of seconds from ${SCENE_DURATION_MIN} to ${SCENE_DURATION_MAX}; got "${value}".`,
    line: prop.line,
  })
}

/** The renderer ignores a view value it cannot use, which silently shows another part of the map. */
const MAP_VIEW_RULES = new Map<string, ValueRule>([
  ['center', LON_LAT_RULE],
  ['zoom', rangeRule('invalid-zoom', ZOOM_RANGE)],
  ['tilt', rangeRule('invalid-tilt', TILT_RANGE)],
])

/** Map layers drawn one by one, each under its own name. */
const MAP_MARK_KINDS = new Set(['marker', 'area', 'path'])

function validateMapView(chartType: string, prop: PropertyNode, path: string, errors: ValidationIssue[]): void {
  const rule = MAP_VIEW_RULES.get(prop.key)
  if (chartType === ChartType.Map && rule) {
    validateRule(rule, prop, path, errors)
  }
}

function validateRule(rule: ValueRule, prop: PropertyNode, path: string, errors: ValidationIssue[], label = prop.key): void {
  const isUnset = String(prop.value).trim() === ''
  if (isUnset || rule.accepts(prop.value)) {
    return
  }
  errors.push({
    code: rule.code,
    path,
    message: `${label} must be ${rule.expected}; got "${prop.value}".`,
    suggestion: rule.suggest?.(prop.value),
    line: prop.line,
  })
}

/**
 * Validate a single property against a chart-type option def: boolean values
 * and choice membership. Pushes onto `errors`.
 */
function validateOptionValue(
  def: ChartOptionDef,
  prop: PropertyNode,
  path: string,
  errors: ValidationIssue[],
): void {
  const raw = prop.value
  const str = String(raw).toLowerCase()

  if (def.type === ChartOptionType.Boolean) {
    // Preserve the converter's special case: valueLabels also accepts percent.
    if (def.key === 'valueLabels' && str === 'percent') {
      return
    }
    // PropertyNode.value is string | number; real booleans (from callers that
    // pre-coerce) and the string spellings are both accepted.
    if (raw as unknown === true || raw as unknown === false || str === 'true' || str === 'false') {
      return
    }
    errors.push({
      code: 'invalid-boolean',
      path,
      message: `${def.key} expects true or false, got "${raw}".`,
      suggestion: NO_WORDS.includes(str) ? 'false' : 'true',
      line: prop.line,
    })
    return
  }

  if (def.choices && def.choices.length > 0) {
    const allowed = def.choices.map(c => c.value)
    if (allowed.includes(String(raw))) {
      return
    }
    // Empty-string choice means "unset" is valid; an explicitly empty value is fine.
    if (String(raw) === '' && allowed.includes('')) {
      return
    }
    pushInvalidChoice(prop, allowed, path, errors)
  }
}

/**
 * Validate property keys + values for a chart or scene against the effective
 * chart type's option defs and the FRAME_KEYS allowlist.
 */
function validateProperties(
  chartType: string,
  properties: PropertyNode[],
  basePath: string,
  errors: ValidationIssue[],
): void {
  const defs = getChartOptions(chartType)
  const knownKeys = new Set<string>([...defs.map(d => d.key), ...FRAME_KEYS])

  for (const prop of properties) {
    const path = `${basePath}.${prop.key}`
    validateNonNegative(prop, path, errors)
    validateSceneDuration(prop, path, errors)
    validateMapView(chartType, prop, path, errors)
    const frameChoices = FRAME_CHOICES.get(prop.key)
    // An empty value means "unset" here too: the frame drops an empty theme and
    // the editor ignores an empty player, exactly as if the key were absent.
    if (frameChoices && String(prop.value) !== '' && !frameChoices.includes(String(prop.value))) {
      pushInvalidChoice(prop, frameChoices, path, errors)
    }
    if (FRAME_KEYS.has(prop.key)) {
      continue
    }
    const def = findDef(defs, prop.key)
    if (!def) {
      errors.push({
        code: 'unknown-property',
        path,
        message: `Unknown property "${prop.key}" for chart type "${chartType}".`,
        suggestion: nearest(prop.key, knownKeys),
        line: prop.line,
      })
      continue
    }
    validateOptionValue(def, prop, path, errors)
  }
}

function annotationKeysFor(kind: AnnotationKind): Set<string> {
  if (kind === AnnotationKind.Range) {
    return RANGE_ANNOTATION_KEYS
  }
  if (kind === AnnotationKind.Free) {
    return FREE_ANNOTATION_KEYS
  }
  return POINT_ANNOTATION_KEYS
}

function annotationLabel(kind: AnnotationKind): string {
  return ANNOTATION_KIND_KEYWORD[kind]
}

/** Validate annotation/range/note body keys against the converter's allowlists. */
function validateAnnotations(
  annotations: AnnotationNode[],
  basePath: string,
  errors: ValidationIssue[],
): void {
  annotations.forEach((a, i) => {
    const kind = a.kind ?? AnnotationKind.Point
    const allowed = annotationKeysFor(kind)
    const label = annotationLabel(kind)
    for (const prop of a.properties) {
      const path = `${basePath}.${label}[${i}].${prop.key}`
      validateNonNegative(prop, path, errors)
      if (allowed.has(prop.key)) {
        continue
      }
      errors.push({
        code: 'unknown-annotation-property',
        path,
        message: `Unknown ${label} property "${prop.key}"; it will be silently ignored.`,
        suggestion: nearest(prop.key, allowed),
        line: prop.line,
      })
    }
    validateRepeat(a.properties, 'invalid-annotation-repeat', `${basePath}.${label}[${i}].repeat`, errors)
  })
}

function validateRepeat(properties: PropertyNode[], code: string, path: string, errors: ValidationIssue[]): void {
  const repeatRaw = propertyMap(properties).get('repeat')
  if (repeatRaw === undefined) {
    return
  }
  const repeatWord = String(repeatRaw).toLowerCase()
  const ok = repeatWord === 'true' || repeatWord === 'false'
    || (typeof repeatRaw === 'number' && Number.isInteger(repeatRaw) && repeatRaw >= 1)
  if (!ok) {
    errors.push({
      code,
      message: `repeat must be false, true, or a positive integer (got ${String(repeatRaw)})`,
      path,
      line: propertyLine(properties, 'repeat'),
    })
  }
}

function validateOverlayRepeats(overlays: OverlayNode[], basePath: string, errors: ValidationIssue[]): void {
  overlays.forEach((overlay, i) => {
    validateRepeat(overlay.properties, 'invalid-overlay-repeat', `${basePath}.overlay[${i}].repeat`, errors)
  })
}

function validateLayers(chartType: string, layers: LayerNode[], basePath: string, errors: ValidationIssue[]): void {
  const counts = new Map<string, number>()
  for (const layer of layers) {
    const kind = layer.kind as LayerKind
    const position = counts.get(kind) ?? 0
    counts.set(kind, position + 1)
    const path = `${basePath}.${kind}[${position}]`
    if (chartType !== ChartType.Map) {
      errors.push({
        code: 'layer-not-supported',
        path,
        message: `${kind} is a map layer, so it has no effect on chart type "${chartType}".`,
      })
      continue
    }
    if (LAYERS_NEEDING_TARGET.has(kind) && !layer.target) {
      errors.push({
        code: 'layer-needs-target',
        path,
        message: `${kind} needs a quoted name, e.g. ${kind} "name" { ... }.`,
      })
    }
    validateLayerKeys(kind, layer.properties, path, errors)
    validateLayerValues(kind, layer.properties, path, errors)
  }
}

function validateLayerValues(kind: LayerKind, properties: PropertyNode[], basePath: string, errors: ValidationIssue[]): void {
  for (const prop of properties) {
    const path = `${basePath}.${prop.key}`
    const label = `${kind} ${prop.key}`
    const spec: LayerKeySpec | undefined = LAYER_KEY_SPECS[kind][prop.key]
    if (spec?.rule) {
      validateRule(spec.rule, prop, path, errors, label)
    }
    if (spec?.choices) {
      validateLayerChoice(prop, spec.choices, path, errors, label, spec.code)
    }
  }
}

function validateLayerChoice(prop: PropertyNode, choices: readonly string[], path: string, errors: ValidationIssue[], label: string, code?: string): void {
  const value = String(prop.value)
  const isUnset = value.trim() === ''
  if (!isUnset && !choices.includes(value)) {
    pushInvalidChoice(prop, choices, path, errors, label, code)
  }
}

function validateLayerKeys(kind: LayerKind, properties: PropertyNode[], basePath: string, errors: ValidationIssue[]): void {
  const allowed = LAYER_KEYS[kind]
  for (const prop of properties) {
    if (allowed.has(prop.key)) {
      continue
    }
    errors.push({
      code: 'unknown-layer-key',
      path: `${basePath}.${prop.key}`,
      message: `Unknown ${kind} property "${prop.key}"; it will be silently ignored.`,
      suggestion: nearest(prop.key, allowed),
      line: prop.line,
    })
  }
}

/**
 * Validate series override body keys against the converter's allowlist, and
 * their values against the chart-type option def that shares the enumeration.
 */
function validateSeriesOverrides(
  chartType: string,
  series: SeriesNode[],
  basePath: string,
  errors: ValidationIssue[],
): void {
  const defs = getChartOptions(chartType)
  series.forEach((s, i) => {
    for (const prop of s.properties) {
      const path = `${basePath}.series[${i}].${prop.key}`
      if (!SERIES_OVERRIDE_KEYS.has(prop.key)) {
        errors.push({
          code: 'unknown-series-property',
          path,
          message: `Unknown series property "${prop.key}"; it will be silently ignored.`,
          suggestion: nearest(prop.key, SERIES_OVERRIDE_KEYS),
          line: prop.line,
        })
        continue
      }
      const def = findDef(defs, SERIES_KEY_OPTION.get(prop.key) ?? prop.key)
      const allowed = def?.choices?.map(c => c.value)
      if (allowed?.length && !allowed.includes(String(prop.value))) {
        pushInvalidChoice(prop, allowed, path, errors)
      }
    }
  })
}

/** Validate transform types against the known set. */
function validateTransforms(
  transforms: TransformNode[],
  basePath: string,
  errors: ValidationIssue[],
): void {
  transforms.forEach((t, i) => {
    if (KNOWN_TRANSFORM_TYPES.has(t.transformType)) {
      return
    }
    errors.push({
      code: 'unknown-transform',
      path: `${basePath}.transform[${i}]`,
      message: `Unknown transform type "${t.transformType}". Known types: ${[...KNOWN_TRANSFORM_TYPES].map(v => `"${v}"`).join(', ')}.`,
      suggestion: nearest(t.transformType, KNOWN_TRANSFORM_TYPES),
    })
  })
}

/**
 * Category and series names a highlight or colorize target can resolve to.
 * Scene data is folded in because a chart-level target applies to every scene,
 * so a name that only exists in one scene is still resolved.
 */
function targetUniverse(ast: ChartNode): Set<string> {
  const names = new Set<string>()
  for (const block of [ast.data, ...ast.scenes.map(s => s.data)]) {
    for (const entry of block?.entries ?? []) {
      if (entry.key === 'series' && !entry.quotedKey) {
        for (const v of entry.values ?? [entry.value]) {
          names.add(String(v))
        }
        continue
      }
      names.add(entry.key)
      for (const v of entry.values ?? [entry.value]) {
        if (typeof v === 'string') {
          names.add(v)
        }
      }
    }
  }
  return names
}

/** Markers, areas and paths answer to a highlight, but take their color from their own block. */
function mapMarkNames(ast: ChartNode): string[] {
  const layers = [ast, ...ast.scenes].flatMap(block => block.layers)
  const marks = layers.filter(({ kind }) => MAP_MARK_KINDS.has(kind))
  const names = marks.map(({ target, properties }) => propertyMap(properties).get('geometry') ?? target)
  return names.filter(name => name !== null).map(String)
}

/** The regions that areas name, which a highlight may spell another way. */
function areaRegionNames(ast: ChartNode): string[] {
  const layers = [ast, ...ast.scenes].flatMap(block => block.layers)
  const areas = layers.filter(({ kind, properties }) => kind === 'area' && !propertyMap(properties).has('geometry'))
  return areas.map(({ target }) => target).filter(target => target !== null)
}

/** Until the basemap is loaded, any target may be another name of an area. */
function mayHighlightArea(ast: ChartNode, target: string): boolean {
  const names = areaRegionNames(ast)
  if (ast.chartType !== ChartType.Map || names.length === 0) {
    return false
  }
  const definition = astToDefinition(ast)
  const { options, layers } = resolveScene(definition, undefined)
  const config = readMapConfig({ ...options, layers } as ChartOptions)
  const basemap = peekMapBasemap(config)
  if (basemap.status !== 'ready') {
    return true
  }
  const { features } = basemap.value
  const region = findRegion(target, features)
  return region !== undefined && names.some(name => findRegion(name, features) === region)
}

/**
 * Warn on a highlight or colorize naming something the data does not contain:
 * the renderer resolves the target against category and series names, so a
 * renamed category leaves the directive with nothing to act on.
 */
function validateTargets(ast: ChartNode, warnings: ValidationIssue[]): void {
  const names = targetUniverse(ast)
  if (names.size === 0) {
    return
  }
  const highlightNames = new Set([...names, ...mapMarkNames(ast)])
  const blocks: Array<{ basePath: string, keyword: string, nodes: { target: string }[], known: Set<string> }> = [
    { basePath: 'chart', keyword: 'highlight', nodes: ast.highlights, known: highlightNames },
    { basePath: 'chart', keyword: 'colorize', nodes: ast.colorizes, known: names },
    ...ast.scenes.flatMap((s, i) => [
      { basePath: `scene[${i}]`, keyword: 'highlight', nodes: s.highlights, known: highlightNames },
      { basePath: `scene[${i}]`, keyword: 'colorize', nodes: s.colorizes, known: names },
    ]),
  ]
  for (const { basePath, keyword, nodes, known } of blocks) {
    nodes.forEach((node, i) => {
      if (known.has(node.target) || (keyword === 'highlight' && mayHighlightArea(ast, node.target))) {
        return
      }
      warnings.push({
        code: 'unresolved-target',
        path: `${basePath}.${keyword}[${i}]`,
        message: `${keyword} "${node.target}" matches no category or series; it has no effect.`,
        suggestion: nearest(node.target, known),
      })
    })
  }
}

/**
 * Validate a chart AST for value-level semantic problems that the renderer
 * would otherwise swallow with silent fallbacks (devex-review finding 6).
 *
 * Returns errors (things that change or drop the user's intent) and warnings
 * (currently none; reserved for softer signals). `valid` is true iff there are
 * no errors.
 */
export function validateChart(ast: ChartNode): ValidationResult {
  const errors: ValidationIssue[] = []
  const warnings: ValidationIssue[] = []

  // 1. Chart type.
  const charts = listCharts()
  const typeKnown = charts.includes(ast.chartType)
  if (!typeKnown) {
    errors.push({
      code: 'unknown-chart-type',
      path: 'chartType',
      message: `Unknown chart type "${ast.chartType}".`,
      suggestion: nearest(ast.chartType, charts),
    })
  }

  // Only validate properties/options against defs when the type is known,
  // otherwise getChartOptions returns [] and every property looks unknown.
  if (typeKnown) {
    validateProperties(ast.chartType, ast.properties, 'chart', errors)
  }

  // 5. Transforms (chart level).
  validateTransforms(ast.transforms, 'chart', errors)

  // 6. Annotation body keys (chart level).
  validateAnnotations(ast.annotations, 'chart', errors)
  validateOverlayRepeats(ast.overlays, 'chart', errors)
  validateLayers(ast.chartType, ast.layers, 'chart', errors)

  // 6b. Series override body keys (chart level).
  if (typeKnown) {
    validateSeriesOverrides(ast.chartType, ast.series, 'chart', errors)
  }

  // 7. Data presence (chart level, unless scenes carry their own data).
  const hasChartData = !!ast.data && ast.data.entries.length > 0
  const anySceneData = ast.scenes.some(s => !!s.data && s.data.entries.length > 0)
  const needsData = ast.chartType !== ChartType.Map
  if (needsData && !hasChartData && !anySceneData) {
    errors.push({
      code: 'missing-data',
      path: 'data',
      message: ast.data && ast.data.entries.length === 0
        ? 'Data block is empty.'
        : 'Chart has no data.',
    })
  }

  // 8. Series meta-row pitfalls (soft signals — the parse is legal either way).
  if (ast.data) {
    validateSeriesMetaRow(ast.data.entries, warnings)
  }

  // 9. Rows sharing a category label (soft signal — every row still renders).
  if (ast.data) {
    validateDuplicateDataKeys(ast.data.entries, warnings)
  }

  // 10. Highlight / colorize targets that resolve to nothing (soft signal).
  validateTargets(ast, warnings)

  if (ast.chartType === ChartType.Scatter) {
    validateScatterData(ast.data, ast.properties, 'chart', 'data', errors, warnings)
  }
  if (ast.chartType === ChartType.DotPlot) {
    validateDotPlotData(ast.data, ast.properties, 'chart', 'data', warnings)
  }

  // Scenes: each scene's effective chart type is its `type` override or the
  // chart's type (mirrors extractSceneOverrides).
  ast.scenes.forEach((scene, i) => {
    validateScene(scene, ast.chartType, i, errors)
    const sceneType = scene.properties.find(p => p.key === 'type')?.value ?? ast.chartType
    if (sceneType === ChartType.Scatter) {
      validateScatterData(scene.data, [...ast.properties, ...scene.properties], `scene[${i}]`, `scene[${i}].data`, errors, warnings)
    }
    if (sceneType === ChartType.DotPlot) {
      validateDotPlotData(scene.data, [...ast.properties, ...scene.properties], `scene[${i}]`, `scene[${i}].data`, warnings)
    }
  })

  validateOverlays(ast, warnings)
  validateRegions(ast, warnings)
  validateGeometryBasemaps(ast, errors)
  validateCustomSteps(ast, errors)

  return { valid: errors.length === 0, errors, warnings }
}

function geometryBasemapIssue(basemap: string, defined: Set<string>, path: string): ValidationIssue | undefined {
  const name = geometryName(basemap)
  if (name === undefined || defined.has(name)) {
    return undefined
  }
  const closest = nearest(name, defined)
  const suggestion = closest && `geometry:${closest}`
  const message = `Geometry "${name}" is not defined in this chart.`
  return toValidationIssue({ code: 'unknown-geometry', message, suggestion }, path)
}

/** Scenes inherit layers, so each one sees the geometry blocks of the chart and of the scenes before it. */
function validateGeometryBasemaps(ast: ChartNode, errors: ValidationIssue[]): void {
  const defined = new Set<string>()
  const blocks = [ast, ...ast.scenes]
  blocks.forEach(({ layers, properties }, index) => {
    for (const { kind, target } of layers) {
      if (kind === 'geometry' && target) {
        defined.add(target)
      }
    }
    const basemap = String(propertyMap(properties).get('basemap') ?? '')
    const basePath = index === 0 ? 'chart' : `scene[${index - 1}]`
    const issue = geometryBasemapIssue(basemap, defined, `${basePath}.basemap`)
    if (issue) {
      errors.push({ ...issue, line: propertyLine(properties, 'basemap') })
    }
  })
}

/** The keys that decide whether a layer needs breaks, the most telling one first. */
const CUSTOM_STEPS_KEYS = ['steps', 'breaks', 'scale']

function lacksBreaks({ props }: LayerConfig): boolean {
  const isCustom = props.steps === 'custom' && props.scale !== 'categorical'
  return isCustom && listParts(props.breaks).length === 0
}

/** Scenes inherit steps and breaks, so only the block that leaves custom steps without breaks is at fault. */
function validateCustomSteps(ast: ChartNode, errors: ValidationIssue[]): void {
  let merged: LayerConfig[] = []
  const blocks = [ast, ...ast.scenes]
  blocks.forEach(({ layers, properties: blockProperties }, index) => {
    const basePath = index === 0 ? 'chart' : `scene[${index - 1}]`
    const chartType = propertyMap(blockProperties).get('type') ?? ast.chartType
    merged = mergeLayers(merged, convertLayers(layers))
    if (chartType !== ChartType.Map) {
      return
    }
    for (const layer of layers) {
      const { kind, target, properties } = layer
      const key = CUSTOM_STEPS_KEYS.find(name => properties.some(prop => prop.key === name))
      const position = layers.filter(other => other.kind === kind).indexOf(layer)
      const rank = layers.filter(other => other.kind === kind && other.target === target).indexOf(layer)
      const namesakes = merged.filter(other => other.kind === kind && (other.target ?? null) === target)
      if (key && lacksBreaks(namesakes[rank])) {
        errors.push({
          code: 'missing-breaks',
          path: `${basePath}.${kind}[${position}].${key}`,
          message: `${kind} steps = "custom" needs breaks, e.g. breaks = "10,20,50".`,
          line: propertyLine(properties, key),
        })
      }
    }
  })
}

const COUNT_THRESHOLD = 1000
const NORMALIZED_WORDS = [
  'rates?', 'shares?', 'percent', 'percentages?', 'percentiles?', 'pct', 'per', 'capita', 'density', 'densities', 'index', 'indexes', 'indices',
  'ratios?', 'proportions?', 'averages?', 'avg', 'means?', 'medians?',
]
/** Small values only look like counts when the name says so. */
const COUNT_WORDS = [
  'totals?', 'numbers?', 'counts?', 'population', 'people', 'persons?', 'inhabitants', 'residents', 'households', 'children', 'women', 'men',
  'cases', 'deaths', 'births', 'victims', 'casualties', 'injuries', 'migrants', 'immigrants', 'emigrants', 'refugees', 'displaced',
  'migration', 'immigration', 'emigration', 'arrivals', 'visitors', 'tourists', 'voters', 'votes', 'crimes', 'accidents', 'incidents',
  'doctors', 'hospitals', 'schools', 'students', 'jobs', 'workers', 'employees', 'companies', 'farms', 'cars', 'vehicles',
]
const CHANGE_WORDS = ['growth', 'changes?']
const NORMALIZED_NAME = wholeWords(NORMALIZED_WORDS)
const COUNT_NAME = wholeWords(COUNT_WORDS)
const CHANGE_NAME = wholeWords(CHANGE_WORDS)
/** Such as "Deaths, %", "Cases/100k" and "People/km²", but not "Deaths 2022/2023". */
const NORMALIZED_UNIT = /%|\/\s*(1[,.\s]?00|km)/i

function wholeWords(words: string[]): RegExp {
  return new RegExp(`(?<!\\p{L})(${words.join('|')})(?!\\p{L})`, 'iu')
}

function splitCamelCase(name: string): string {
  return name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
}

function looksLikeCounts(name: string, values: (number | string | undefined)[]): boolean {
  const words = splitCamelCase(name)
  if (NORMALIZED_NAME.test(words) || NORMALIZED_UNIT.test(words)) {
    return false
  }
  const numbers = values.filter(value => typeof value === 'number')
  const hasLargeValue = numbers.some(value => value > COUNT_THRESHOLD)
  const isNamedCount = COUNT_NAME.test(words) && !CHANGE_NAME.test(words)
  return hasLargeValue || (isNamedCount && numbers.length > 0)
}

/** Name of the column the regions are colored by, when it holds raw counts. */
function mapCountsColumn({ chartType, layers, data, options }: ResolvedChartState): string | undefined {
  const [regions] = layersOf({ layers }, 'regions')
  if (chartType !== ChartType.Map || !regions) {
    return undefined
  }
  const name = String(regions.props.value || data.series?.[0]?.name || '')
  const mappedData = withoutLeftOff(data, options.leaveOff)
  const values = columnValues(mappedData, regions.props.value) ?? []
  return looksLikeCounts(name, values) ? name : undefined
}

/** Past this zoom a map shows a part of the world, where mercator barely distorts. */
const WORLD_MAX_ZOOM = 2
/** The same for a part of a large country. */
const COUNTRY_MAX_ZOOM = 5

const WORLD_DISTORTION_ADVICE = 'Use an equal-area projection such as equal-earth for a world choropleth.'
const COUNTRY_DISTORTION_ADVICE = 'Use an equal-area projection such as conic-equal-area for a choropleth of this country.'
const TILES_DISTORTION_ADVICE = 'Street tiles set this projection. Use conic-equal-area for a choropleth of this country: the tiles stay.'
const RELIEF_DISTORTION_ADVICE = 'The relief sets this projection. Remove it and use conic-equal-area for a choropleth of this country.'

function isChoropleth({ chartType, layers, data }: ResolvedChartState): boolean {
  const [regions] = layersOf({ layers }, 'regions')
  const hasValues = Boolean(columnValues(data, regions?.props.value)?.length)
  return chartType === ChartType.Map && Boolean(regions) && hasValues
}

/** What to do about a choropleth that mercator distorts. Undefined when the map is fair. */
function distortionAdvice(state: ResolvedChartState): string | undefined {
  const { basemap, projection, relief, view } = readMapConfig(state.options as ChartOptions)
  const { fit, clip, crop, zoom = 0 } = view
  if (!isChoropleth(state) || projection !== 'mercator' || fit || clip) {
    return undefined
  }
  if (basemap === DEFAULT_BASEMAP) {
    const showsWorld = crop !== 'data' && zoom <= WORLD_MAX_ZOOM
    return showsWorld ? WORLD_DISTORTION_ADVICE : undefined
  }
  const country = hostedCountry(basemap)
  const isUneven = country !== undefined && UNEVEN_IN_MERCATOR.has(country)
  if (!isUneven || zoom > COUNTRY_MAX_ZOOM) {
    return undefined
  }
  if (state.options.projection === 'mercator') {
    return COUNTRY_DISTORTION_ADVICE
  }
  return relief ? RELIEF_DISTORTION_ADVICE : TILES_DISTORTION_ADVICE
}

function validateMapProjection(states: ResolvedChartState[], warnings: ValidationIssue[]): void {
  const advices = states.map(distortionAdvice)
  const index = advices.findIndex(advice => advice !== undefined)
  if (index === -1) {
    return
  }
  const basePath = index === 0 ? 'chart' : `scene[${index - 1}]`
  warnings.push({
    code: 'map-area-distortion',
    path: `${basePath}.projection`,
    message: `Mercator inflates areas far from the equator. ${advices[index]}`,
  })
}

function validateRegions(ast: ChartNode, warnings: ValidationIssue[]): void {
  const hasRegions = [ast, ...ast.scenes].some(({ layers }) => layers.some(layer => layer.kind === 'regions'))
  if (!hasRegions) {
    return
  }
  const definition = astToDefinition(ast)
  const states = [resolveScene(definition, undefined), ...resolveScenes(definition)]
  validateMapCounts(states, warnings)
  validateMapProjection(states, warnings)
}

/** Large regions look important whatever their value, so coloring by totals misleads. Each column is reported once. */
function validateMapCounts(states: ResolvedChartState[], warnings: ValidationIssue[]): void {
  const reported = new Set<string>()
  states.forEach((state, index) => {
    const column = mapCountsColumn(state)
    if (column === undefined || reported.has(column)) {
      return
    }
    reported.add(column)
    const basePath = index === 0 ? 'chart' : `scene[${index - 1}]`
    warnings.push({
      code: 'map-raw-counts',
      path: `${basePath}.regions[0].value`,
      message: 'Regions are colored by what looks like raw counts. Normalize the values (per capita, per km², share) or use a symbols layer.',
    })
  })
}

function validateOverlays(ast: ChartNode, warnings: ValidationIssue[]): void {
  const hasOverlays = ast.overlays.length > 0 || ast.scenes.some(scene => scene.overlays.length > 0)
  if (!hasOverlays) {
    return
  }
  const definition = astToDefinition(ast)
  const baseOverlays = definition.overlays ?? []
  const sceneLists = ast.scenes.map(scene => convertOverlays(scene.overlays))
  const declaredAt = new Map<OverlayConfig, string>()
  baseOverlays.forEach((overlay, i) => declaredAt.set(overlay, `chart.overlay[${i}]`))
  sceneLists.forEach((list, j) => {
    list.forEach((overlay, i) => declaredAt.set(overlay, `scene[${j}].overlay[${i}]`))
  })
  const seen = new Set<string>()
  const pushIssues = (state: ResolvedChartState, index: number, framePath: string, rawData: string | undefined) => {
    const overlays = sceneOverlays(baseOverlays, sceneLists, index)
    const issues = overlayIssues(state.data, overlays, state.chartType, rawData, state.options.stackMode)
    for (const issue of issues) {
      const position = issue.key?.match(/^overlay\[(\d+)\]$/)?.[1]
      const path = position === undefined ? `${framePath}.overlay` : declaredAt.get(overlays[Number(position)])
      if (path === undefined) {
        continue
      }
      const dedupKey = `${issue.code}|${path}|${issue.message}`
      if (seen.has(dedupKey)) {
        continue
      }
      seen.add(dedupKey)
      warnings.push(toValidationIssue(issue, path))
    }
  }
  let raw = ast.data ? dataEntriesToString(ast.data) : undefined
  pushIssues(resolveScene(definition, undefined), -1, 'chart', raw)
  const states = resolveScenes(definition)
  ast.scenes.forEach((scene, i) => {
    if (scene.data) {
      raw = dataEntriesToString(scene.data)
    }
    pushIssues(states[i], i, `scene[${i}]`, raw)
  })
}

/**
 * Soft warnings around the reserved `series` meta-row in data blocks:
 * - an unquoted `series` row whose values are all numbers almost certainly
 *   meant a data category, but parses as the column header (silent data loss);
 * - a meta-row that is not the first entry is ignored by the string-format
 *   parsers, silently collapsing the chart to single-series.
 */
function validateSeriesMetaRow(entries: PropertyNode[], warnings: ValidationIssue[]): void {
  const metaIndex = entries.findIndex(e => e.key === 'series' && !e.quotedKey)
  if (metaIndex === -1) {
    return
  }
  const meta = entries[metaIndex]
  const metaValues = meta.values ?? [meta.value]
  if (metaValues.every(v => typeof v === 'number')) {
    warnings.push({
      code: 'numeric-series-meta-row',
      path: 'data.series',
      message: 'The unquoted `series` row names the chart columns, but its values are all numbers. If you meant a data category named series, quote the label.',
      suggestion: `"series" = ${metaValues.join(',')}`,
    })
  }
  if (metaIndex !== 0) {
    warnings.push({
      code: 'misplaced-series-meta-row',
      path: 'data.series',
      message: 'The `series` meta-row must be the first entry in the data block; later rows are ignored and the chart falls back to a single series.',
      suggestion: 'Move the series row to the top of the data block.',
    })
  }
}

/**
 * Rows sharing a category label. The renderer numbers the repeats so none of
 * them is lost (`numberRepeatedLabels` in charts/parse-data.ts), which is a
 * visible change to the author's labels, so it is worth naming here: the usual
 * cause is a pasted table with a repeated key that should have been summed.
 */
function validateDuplicateDataKeys(entries: PropertyNode[], warnings: ValidationIssue[]): void {
  const counts = new Map<string, number>()
  for (const entry of entries) {
    if (entry.key === 'series' && !entry.quotedKey) {
      continue
    }
    counts.set(entry.key, (counts.get(entry.key) ?? 0) + 1)
  }
  for (const [key, count] of counts) {
    if (count > 1) {
      warnings.push({
        code: 'duplicate-data-key',
        path: `data.${key}`,
        message: `${count} rows share the label "${key}", so the chart numbers the repeats "${key} (2)" and up. Rename them, or combine the rows, if they are the same category.`,
        suggestion: `"${key} (2)"`,
      })
    }
  }
}

function validateScene(
  scene: SceneNode,
  chartType: string,
  index: number,
  errors: ValidationIssue[],
): void {
  const basePath = `scene[${index}]`
  const typeOverride = scene.properties.find(p => p.key === 'type')?.value
  const effectiveType = typeOverride != null ? String(typeOverride) : chartType

  const sceneProperties = scene.properties.filter(prop => !CHART_ONLY_KEYS.has(prop.key))
  for (const prop of scene.properties) {
    if (CHART_ONLY_KEYS.has(prop.key)) {
      errors.push({
        code: 'chart-level-only',
        path: `${basePath}.${prop.key}`,
        message: `${prop.key} applies to the whole chart, so it has no effect inside a scene.`,
        line: prop.line,
      })
    }
  }

  // A scene type override that names an unknown chart type is itself an error.
  if (typeOverride != null && !listCharts().includes(effectiveType)) {
    errors.push({
      code: 'unknown-chart-type',
      path: `${basePath}.type`,
      message: `Unknown chart type "${effectiveType}".`,
      suggestion: nearest(effectiveType, listCharts()),
      line: propertyLine(scene.properties, 'type'),
    })
  }
  else {
    validateProperties(effectiveType, sceneProperties, basePath, errors)
    validateSeriesOverrides(effectiveType, scene.series, basePath, errors)
  }

  validateTransforms(scene.transforms, basePath, errors)
  validateAnnotations(scene.annotations, basePath, errors)
  validateOverlayRepeats(scene.overlays, basePath, errors)
  validateLayers(effectiveType, scene.layers, basePath, errors)
}

function validateScatterData(
  data: DataNode | null | undefined,
  properties: PropertyNode[],
  basePath: string,
  dataPath: string,
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
): void {
  if (!data || data.entries.length === 0) {
    return
  }
  const props = propertyMap(properties)
  const text = (key: string) => (props.has(key) ? String(props.get(key)) : undefined)
  const scaleType = (key: string) => text(key) as ScaleType | undefined
  const range = (prefix: string) => ({ min: text(`${prefix}RangeMin`), max: text(`${prefix}RangeMax`) })
  const overrides = { x: text('x'), y: text('y'), size: text('size'), group: text('group') }
  const scaleTypes = { x: scaleType('horizontalScaleType'), y: scaleType('verticalScaleType') }
  const ranges = { x: range('horizontal'), y: range('vertical') }
  for (const issue of scatterIssues(parseData(dataEntriesToString(data)), overrides, scaleTypes, ranges, text('trend'))) {
    const target = issue.severity === 'error' ? errors : warnings
    const located = toValidationIssue(issue, issue.key ? `${basePath}.${issue.key}` : dataPath)
    target.push({ ...located, line: propertyLine(properties, issue.key) })
  }
}

function validateDotPlotData(
  data: DataNode | null | undefined,
  properties: PropertyNode[],
  basePath: string,
  dataPath: string,
  warnings: ValidationIssue[],
): void {
  if (!data || data.entries.length === 0) {
    return
  }
  const props = propertyMap(properties)
  const text = (key: string) => (props.has(key) ? String(props.get(key)) : undefined)
  const overrides = { dotStyle: text('dotStyle') as DotStyle | undefined, low: text('low'), high: text('high') }
  for (const issue of dotPlotIssues(parseData(dataEntriesToString(data)), overrides, text('horizontalScaleType') as ScaleType | undefined)) {
    const located = toValidationIssue(issue, issue.key ? `${basePath}.${issue.key}` : dataPath)
    warnings.push({ ...located, line: propertyLine(properties, issue.key) })
  }
}

function toValidationIssue({ code, message, suggestion }: { code: string, message: string, suggestion?: string }, path: string): ValidationIssue {
  return { code, path, message, ...(suggestion && { suggestion }) }
}
