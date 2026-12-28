import * as d3 from 'd3'
import { D3Blueprint } from 'd3-blueprint'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTooltipPlugin, makeDefaultFormat } from './tooltip'

describe('makeDefaultFormat', () => {
  it('formats value with numberFormat for label+value datum', () => {
    const fmt = makeDefaultFormat(',.0f')
    expect(fmt({ label: 'A', value: 1234 })).toBe('A: 1,234')
  })

  it('formats value with numberFormat for series+value datum', () => {
    const fmt = makeDefaultFormat(',.0f')
    expect(fmt({ series: 'S1', value: 1234 })).toBe('S1: 1,234')
  })

  it('formats value with pipe-delimited numberFormat', () => {
    const fmt = makeDefaultFormat('$|,.0f|')
    expect(fmt({ label: 'A', value: 1234 })).toBe('A: $1,234')
  })

  it('formats value with suffix via pipe syntax', () => {
    const fmt = makeDefaultFormat('|.1f|%')
    expect(fmt({ label: 'Jan 2023', value: 6.4 })).toBe('Jan 2023: 6.4%')
  })

  it('formats pie arc datum with numberFormat', () => {
    const fmt = makeDefaultFormat(',.0f')
    expect(fmt({ data: 5000 })).toBe('5,000')
  })

  it('formats value-only datum with numberFormat', () => {
    const fmt = makeDefaultFormat(',.0f')
    expect(fmt({ value: 9999 })).toBe('9,999')
  })

  it('falls back to String() without numberFormat', () => {
    const fmt = makeDefaultFormat()
    expect(fmt({ label: 'A', value: 1234 })).toBe('A: 1234')
  })

  it('falls back to String() for non-numeric values', () => {
    const fmt = makeDefaultFormat(',.0f')
    expect(fmt({ label: 'A', value: 'text' })).toBe('A: text')
  })
})

describe('createTooltipPlugin', () => {
  beforeEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild)
    }
    const existing = document.getElementById('bc-tooltip-styles')
    if (existing) {
      existing.remove()
    }
  })

  it('creates and removes tooltip element', () => {
    const plugin = createTooltipPlugin()
    plugin.install!()

    expect(document.querySelector('.bc-tooltip')).not.toBeNull()

    plugin.destroy!()
    expect(document.querySelector('.bc-tooltip')).toBeNull()
  })

  it('injects styles once', () => {
    const plugin = createTooltipPlugin()
    plugin.install!()
    const plugin2 = createTooltipPlugin()
    plugin2.install!()

    const styles = document.querySelectorAll('#bc-tooltip-styles')
    expect(styles).toHaveLength(1)

    plugin.destroy!()
    plugin2.destroy!()
  })
})

describe('tooltip of a hovered mark', () => {
  const VIEW = new DOMRect(0, 100, 800, 400)
  const TOOLTIP_SIZE = { offsetWidth: 100, offsetHeight: 30 }

  let container: HTMLElement
  let mark: SVGPathElement

  const tooltip = () => document.querySelector<HTMLElement>('.bc-tooltip')
  const settle = () => new Promise(resolve => setTimeout(resolve))

  function drawMark(box: DOMRect): void {
    container.innerHTML = '<svg><g><path class="bc-map__region"></path></g></svg>'
    const svg = container.querySelector('svg')!
    mark = container.querySelector('path')!
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(VIEW)
    vi.spyOn(mark, 'getBoundingClientRect').mockReturnValue(box)
    const chart = new D3Blueprint(d3.select(container.querySelector('g')!))
    chart.use(createTooltipPlugin({ format: () => 'Texas: 3' }))
    chart.draw([])
    Object.entries(TOOLTIP_SIZE).forEach(([name, value]) => Object.defineProperty(tooltip(), name, { value }))
  }

  async function hoverMark(): Promise<void> {
    mark.dispatchEvent(new MouseEvent('mouseenter'))
    await settle()
  }

  function tooltipPosition(): [number, number] {
    const { left, top } = tooltip()!.style
    return [parseFloat(left), parseFloat(top)]
  }

  beforeEach(() => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1280)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(900)
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('is above a mark in full view', async () => {
    drawMark(new DOMRect(300, 200, 200, 100))
    await hoverMark()
    expect(tooltipPosition()).toEqual([350, 162])
  })

  it.each([
    ['larger than the view', new DOMRect(-2000, -3000, 5000, 6000), [350, 262]],
    ['cut by the right edge', new DOMRect(600, 200, 1000, 100), [650, 212]],
  ])('is over the visible part of a mark %s', async (_, box, position) => {
    drawMark(box)
    await hoverMark()
    expect(tooltipPosition()).toEqual(position)
  })

  it.each([
    ['is removed', () => container.remove()],
    ['draws something else', () => container.replaceChildren()],
  ])('leaves the page when the container of the chart %s', async (_, leave) => {
    drawMark(new DOMRect(300, 200, 200, 100))
    await hoverMark()
    expect(tooltip()!.textContent).toBe('Texas: 3')
    leave()
    await settle()
    expect(tooltip()).toBeNull()
  })

  it('comes back when the pointer returns to the mark', async () => {
    drawMark(new DOMRect(300, 200, 200, 100))
    await hoverMark()
    mark.dispatchEvent(new MouseEvent('mouseleave'))
    expect(tooltip()).toBeNull()
    await hoverMark()
    expect(tooltip()!.style.display).toBe('block')
  })
})

describe('makeDefaultFormat multi-series data', () => {
  it('names the series on a datum carrying both label and series', () => {
    const fmt = makeDefaultFormat(',.0f')
    const bar = { label: 'USA', series: 'Gold', seriesName: 'Gold', value: 40 }
    expect(fmt(bar)).toBe('Gold – USA: 40')
  })

  it('names the series when the datum only carries seriesName', () => {
    const fmt = makeDefaultFormat(',.0f')
    const stacked = { label: 'USA', seriesName: 'Gold', seriesIndex: 0, value: 40 }
    expect(fmt(stacked)).toBe('Gold – USA: 40')
  })

  it('keeps the label-only format when there is no series', () => {
    const fmt = makeDefaultFormat(',.0f')
    expect(fmt({ label: 'USA', value: 40 })).toBe('USA: 40')
  })
})
