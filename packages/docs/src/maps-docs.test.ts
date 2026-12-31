import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getChartOptions } from '../../lib/src/charts/registry'
import { listMarkerIcons } from '../../lib/src/charts/types/map/marker-icons'
import { LAYER_KEY_SPECS, LAYER_KEYS, LAYER_KINDS, type LayerKeySpec } from '../../lib/src/dsl/layer-keys'
import { parse } from '../../lib/src/dsl/parser'
import { validateChart } from '../../lib/src/dsl/validate'

const REFERENCE_PAGE = 'reference/dsl/maps.md'
const PAGES = ['charts/map.md', 'handbook/maps.md', 'guide/maps.md', REFERENCE_PAGE]
const SHARED_PAGES = ['guide/scenes.md', 'reference/dsl/annotations.md', 'reference/dsl/scenes-and-transforms.md']
const API_PAGE = 'reference/api/index.md'
const LIB_INDEX = join(__dirname, '../../lib/src/index.ts')
const MAP_MODULE = /^\.\/(charts\/types\/map\/|dsl\/layer-keys$|render\/assets$)/
const BPC_FENCE = /^```bpc[^\n]*\n([\s\S]*?)^```/gm

function readPage(page: string): string {
  return readFileSync(join(__dirname, page), 'utf-8')
}

function readSamples(page: string): string[] {
  const fences = readPage(page).matchAll(BPC_FENCE)
  return [...fences].map(([, code]) => code)
}

function expectValidMap(sample: string): void {
  const ast = parse(sample)
  const { errors } = validateChart(ast)
  expect(ast.chartType, sample).toBe('map')
  expect(errors, sample).toEqual([])
}

/** From a heading down to the next one of the same level or above. */
function sectionOf(page: string, heading: string): string {
  const [, rest = ''] = page.split(`\n${heading}\n`)
  const [level] = heading.split(' ')
  const nextHeading = new RegExp(`^#{1,${level.length}} `, 'm')
  const [section] = rest.split(nextHeading)
  return section
}

function documentedKeys(section: string): string[] {
  const rows = section.matchAll(/^\| `(\w+)` \|/gm)
  return [...rows].map(([, key]) => key)
}

interface DocumentedKey {
  key: string
  type: string
  values: string
}

function documentedRows(section: string): DocumentedKey[] {
  const rows = section.matchAll(/^\| `(\w+)` \| (\w+) \| [^|]* \| ([^|]*) \|/gm)
  return [...rows].map(([, key, type, values]) => ({ key, type, values }))
}

function codeWords(text: string): string[] {
  const words = [...text.matchAll(/`([\w-]+)`/g)].map(([, word]) => word)
  return [...new Set(words)].sort()
}

/** Such as "0 to 1" or "1 or more". */
function documentedRange(values: string): [number, number] | undefined {
  const [, min, max] = values.match(/(\d+) (?:to (\d+)|or more)/) ?? []
  return min === undefined ? undefined : [Number(min), Number(max ?? Infinity)]
}

/** The icons and the palettes are listed elsewhere. */
function hasListedChoices(key: string, { type, choices }: LayerKeySpec): boolean {
  return choices !== undefined && type !== 'boolean' && !['icon', 'palette'].includes(key)
}

/** Of the modules that only serve maps. */
function mapExports(): string[] {
  const index = readFileSync(LIB_INDEX, 'utf-8')
  const statements = [...index.matchAll(/^export (?:type )?\{([^}]*)\} from '([^']+)'/gm)]
  const ofMaps = statements.filter(([, , path]) => MAP_MODULE.test(path))
  return ofMaps.flatMap(([, names]) => [...names.matchAll(/(?:type )?(\w+)/g)].map(([, name]) => name))
}

/** Names with a signature in a code block, such as `function render(`. */
function declaredNames(section: string): string[] {
  const declarations = section.matchAll(/^(?:function|const|interface|type|class) (\w+)/gm)
  return [...declarations].map(([, name]) => name)
}

describe('api reference', () => {
  it('documents every map export of the package root, and no other', () => {
    const section = sectionOf(readPage(API_PAGE), '## Maps')
    const documented = [...declaredNames(section), ...documentedKeys(section)]
    expect(documented.sort()).toEqual(mapExports().sort())
  })

  it('documents validateChart and what it returns', () => {
    const section = sectionOf(readPage(API_PAGE), '### Validation')
    const names = ['validateChart', 'ValidationResult', 'ValidationIssue']
    expect(declaredNames(section)).toEqual(expect.arrayContaining(names))
  })

  it('lists the layers of a map with the other types and converters', () => {
    const page = readPage(API_PAGE)
    const names = ['LayerConfig', 'LayerNode', 'convertLayers']
    const missing = names.filter(name => !page.includes(`\`${name}\``))
    expect(missing).toEqual([])
  })
})

describe('maps reference', () => {
  it('documents every chart option of a map, and no other', () => {
    const section = sectionOf(readPage(REFERENCE_PAGE), '## Chart options')
    const keys = getChartOptions('map').map(({ key }) => key)
    expect(documentedKeys(section).sort()).toEqual(keys.sort())
  })

  it.each(LAYER_KINDS)('documents every key of the %s layer, and no other', (kind) => {
    const section = sectionOf(readPage(REFERENCE_PAGE), `### \`${kind}\``)
    const keys = [...LAYER_KEYS[kind]]
    expect(documentedKeys(section).sort()).toEqual(keys.sort())
  })

  it.each(LAYER_KINDS)('gives the keys of the %s layer the type, values and range that validation expects', (kind) => {
    const section = sectionOf(readPage(REFERENCE_PAGE), `### \`${kind}\``)
    const rows = documentedRows(section)
    expect(rows).toHaveLength(LAYER_KEYS[kind].size)
    for (const { key, type, values } of rows) {
      const spec = LAYER_KEY_SPECS[kind][key]
      expect(type, key).toBe(spec.type)
      expect(documentedRange(values), key).toEqual(spec.range)
      if (hasListedChoices(key, spec)) {
        expect(codeWords(values), key).toEqual([...spec.choices ?? []].sort())
      }
    }
  })

  it('lists every marker icon', () => {
    const section = sectionOf(readPage(REFERENCE_PAGE), '#### Marker icons')
    expect(codeWords(section)).toEqual(listMarkerIcons().sort())
  })
})

describe.each(PAGES)('%s', (page) => {
  it('only has bpc samples that are valid maps', () => {
    const samples = readSamples(page)
    expect(samples.length).toBeGreaterThan(0)
    samples.forEach(expectValidMap)
  })
})

describe.each(SHARED_PAGES)('%s', (page) => {
  it('only has valid map samples', () => {
    const samples = readSamples(page).filter(sample => sample.startsWith('chart map'))
    expect(samples.length).toBeGreaterThan(0)
    samples.forEach(expectValidMap)
  })
})
