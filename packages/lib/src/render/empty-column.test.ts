import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from './public-render'
import { renderBpc } from './render-bpc'

const TYPES = ['pie', 'donut', 'bar-vertical', 'bar-horizontal', 'vertical-bar', 'horizontal-bar', 'line', 'area', 'scatter']
const SEVERAL_COLUMNS = ['bar-grouped', 'bar-split', 'bar-stacked', 'column-stacked', 'bar-multi', 'line-multi', 'area-stacked', 'dot-plot']
const TEXT_FIRST = `series = "Notes","Rate"
  "France" = "high",82.5
  "Japan" = "higher",84.8`
const MESSAGE = 'Column "Notes" has no numbers'

function chart(type: string, data: string, options = ''): string {
  return `chart ${type} { ${options}\n data {\n ${data}\n } }`
}

describe('a chart whose column holds no number', () => {
  let container: HTMLElement
  let width: number

  const message = () => container.querySelector('.bc-empty-message')
  const lines = () => [...container.querySelectorAll('.bc-empty-message tspan')].map(line => line.textContent)

  beforeEach(() => {
    width = 640
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, width, 400))
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    container.remove()
    vi.restoreAllMocks()
  })

  describe.each(TYPES)('%s', (type) => {
    it('names the column on the page', () => {
      renderBpc(container, chart(type, TEXT_FIRST))
      expect(message()?.textContent).toBe(MESSAGE)
    })

    it('names the column in an export', async () => {
      const handle = await render(chart(type, TEXT_FIRST))
      const svg = await handle.toSvg()
      expect(svg).toContain(MESSAGE)
    })

    it('says nothing with one number or more', () => {
      const data = `series = "Rate","Total"
        "France" = "n/a",1
        "Japan" = 84.8,2`
      renderBpc(container, chart(type, data))
      expect(message()).toBeNull()
    })
  })

  describe.each(SEVERAL_COLUMNS)('%s', (type) => {
    it('names the first column when none holds a number', () => {
      const data = `series = "Notes","Mood"
        "France" = "high","good"
        "Japan" = "higher","bad"`
      renderBpc(container, chart(type, data, 'valueLabels = true'))
      expect(message()?.textContent).toBe(MESSAGE)
      expect([...container.querySelectorAll('.bc-value-label')].map(label => label.textContent)).toEqual([])
    })

    it('names a single column of thousands', () => {
      const data = `series = "Sales, total, net"
        "x" = "1,234"
        "y" = "7,500"`
      renderBpc(container, chart(type, data))
      expect(message()?.textContent).toBe('Column "Sales, total, net" has no numbers')
    })

    it('says nothing when another column holds numbers', () => {
      renderBpc(container, chart(type, TEXT_FIRST))
      expect(message()).toBeNull()
    })
  })

  it('names the column of the grouped bars, not the one of an overlay', () => {
    const data = `series = "Target","Notes"
      "France" = 80,"high"
      "Japan" = 70,"low"`
    renderBpc(container, `chart bar-grouped { overlay "Target" { }\n data {\n ${data}\n } }`)
    expect(message()?.textContent).toBe(MESSAGE)
  })

  it('names the column of data without a series row', () => {
    renderBpc(container, chart('line', '"France" = "high"\n"Japan" = "low"'))
    expect(message()?.textContent).toBe('Column "value" has no numbers')
  })

  it('leaves the center of an empty donut to the message', () => {
    renderBpc(container, chart('donut', TEXT_FIRST, 'showTotal = true'))
    expect(container.querySelector('.bc-arc-total-value')).toBeNull()
  })

  it('names the column of the bars, not the one of an overlay', () => {
    const data = `series = "Target","Notes"
      "France" = 80,"high"
      "Japan" = "n/a","low"`
    renderBpc(container, `chart bar-vertical { overlay "Target" { }\n data {\n ${data}\n } }`)
    expect(message()?.textContent).toBe(MESSAGE)
  })

  it('says nothing when only the overlay column is text', () => {
    renderBpc(container, `chart bar-vertical { overlay "Notes" { }\n data {\n ${TEXT_FIRST}\n } }`)
    expect(message()).toBeNull()
  })

  it.each(['x', 'y', 'size'])('names a text column chosen for the %s of a scatter chart', (role) => {
    const data = `series = "Rate","Total","Rank","Notes"
      "France" = 1,2,3,"high"
      "Japan" = 4,5,6,"low"`
    renderBpc(container, chart('scatter', data, `${role} = "Notes"`))
    expect(message()?.textContent).toBe(MESSAGE)
  })

  it('wraps a long name on a narrow page', () => {
    width = 200
    const data = TEXT_FIRST.replace('Notes', 'What people told us about the place')
    renderBpc(container, chart('line', data))
    expect(lines().length).toBeGreaterThan(1)
    expect(lines().join(' ')).toBe('Column "What people told us about the place" has no numbers')
  })

  it('goes away when the next data has numbers', () => {
    renderBpc(container, chart('pie', TEXT_FIRST))
    renderBpc(container, chart('pie', '"France" = 1\n"Japan" = 2'), { transition: true })
    expect(message()).toBeNull()
  })
})
