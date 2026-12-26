import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getChartOptions } from '../../lib/src/charts/registry'
import { LAYER_KEYS, LAYER_KINDS } from '../../lib/src/dsl/layer-keys'
import { parse } from '../../lib/src/dsl/parser'
import { validateChart } from '../../lib/src/dsl/validate'

const REFERENCE_PAGE = 'reference/dsl/maps.md'
const PAGES = ['charts/map.md', 'handbook/maps.md', 'guide/maps.md', REFERENCE_PAGE]
const SHARED_PAGES = ['guide/scenes.md', 'reference/dsl/annotations.md', 'reference/dsl/scenes-and-transforms.md']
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
