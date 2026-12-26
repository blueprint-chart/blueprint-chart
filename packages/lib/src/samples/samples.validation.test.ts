import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '../dsl/parser'
import { validateChart } from '../dsl/validate'
import { getChart, getChartOptions } from '../charts/registry'
import { listPalettes } from '../charts/palettes'
import type { ChartOptions } from '../charts/types'
import { layersOf, readMapConfig } from '../charts/types/map/config'
import { MAP_SAMPLE_IDS } from '../charts/types/map/test-helpers'
import { astToDefinition, resolveScene } from '../render'
import { samples } from '../samples'

const SAMPLES_DIR = join(__dirname)
const bpcFiles = readdirSync(SAMPLES_DIR).filter(f => f.endsWith('.bpc'))

const paletteNames = new Set(listPalettes().map(p => p.name))

// Frame-level and layout properties accepted by all chart types
const FRAME_KEYS = new Set([
  'title', 'description', 'altText', 'byline', 'note',
  'source', 'sourceUrl',
  'sort', 'theme',
  // Layout properties
  'sizing', 'fixedWidth', 'maxWidth',
  'heightMode', 'fixedHeight', 'aspectRatio',
  'padding', 'transparentBackground',
  'player', 'playerPosition',
])

describe('map samples', () => {
  const dslOf = (id: string) => samples.find(sample => sample.id === id)!.dsl
  const definitionOf = (id: string) => astToDefinition(parse(dslOf(id)))

  function configOf(id: string) {
    const definition = definitionOf(id)
    const { options, layers } = resolveScene(definition, undefined)
    return readMapConfig({ ...options, layers } as ChartOptions)
  }

  function kindsOf(id: string) {
    const { layers } = configOf(id)
    return new Set(layers.map(({ kind }) => kind))
  }

  it('are the ones tested here', () => {
    const maps = samples.filter(({ chartType }) => chartType === 'map')
    const ids = maps.map(({ id }) => id)
    expect(ids.sort()).toEqual([...MAP_SAMPLE_IDS].sort())
  })

  it.each(MAP_SAMPLE_IDS)('%s is valid with no error and no warning', (id) => {
    const ast = parse(dslOf(id))
    const { errors, warnings } = validateChart(ast)
    expect(errors).toEqual([])
    expect(warnings).toEqual([])
  })

  it('cover a choropleth, a symbol map, a locator map, a combined map and a multi-scene story', () => {
    expect(kindsOf('us-county-unemployment')).toEqual(new Set(['regions']))
    expect(kindsOf('earthquakes-symbols')).toEqual(new Set(['symbols']))
    expect(kindsOf('paris-locator')).toEqual(new Set(['geometry', 'area', 'marker', 'inset']))
    expect(kindsOf('europe-combined')).toEqual(new Set(['regions', 'symbols']))
    expect(definitionOf('sahel-story').scenes!.length).toBeGreaterThan(1)
  })

  it('no world choropleth sample uses mercator, and none colors regions by raw counts', () => {
    for (const id of MAP_SAMPLE_IDS) {
      const config = configOf(id)
      const isChoropleth = layersOf(config, 'regions').length > 0
      if (isChoropleth) {
        expect(config.projection, id).not.toBe('mercator')
      }
      const { warnings } = validateChart(parse(dslOf(id)))
      const codes = warnings.map(({ code }) => code)
      expect(codes, id).not.toContain('map-raw-counts')
    }
  })

  it('locates Paris with tiles, four markers, an area, a scale bar and an inset', () => {
    const config = configOf('paris-locator')
    expect(config.tiles).toBe('light')
    expect(config.scaleBar).toBe(true)
    expect(layersOf(config, 'marker')).toHaveLength(4)
    expect(layersOf(config, 'area')).toHaveLength(1)
    expect(layersOf(config, 'inset')).toHaveLength(1)
  })

  it('has a rate for every US county, in quantiles', () => {
    const { data } = definitionOf('us-county-unemployment')
    const [regions] = layersOf(configOf('us-county-unemployment'), 'regions')
    expect(data.labels).toHaveLength(3142)
    expect(data.values.every(Number.isFinite)).toBe(true)
    expect(regions.props.steps).toBe('quantile')
  })
})

describe('sample .bpc files', () => {
  it('discovers at least one .bpc file', () => {
    expect(bpcFiles.length).toBeGreaterThan(0)
  })

  it('includes household-income-change with no overlay issues', () => {
    const file = 'household-income-change.bpc'
    expect(bpcFiles).toContain(file)
    const content = readFileSync(join(SAMPLES_DIR, file), 'utf-8')
    const result = validateChart(parse(content))
    const overlayWarnings = result.warnings.filter(i => i.code.startsWith('overlay-'))
    expect(overlayWarnings).toEqual([])
    expect(result.errors).toEqual([])
  })

  for (const file of bpcFiles) {
    describe(file, () => {
      const content = readFileSync(join(SAMPLES_DIR, file), 'utf-8')
      const ast = parse(content)

      it('parses without error', () => {
        expect(ast.type).toBe('chart')
      })

      it('passes validateChart with no errors or warnings', () => {
        const result = validateChart(ast)
        const describeIssue = (i: { code: string, path: string, message: string }) => `${i.code} ${i.path}: ${i.message}`
        expect(result.errors.map(describeIssue)).toEqual([])
        expect(result.warnings.map(describeIssue)).toEqual([])
      })

      it('has a registered chart type', () => {
        const renderer = getChart(ast.chartType)
        expect(renderer, `unknown chart type "${ast.chartType}"`).toBeDefined()
      })

      it('uses only valid property keys', () => {
        const optionKeys = new Set(getChartOptions(ast.chartType).map(o => o.key))
        const invalid: string[] = []

        for (const prop of ast.properties) {
          if (!FRAME_KEYS.has(prop.key) && !optionKeys.has(prop.key)) {
            invalid.push(prop.key)
          }
        }

        expect(invalid, `invalid keys: ${invalid.join(', ')}`).toEqual([])
      })

      it('has a declarative title (≥ 30 chars)', () => {
        const title = ast.properties.find(p => p.key === 'title')
        expect(title, 'missing "title" property').toBeDefined()
        const value = String(title!.value)
        expect(
          value.length,
          `title too short (${value.length} chars): "${value}" — use a declarative takeaway`,
        ).toBeGreaterThanOrEqual(30)
      })

      it('has a source and sourceUrl', () => {
        const source = ast.properties.find(p => p.key === 'source')
        expect(source, 'missing "source" property').toBeDefined()

        const FICTIONAL_SAMPLES = new Set<string>([])

        if (!FICTIONAL_SAMPLES.has(file)) {
          const sourceUrl = ast.properties.find(p => p.key === 'sourceUrl')
          expect(sourceUrl, 'missing "sourceUrl" property').toBeDefined()
        }
      })

      it('uses a valid colorPalette (if specified)', () => {
        const paletteProp = ast.properties.find(p => p.key === 'colorPalette')
        if (!paletteProp) {
          return
        }

        const value = String(paletteProp.value)
        expect(paletteNames.has(value), `unknown palette "${value}"`).toBe(true)
      })
    })
  }
})
