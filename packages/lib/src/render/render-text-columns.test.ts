import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { listCharts } from '../charts/registry'
import { renderBpc } from './render-bpc'

const TABLES = {
  'after the numbers': `series = "Rate","Notes"
    "France" = 82.5,"high"
    "Japan" = 84.8,"higher"
    "Nigeria" = 53.9,"low"`,
  'before the numbers': `series = "Notes","Rate"
    "France" = "high",82.5
    "Japan" = "higher",84.8
    "Nigeria" = "low",53.9`,
  'between numbers': `series = "Rate","Notes","Total"
    "France" = 82.5,"high",1
    "Japan" = 84.8,"higher",50
    "Nigeria" = 53.9,"low",99`,
}

const OPTIONS = {
  'default options': '',
  'value labels': 'valueLabels = true',
  'direct labels': 'valueLabels = true\n  directLabelling = "outside"',
  'stacking off': 'stacked = false',
  'a slice in the center': 'showTotal = true\n  centerLabel = "slice"',
  'inside labels': 'valueLabels = true\n  valueLabelPosition = "inside"\n  directLabelling = "inside"',
}

function chart(type: string, table: string, options = ''): string {
  return `chart ${type} {\n  ${options}\n  data {\n    ${table}\n  }\n}`
}

describe('a text column next to number columns', () => {
  let container: HTMLElement

  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 640, height: 400, x: 0, y: 0, top: 0, left: 0, bottom: 400, right: 640, toJSON: () => ({}),
    })
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    vi.restoreAllMocks()
  })

  describe.each(listCharts())('%s', (type) => {
    describe.each(Object.entries(TABLES))('%s', (_position, table) => {
      it.each(Object.entries(OPTIONS))('writes no NaN with %s', (_name, options) => {
        const source = chart(type, table, options)
        renderBpc(container, source)
        const broken = container.innerHTML.match(/[^<>]*(NaN|undefined)[^<>]*/g) ?? []
        expect(broken).toEqual([])
      })
    })
  })

  it('writes no dot-plot label when every column is text', () => {
    const source = chart('dot-plot', 'series = "Notes","Rank"\n    "France" = "high","first"', 'valueLabels = true')
    renderBpc(container, source)
    expect(container.innerHTML).not.toMatch(/NaN|undefined/)
    expect(container.querySelectorAll('.bc-dot-label')).toHaveLength(0)
    expect(container.textContent).toContain('France')
  })

  it('draws a bar-multi column for each number and none for the text', () => {
    const source = chart('bar-multi', TABLES['between numbers'])
    renderBpc(container, source)
    const bars = [...container.querySelectorAll('.bc-bar-multi')]
    const names = bars.map(bar => bar.getAttribute('data-series'))
    expect(names).toEqual(['Rate', 'Total', 'Rate', 'Total', 'Rate', 'Total'])
  })
})
