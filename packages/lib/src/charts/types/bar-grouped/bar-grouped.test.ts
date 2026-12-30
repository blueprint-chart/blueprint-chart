import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render } from './bar-grouped'
import { estimateTextInk } from '../../value-label-fit'
import { ValueLabelPosition } from '../../../enums'
import { renderBpc } from '../../../render/render-bpc'

describe('bar-grouped', () => {
  let container: HTMLElement

  const data = {
    labels: ['USA', 'China', 'Japan'],
    values: [],
    series: [
      { name: 'Solar', values: [200, 680, 90] },
      { name: 'Wind', values: [180, 540, 50] },
      { name: 'Hydro', values: [190, 840, 80] },
    ],
  }

  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    document.body.removeChild(container)
    vi.useRealTimers()
  })

  it('leaves a gap for one text cell in a column of numbers', () => {
    const source = `chart bar-grouped {
      sortMode = "within-groups"
      data {
        series = "Rate","Total"
        "France" = 82,5
        "Japan" = "n/a",50
        "Nigeria" = -7,10
      }
    }`
    renderBpc(container, source)
    const bars = Array.from(container.querySelectorAll('.bc-bar-grouped'))
    const rates = bars.filter(bar => bar.getAttribute('data-series') === 'Rate')
    expect(bars).toHaveLength(5)
    expect(rates).toHaveLength(2)
    expect(container.innerHTML).not.toMatch(/NaN|undefined/)
  })

  it('leaves a gap for a cell without a number', () => {
    const source = `chart bar-grouped {
      data {
        series = "Rate","Notes","Total"
        "France" = 82,"high",0
        "Japan" = 84,"higher",50
      }
    }`
    renderBpc(container, source)
    const bars = Array.from(container.querySelectorAll('.bc-bar-grouped'))
    const labels = Array.from(container.querySelectorAll('.bc-value-label'))
    const drawnSeries = new Set(bars.map(bar => bar.getAttribute('data-series')))
    const values = labels.map(label => label.textContent).sort()
    expect(bars).toHaveLength(4)
    expect(drawnSeries).toEqual(new Set(['Rate', 'Total']))
    expect(values).toEqual(['0', '50', '82', '84'])
  })

  // ── Basic rendering ──────────────────────────────────────────────

  it('creates frame and SVG', () => {
    render(container, data)
    expect(container.querySelector('.bc-frame')).not.toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('renders correct number of bars (labels × series)', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-grouped')
    // 3 labels × 3 series = 9 bars
    expect(bars).toHaveLength(9)
  })

  it('renders bars as rect elements with bc-bar class', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-grouped')
    for (const bar of bars) {
      expect(bar.tagName.toLowerCase()).toBe('rect')
      expect(bar.classList.contains('bc-bar')).toBe(true)
    }
  })

  it('attaches data-series attribute to each bar', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-grouped')
    const indices = Array.from(bars).map(b => b.getAttribute('data-series'))
    expect(indices).toContain('Solar')
    expect(indices).toContain('Wind')
    expect(indices).toContain('Hydro')
  })

  // ── Grouping ─────────────────────────────────────────────────────

  it('bars in the same category group have different y positions', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-grouped')

    // Group bars by label using y0 position (approximate by proximity)
    // Bars from the same label cluster should differ in y
    const byLabel = new Map<string, number[]>()
    for (const bar of bars) {
      const si = bar.getAttribute('data-series') ?? '0'
      const y = parseFloat(bar.getAttribute('y') ?? '0')
      if (!byLabel.has(si)) {
        byLabel.set(si, [])
      }
      byLabel.get(si)!.push(y)
    }
    // Each series has 3 bars (one per label) at 3 distinct y positions
    for (const [, ys] of byLabel) {
      const unique = new Set(ys.map(y => Math.round(y)))
      expect(unique.size).toBe(3)
    }
  })

  it('bars in the same category have similar (grouped) x start position', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-grouped')
    // All bars start at x=0 (chart origin, left edge of value axis)
    for (const bar of bars) {
      const x = parseFloat(bar.getAttribute('x') ?? '-1')
      expect(x).toBeGreaterThanOrEqual(0)
    }
  })

  it('larger values produce wider bars within the same category', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-grouped')

    // Solar series (index 0): USA=200, China=680, Japan=90
    const solarBars = Array.from(bars).filter(b => b.getAttribute('data-series') === 'Solar')
    expect(solarBars).toHaveLength(3)

    const widths = solarBars.map(b => parseFloat(b.getAttribute('width') ?? '0'))
    expect(widths.every(w => w > 0)).toBe(true)

    // The widths should be distinct (200, 680, 90 → 3 distinct widths)
    const unique = new Set(widths.map(w => Math.round(w)))
    expect(unique.size).toBe(3)
  })

  // ── Colors ───────────────────────────────────────────────────────

  it('applies custom colors to each series', () => {
    render(container, data, { colors: ['#ff0000', '#00ff00', '#0000ff'] })
    const bars = container.querySelectorAll('.bc-bar-grouped')
    const fills = Array.from(bars).map(b => b.getAttribute('fill'))
    expect(fills).toContain('#ff0000')
    expect(fills).toContain('#00ff00')
    expect(fills).toContain('#0000ff')
  })

  it('applies color overrides per series', () => {
    render(container, data, {
      seriesOverrides: [{ name: 'Solar', color: '#123456' }],
    })
    const bars = container.querySelectorAll('.bc-bar-grouped')
    const solarBars = Array.from(bars).filter(b => b.getAttribute('data-series') === 'Solar')
    for (const bar of solarBars) {
      expect(bar.getAttribute('fill')).toBe('#123456')
    }
  })

  // ── Value labels ─────────────────────────────────────────────────

  it('renders value labels by default', () => {
    render(container, data)
    const labels = container.querySelectorAll('.bc-value-label')
    expect(labels.length).toBeGreaterThan(0)
  })

  it('does not render value labels when valueLabels=false', () => {
    render(container, data, { valueLabels: false })
    const labels = container.querySelectorAll('.bc-value-label')
    expect(labels).toHaveLength(0)
  })

  it('value label texts match data values', () => {
    render(container, data)
    const labels = container.querySelectorAll('.bc-value-label')
    const texts = Array.from(labels).map(l => l.textContent)
    expect(texts).toContain('200')
    expect(texts).toContain('680')
    expect(texts).toContain('90')
  })

  // ── Legend ───────────────────────────────────────────────────────

  it('renders legend by default', () => {
    render(container, data)
    expect(container.querySelector('.bc-legend')).not.toBeNull()
  })

  it('hides legend when legend=false', () => {
    render(container, data, { legend: false })
    expect(container.querySelector('.bc-legend')).toBeNull()
  })

  it('legend contains series names', () => {
    render(container, data)
    const legendText = container.querySelector('.bc-legend')?.textContent ?? ''
    expect(legendText).toContain('Solar')
    expect(legendText).toContain('Wind')
    expect(legendText).toContain('Hydro')
  })

  // ── Sort mode ────────────────────────────────────────────────────

  it('sortMode total orders category groups by descending total', () => {
    render(container, data, { sortMode: 'total' })
    const bars = container.querySelectorAll('.bc-bar-grouped')

    // Totals: USA=570, China=2060, Japan=220
    // Expected order: China, USA, Japan (descending)
    // Solar bars (series 0) should have: China widest, USA medium, Japan narrowest
    // Sort by y position (ascending y = higher on screen = first in sort)
    const solarBars = Array.from(bars)
      .filter(b => b.getAttribute('data-series') === 'Solar')
      .map(b => ({
        y: parseFloat(b.getAttribute('y') ?? '0'),
        w: parseFloat(b.getAttribute('width') ?? '0'),
      }))
      .sort((a, b) => a.y - b.y)

    // Top group (lowest y) should be the widest (highest total: China=680 Solar)
    expect(solarBars[0].w).toBeGreaterThan(solarBars[1].w)
    expect(solarBars[1].w).toBeGreaterThan(solarBars[2].w)
  })

  // ── Hidden series ────────────────────────────────────────────────

  it('hidden series are excluded from rendering', () => {
    render(container, data, {
      seriesOverrides: [{ name: 'Wind', hidden: true }],
    })
    const bars = container.querySelectorAll('.bc-bar-grouped')
    // 3 labels × 2 visible series = 6 bars
    expect(bars).toHaveLength(6)

    const indices = Array.from(bars).map(b => b.getAttribute('data-series'))
    // Wind is hidden, so its name should not appear on any bar
    expect(indices).not.toContain('Wind')
  })

  // ── Series opacity ───────────────────────────────────────────────

  it('applies opacity override', () => {
    render(container, data, {
      seriesOverrides: [{ name: 'Hydro', opacity: 0.4 }],
      valueLabels: false,
    })
    const bars = container.querySelectorAll('.bc-bar-grouped')
    const hydroBars = Array.from(bars).filter(b => b.getAttribute('data-series') === 'Hydro')
    for (const bar of hydroBars) {
      expect(bar.getAttribute('fill-opacity')).toBe('0.4')
    }
  })

  // ── categoryLabelLine ────────────────────────────────────────────

  it('renders category label text elements when categoryLabelLine=true', () => {
    render(container, data, { categoryLabelLine: true })
    const labels = container.querySelectorAll('.bc-category-label')
    expect(labels).toHaveLength(3)
    const texts = Array.from(labels).map(l => l.textContent)
    expect(texts).toContain('USA')
    expect(texts).toContain('China')
    expect(texts).toContain('Japan')
  })

  it('does not render category label text elements when categoryLabelLine=false', () => {
    render(container, data, { categoryLabelLine: false })
    const labels = container.querySelectorAll('.bc-category-label')
    expect(labels).toHaveLength(0)
  })

  it('does not render category label text elements by default', () => {
    render(container, data)
    const labels = container.querySelectorAll('.bc-category-label')
    expect(labels).toHaveLength(0)
  })

  it('category label texts are offset from each group top', () => {
    render(container, data, { categoryLabelLine: true })
    const labels = container.querySelectorAll('.bc-category-label')
    const ys = Array.from(labels).map(l => parseFloat(l.getAttribute('y') ?? '0'))
    // All y positions should be positive (inside chart area)
    expect(ys.every(y => y >= 0)).toBe(true)
    // And distinct (different groups)
    const unique = new Set(ys.map(y => Math.round(y)))
    expect(unique.size).toBe(3)
  })

  // ── Clip path ────────────────────────────────────────────────────

  it('reuses a single clipPath across repeated renders to the same container', () => {
    for (let i = 0; i < 5; i++) {
      render(container, data)
    }
    expect(container.querySelectorAll('clipPath')).toHaveLength(1)
  })

  // ── barBackground ──────────────────────────────────────────────

  describe('barBackground', () => {
    it('renders background rects when barBackground is true', () => {
      render(container, data, { barBackground: true })
      const bgs = container.querySelectorAll('.bc-bar-bg')
      expect(bgs).toHaveLength(3)
    })

    it('background rects span full chart width', () => {
      render(container, data, { barBackground: true })
      const clipRect = container.querySelector('clipPath rect')!
      const chartWidth = Number(clipRect.getAttribute('width'))
      const bgs = container.querySelectorAll('.bc-bar-bg')
      const widths = Array.from(bgs).map(b => Number(b.getAttribute('width')))
      expect(widths.every(w => w === chartWidth)).toBe(true)
    })

    it('background rects have visible opacity', () => {
      render(container, data, { barBackground: true })
      const bgs = container.querySelectorAll('.bc-bar-bg')
      const opacities = Array.from(bgs).map(b => Number(b.getAttribute('opacity')))
      expect(opacities.every(o => o >= 0.15)).toBe(true)
    })

    it('does not render background rects when barBackground is not set', () => {
      render(container, data)
      const bgs = container.querySelectorAll('.bc-bar-bg')
      expect(bgs).toHaveLength(0)
    })

    it('works with categoryLabelLine', () => {
      render(container, data, { barBackground: true, categoryLabelLine: true })
      const bgs = container.querySelectorAll('.bc-bar-bg')
      expect(bgs).toHaveLength(3)
      const clipRect = container.querySelector('clipPath rect')!
      const chartWidth = Number(clipRect.getAttribute('width'))
      const widths = Array.from(bgs).map(b => Number(b.getAttribute('width')))
      expect(widths.every(w => w === chartWidth)).toBe(true)
    })
  })

  // ── barSeparators ──────────────────────────────────────────────

  describe('barSeparators', () => {
    it('renders separator lines when barSeparators is true', () => {
      render(container, data, { barSeparators: true })
      const seps = container.querySelectorAll('.bc-bar-separator')
      // 3 labels → 2 separators
      expect(seps).toHaveLength(2)
    })

    it('separator lines are horizontal', () => {
      render(container, data, { barSeparators: true })
      const seps = container.querySelectorAll('.bc-bar-separator')
      for (const sep of seps) {
        expect(sep.getAttribute('y1')).toBe(sep.getAttribute('y2'))
      }
    })

    it('separator lines span full chart width', () => {
      render(container, data, { barSeparators: true })
      const clipRect = container.querySelector('clipPath rect')!
      const chartWidth = Number(clipRect.getAttribute('width'))
      const seps = container.querySelectorAll('.bc-bar-separator')
      for (const sep of seps) {
        expect(Number(sep.getAttribute('x1'))).toBe(0)
        expect(Number(sep.getAttribute('x2'))).toBe(chartWidth)
      }
    })

    it('does not render separators when barSeparators is not set', () => {
      render(container, data)
      const seps = container.querySelectorAll('.bc-bar-separator')
      expect(seps).toHaveLength(0)
    })

    it('does not render separators for a single label', () => {
      const singleLabel = {
        labels: ['USA'],
        values: [],
        series: [{ name: 'Solar', values: [200] }],
      }
      render(container, singleLabel, { barSeparators: true })
      const seps = container.querySelectorAll('.bc-bar-separator')
      expect(seps).toHaveLength(0)
    })
  })

  // ── Frame options ────────────────────────────────────────────────

  it('renders title when provided', () => {
    render(container, data, { frame: { title: 'Renewable Energy' } })
    const title = container.querySelector('.bc-frame-title')
    expect(title?.textContent).toContain('Renewable Energy')
  })

  // ── Transition ───────────────────────────────────────────────────

  it('re-renders without error on transition', () => {
    render(container, data)
    expect(() => render(container, data, {}, true)).not.toThrow()
    const bars = container.querySelectorAll('.bc-bar-grouped')
    expect(bars).toHaveLength(9)
  })

  it('preserves bar elements for data-join on same chart type transition', () => {
    render(container, data)
    render(container, data, { colors: ['#aabbcc'] }, true)
    const bars = container.querySelectorAll('.bc-bar-grouped')
    expect(bars).toHaveLength(9)
  })

  // ── Single series ────────────────────────────────────────────────

  it('renders single series correctly', () => {
    const singleData = {
      labels: ['A', 'B', 'C'],
      values: [],
      series: [{ name: 'Value', values: [10, 30, 20] }],
    }
    render(container, singleData)
    const bars = container.querySelectorAll('.bc-bar-grouped')
    expect(bars).toHaveLength(3)
  })

  // ── Empty data guard ─────────────────────────────────────────────

  it('renders with no series without error', () => {
    const emptyData = { labels: ['A', 'B'], values: [], series: [] }
    expect(() => render(container, emptyData)).not.toThrow()
  })

  // ── Highlight / dimming ──────────────────────────────────────────

  it('dims non-highlighted series bars to 0.35', () => {
    render(container, data, { highlights: [{ target: 'Solar' }] })
    const bars = Array.from(container.querySelectorAll('.bc-bar-grouped'))
    const a = bars.find(b => b.getAttribute('data-series') === 'Solar')
    const other = bars.find(b => b.getAttribute('data-series') === 'Wind')
    expect(a?.getAttribute('opacity')).toBe('1')
    expect(other?.getAttribute('opacity')).toBe('0.35')
  })

  // ── Colorize ─────────────────────────────────────────────────────

  it('applies colorize to the targeted series', () => {
    render(container, data, { colorizes: [{ target: 'Solar', color: '#ff0000' }] })
    const bars = Array.from(container.querySelectorAll('.bc-bar-grouped'))
    const a = bars.find(b => b.getAttribute('data-series') === 'Solar')
    const other = bars.find(b => b.getAttribute('data-series') === 'Wind')
    expect(a?.getAttribute('fill')).toBe('#ff0000')
    expect(other?.getAttribute('fill')).not.toBe('#ff0000')
  })

  // ── categoryLabelLine on a dense chart (audit G3) ──

  describe('categoryLabelLine on a dense chart', () => {
    it('keeps every bar visible', () => {
      const labels = Array.from({ length: 19 }, (_, i) => `Category ${String(i + 1).padStart(2, '0')}`)
      render(container, {
        labels,
        values: [],
        series: [
          { name: 'S1', values: labels.map(() => 10) },
          { name: 'S2', values: labels.map(() => 20) },
        ],
      }, { categoryLabelLine: true })
      const heights = Array.from(container.querySelectorAll('.bc-bar')).map(r => Number(r.getAttribute('height')))
      expect(heights).toHaveLength(38)
      expect(heights.every(h => h > 0)).toBe(true)
    })
  })

  describe('overlays', () => {
    const overlayData = {
      labels: ['A', 'B'],
      values: [],
      series: [
        { name: 'Gold', values: [5, 8] },
        { name: 'Gold low', values: [4, 6] },
        { name: 'Gold high', values: [7, 9] },
        { name: 'Silver', values: [3, 4] },
      ],
    }
    const range = [{ columns: ['Gold low', 'Gold high'], bar: 'Gold' }]

    function rangeRects(): Element[] {
      return Array.from(container.querySelectorAll('rect.bc-overlay-range'))
    }

    function goldBars(): Element[] {
      return Array.from(container.querySelectorAll('.bc-bar[data-series="Gold"]'))
    }

    it('draws a range at the slot of its bar series', () => {
      render(container, overlayData, { overlays: range })
      const rects = rangeRects()
      const bars = goldBars()
      expect(rects).toHaveLength(2)
      rects.forEach((rect, i) => {
        expect(rect.getAttribute('y')).toBe(bars[i].getAttribute('y'))
        expect(rect.getAttribute('height')).toBe(bars[i].getAttribute('height'))
      })
    })

    it('does not draw the overlay columns as bars', () => {
      render(container, overlayData, { overlays: range })
      expect(container.querySelector('.bc-bar[data-series="Gold low"]')).toBeNull()
      expect(container.querySelector('.bc-bar[data-series="Gold high"]')).toBeNull()
    })

    it('grows the value axis to include the overlay', () => {
      const tall = { ...overlayData, series: overlayData.series.map(s => s.name === 'Gold high' ? { ...s, values: [40, 40] } : s) }
      render(container, tall, { overlays: range })
      const rect = rangeRects()[0]
      const start = Number(rect.getAttribute('x'))
      const end = start + Number(rect.getAttribute('width'))
      const plotWidth = Number(container.querySelector('clipPath rect')!.getAttribute('width'))
      expect(end).toBeLessThanOrEqual(plotWidth + 0.001)
    })

    it('leaves the overlay out of the key when its target series is hidden', () => {
      const hidden = [{ name: 'Gold', hidden: true }]
      render(container, overlayData, { overlays: range, seriesOverrides: hidden })
      const keyTexts = Array.from(container.querySelectorAll('.bc-legend-item')).map(node => node.textContent)
      expect(container.querySelector('.bc-overlay-label')).toBeNull()
      expect(keyTexts).not.toContain('Gold low to Gold high')
    })

    it('draws nothing when the target series is hidden', () => {
      const hidden = [{ name: 'Gold', hidden: true }]
      expect(() => render(container, overlayData, { overlays: range, seriesOverrides: hidden })).not.toThrow()
      expect(rangeRects()).toHaveLength(0)
    })

    it('reuses the range element across scenes', () => {
      render(container, overlayData, { overlays: range })
      const before = rangeRects()[0]
      const moved = { ...overlayData, series: overlayData.series.map(s => s.name === 'Gold high' ? { ...s, values: [9, 9] } : s) }
      render(container, moved, { overlays: range }, true)
      expect(rangeRects()[0]).toBe(before)
    })

    it('adds the overlay to the tooltip', () => {
      render(container, overlayData, { tooltips: true, overlays: [{ columns: ['Gold low', 'Gold high'], bar: 'Gold', title: 'Gold low to Gold high' }] })
      const bar = container.querySelector('.bc-bar')!
      bar.dispatchEvent(new MouseEvent('mouseenter'))
      const tooltip = document.querySelector('.bc-tooltip')
      expect(tooltip?.textContent).toContain('Gold low to Gold high: 4 to 7')
      tooltip?.remove()
      document.getElementById('bc-tooltip-styles')?.remove()
    })
  })

  describe('overlay direct label placement', () => {
    function rightEdges(): number[] {
      const bars = Array.from(container.querySelectorAll('.bc-bar')).map(bar => Number(bar.getAttribute('x')) + Number(bar.getAttribute('width')))
      const visibleLabels = Array.from(container.querySelectorAll('.bc-value-label')).filter(label => label.getAttribute('opacity') !== '0' && label.getAttribute('text-anchor') === 'start')
      const labelEnds = visibleLabels.map(label => Number(label.getAttribute('x')) + estimateTextInk(label.textContent ?? ''))
      return [...bars, ...labelEnds]
    }

    it('starts the direct label past the bar and its outside value label', () => {
      render(container, { labels: ['A'], values: [], series: [{ name: 'Gold', values: [20] }, { name: 'Silver', values: [3] }, { name: 'T', values: [5] }] }, { overlays: [{ columns: ['T'], bar: 'Gold', title: 'Target' }], valueLabels: true, valueLabelPosition: ValueLabelPosition.Outside })
      const label = container.querySelector('text.bc-overlay-label')!
      expect(Number(label.getAttribute('x'))).toBeGreaterThan(Math.max(...rightEdges()))
    })
  })

  describe('overlay key', () => {
    function legendTexts(): (string | null)[] {
      return Array.from(container.querySelectorAll('.bc-legend-item')).map(node => node.textContent)
    }

    const keyData = {
      labels: ['A', 'B'],
      values: [],
      series: [
        { name: 'Gold', values: [5, 8] },
        { name: 'Gold low', values: [4, 6] },
        { name: 'Gold high', values: [7, 9] },
        { name: 'Silver', values: [3, 4] },
      ],
    }
    const keyRange = [{ columns: ['Gold low', 'Gold high'], bar: 'Gold' }]

    it('leaves an overlay on a hidden series out of the key', () => {
      render(container, keyData, { overlays: keyRange, directLabelling: false, seriesOverrides: [{ name: 'Gold', hidden: true }] })
      expect(legendTexts()).toEqual(['Silver'])
    })

    it('lists the range after the series when direct labelling is off', () => {
      render(container, keyData, { overlays: keyRange, directLabelling: false })
      expect(legendTexts()).toEqual(['Gold', 'Silver', 'Gold low to Gold high'])
    })

    it('labels the range directly and keeps it out of the key', () => {
      render(container, keyData, { overlays: keyRange, directLabelling: true })
      const label = container.querySelector('.bc-overlay-label')!
      expect(label.textContent).toBe('Gold low to Gold high')
      expect(legendTexts()).toEqual(['Gold', 'Silver'])
    })

    it('hides the key with legend false', () => {
      render(container, keyData, { overlays: keyRange, legend: false })
      expect(container.querySelectorAll('.bc-legend-item')).toHaveLength(0)
    })
  })

  describe('overlay cues', () => {
    const cueData = {
      labels: ['A', 'B'],
      values: [],
      series: [
        { name: 'Gold', values: [5, 8] },
        { name: 'Gold low', values: [4, 6] },
        { name: 'Gold high', values: [7, 9] },
        { name: 'Silver', values: [3, 4] },
        { name: 'T', values: [4, 9] },
      ],
    }
    const mute = [{ columns: ['Gold low', 'Gold high'], bar: 'Gold', muteIfCrosses: 5 }]
    const target = [{ columns: ['T'], bar: 'Gold', aboveColor: '#00ff00' }]

    function seriesBars(name: string): Element[] {
      return Array.from(container.querySelectorAll(`.bc-bar[data-series="${name}"]`))
    }

    it('fades only the crossing bar of the target series', () => {
      render(container, cueData, { overlays: mute })
      const [a, b] = seriesBars('Gold')
      expect(a.getAttribute('opacity')).toBe('0.45')
      expect(b.getAttribute('opacity')).toBeNull()
      seriesBars('Silver').forEach(bar => expect(bar.getAttribute('opacity')).toBeNull())
    })

    it('brings the bar back to full opacity when a scene drops the cue', () => {
      render(container, cueData, { overlays: mute })
      render(container, cueData, { overlays: [{ columns: ['Gold low', 'Gold high'], bar: 'Gold' }] }, true)
      const [a] = seriesBars('Gold')
      expect(a.getAttribute('opacity')).toBeNull()
    })

    it('colors only the target series bar that reaches the marker', () => {
      render(container, cueData, { overlays: target })
      const [a, b] = seriesBars('Gold')
      expect(a.getAttribute('fill')).toBe('#00ff00')
      expect(b.getAttribute('fill')).not.toBe('#00ff00')
      seriesBars('Silver').forEach(bar => expect(bar.getAttribute('fill')).not.toBe('#00ff00'))
    })

    it('lets colorize win over the target color', () => {
      render(container, cueData, { overlays: target, colorizes: [{ target: 'Gold', color: '#0000ff' }] })
      const [a] = seriesBars('Gold')
      expect(a.getAttribute('fill')).toBe('#0000ff')
    })

    it('keeps the series color in the legend swatch', () => {
      render(container, cueData, { overlays: target })
      const swatch = container.querySelector('.bc-legend-item[data-series="Gold"] rect, .bc-legend-item[data-series="Gold"] circle')
      const [, b] = seriesBars('Gold')
      expect(swatch?.getAttribute('fill')).toBe(b.getAttribute('fill'))
    })
  })

  describe('directLabelling from the DSL', () => {
    function source(lines: string[]): string {
      const data = '  data {\n    series = "Gold","Gold low","Gold high","Silver"\n    "A" = 5,4,7,3\n    "B" = 8,6,9,4\n  }'
      return ['chart bar-grouped {', ...lines, data, '}'].join('\n')
    }
    const overlay = ['  overlay "Gold low" "Gold high" {', '    bar = "Gold"', '  }']

    function legendTexts(): (string | null)[] {
      return Array.from(container.querySelectorAll('.bc-legend-item')).map(node => node.textContent)
    }

    it('labels the overlay directly by default', () => {
      renderBpc(container, source(overlay))
      expect(container.querySelectorAll('.bc-overlay-label')).toHaveLength(1)
    })

    it('moves the overlay title to the key with directLabelling = ""', () => {
      renderBpc(container, source(['  directLabelling = ""', ...overlay]))
      expect(container.querySelector('.bc-overlay-label')).toBeNull()
      expect(legendTexts()).toContain('Gold low to Gold high')
    })

    it('renders the same without overlays whatever directLabelling says', () => {
      renderBpc(container, source([]))
      const auto = container.innerHTML
      renderBpc(container, source(['  directLabelling = ""']))
      expect(container.innerHTML).toBe(auto)
    })
  })

  describe('whisker value labels', () => {
    const whiskerData = {
      labels: ['A'],
      values: [],
      series: [
        { name: 'Value', values: [50] },
        { name: 'Other', values: [50] },
        { name: 'Low', values: [40] },
        { name: 'High', values: [80] },
      ],
    }
    const overlays = [{ columns: ['Low', 'High'], bar: 'Value', pattern: 'whisker' as const }]
    const axis = { horizontalAxis: { range: { min: 0, max: 100 } } }

    function stem(): number[] {
      const d = container.querySelector('.bc-overlay-whisker')!.getAttribute('d')!
      return d.match(/-?[\d.]+/g)!.map(Number)
    }

    function label(series: string): Element {
      return container.querySelector(`.bc-value-label[data-series="${series}"]`)!
    }

    it('places a wide bar label past the whisker', () => {
      render(container, whiskerData, { valueLabels: true, overlays, ...axis })
      const right = stem()[0]
      expect(Number(label('Value').getAttribute('x'))).toBeCloseTo(right + 5)
      expect(label('Value').getAttribute('text-anchor')).toBe('start')
    })

    it('keeps the neighbor label inside its wide bar', () => {
      render(container, whiskerData, { valueLabels: true, overlays, ...axis })
      expect(label('Other').getAttribute('text-anchor')).toBe('end')
    })

    it('keeps an explicit inside label inside the bar', () => {
      render(container, whiskerData, { valueLabels: true, valueLabelPosition: ValueLabelPosition.Inside, overlays, ...axis })
      expect(label('Value').getAttribute('text-anchor')).toBe('end')
    })

    it('keeps the label on the plot edge when the axis range cuts the whisker', () => {
      render(container, whiskerData, { valueLabels: true, overlays, horizontalAxis: { range: { min: 0, max: 60 } } })
      const plotWidth = Number(container.querySelector('clipPath rect')!.getAttribute('width'))
      expect(Number(label('Value').getAttribute('x'))).toBeLessThanOrEqual(plotWidth + 4)
    })

    it('keeps a whisker label inside the SVG when the whisker reaches the axis end', () => {
      const wideData = {
        labels: ['A'],
        values: [],
        series: [
          { name: 'Value', values: [1234567] },
          { name: 'Other', values: [400] },
          { name: 'Low', values: [1100000] },
          { name: 'High', values: [1400000] },
        ],
      }
      render(container, wideData, { valueLabels: true, overlays, legend: false, directLabelling: false })
      const svgWidth = Number(container.querySelector('svg')!.getAttribute('width'))
      const valueLabel = label('Value')
      const chartArea = valueLabel.parentElement!.parentElement!
      const transform = chartArea.getAttribute('transform')!
      const marginLeft = Number(transform.match(/-?[\d.]+/)![0])
      const end = marginLeft + Number(valueLabel.getAttribute('x')) + estimateTextInk(valueLabel.textContent!)
      expect(end).toBeLessThanOrEqual(svgWidth)
    })
  })

  describe('negative values', () => {
    const swing = (values: number[]) => ({ labels: values.map(v => `Row ${v}`), values: [], series: [{ name: 'Swing', values }] })
    const boxes = () => Array.from(container.querySelectorAll('.bc-bar-grouped'))
      .map(bar => ({ x: Number(bar.getAttribute('x')), width: Number(bar.getAttribute('width')) }))
    const labelOf = (text: string) => {
      const labels = Array.from(container.querySelectorAll('.bc-value-label'))
      return labels.find(label => label.textContent === text)!
    }

    it('draws a negative bar on the other side of zero', () => {
      render(container, swing([20, -20]))
      const [gain, loss] = boxes()
      expect(loss.width).toBeGreaterThan(0)
      expect(loss.width).toBeCloseTo(gain.width)
      expect(loss.x + loss.width).toBeCloseTo(gain.x)
    })

    it('writes the value past the end of a short negative bar', () => {
      render(container, swing([100, -100, -1]))
      const short = boxes()[2]
      const label = labelOf('-1')
      expect(label.getAttribute('text-anchor')).toBe('end')
      expect(Number(label.getAttribute('x'))).toBeCloseTo(short.x - 4)
    })

    it('writes the value inside a long negative bar', () => {
      render(container, swing([20, -20]))
      const long = boxes()[1]
      const label = labelOf('-20')
      expect(label.getAttribute('text-anchor')).toBe('start')
      expect(Number(label.getAttribute('x'))).toBeCloseTo(long.x + 4)
    })

    it('keeps an outside value off the category names', () => {
      render(container, swing([20, -20]), { valueLabelPosition: ValueLabelPosition.Outside })
      const label = labelOf('-20')
      expect(label.getAttribute('text-anchor')).toBe('start')
      expect(Number(label.getAttribute('x'))).toBeGreaterThanOrEqual(0)
    })

    it('moves the value past a whisker on the negative side', () => {
      const data = {
        labels: ['A', 'B'],
        values: [],
        series: [
          { name: 'Value', values: [-20, -100] },
          { name: 'Low', values: [-40, -100] },
          { name: 'High', values: [-10, -100] },
        ],
      }
      render(container, data, { overlays: [{ columns: ['Low', 'High'], pattern: 'whisker' }] })
      const bar = boxes()[0]
      const label = labelOf('-20')
      expect(label.getAttribute('text-anchor')).toBe('end')
      expect(Number(label.getAttribute('x'))).toBeLessThan(bar.x - bar.width / 2)
    })
  })

  describe('values in a narrow chart', () => {
    const PLOT_WIDTH = 265
    let rectSpy: { mockRestore: () => void }

    function mockSize(height: number) {
      const rect = { x: 0, y: 0, top: 0, left: 0, right: PLOT_WIDTH, bottom: height, width: PLOT_WIDTH, height, toJSON: () => ({}) }
      rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect)
    }

    beforeEach(() => mockSize(380))
    afterEach(() => rectSpy.mockRestore())

    const bandSource = (pattern: string, extra = '') => `chart bar-grouped {
      title = "Change by region"
      valueLabels = true
      ${extra}
      data {
        series = "North","South","Low","High"
        "Mali" = 20,12,16,24
        "Niger" = -24,10,-29,-19
        "Chad" = -4,8,-7,-1
        "Benin" = -6,14,-14,3
        "Togo" = "n/a",9,2,6
      }
      overlay "Low" "High" {
        bar = "North"
        pattern = ${pattern}
      }
    }`
    const mainSource = (extra: string) => `chart bar-grouped {
      title = "Change by region"
      valueLabels = true
      ${extra}
      data {
        series = "North","South","East"
        "Mali" = 30,-20,25
        "Niger" = 12,-3,"n/a"
        "Chad" = 0,18,-14
        "Benin" = 22,"",9
      }
    }`

    interface Box { left: number, right: number, y: number }

    function labelBox(text: string): Box {
      const labels = Array.from(container.querySelectorAll('.bc-value-label'))
      const label = labels.find(node => node.textContent === text)
      expect(label, `value ${text}`).toBeDefined()
      const x = Number(label!.getAttribute('x'))
      const ink = estimateTextInk(text)
      const left = label!.getAttribute('text-anchor') === 'end' ? x - ink : x
      return { left, right: left + ink, y: Number(label!.getAttribute('y')) }
    }

    function rectBox(rect: Element): Box {
      const left = Number(rect.getAttribute('x'))
      const middle = Number(rect.getAttribute('height')) / 2
      return { left, right: left + Number(rect.getAttribute('width')), y: Number(rect.getAttribute('y')) + middle }
    }

    function onRow(boxes: Box[], y: number): Box {
      return boxes.find(box => Math.abs(box.y - y) < 1)!
    }

    function rectAt(selector: string, y: number): Box {
      const rects = Array.from(container.querySelectorAll(selector))
      return onRow(rects.map(rectBox), y)
    }

    function whiskerAt(y: number): Box {
      const paths = Array.from(container.querySelectorAll('.bc-overlay-whisker'))
      const boxes = paths.map((path) => {
        const points = path.getAttribute('d')!.match(/-?[\d.]+/g)!.map(Number)
        const xs = points.filter((_, i) => i % 2 === 0)
        const ys = points.filter((_, i) => i % 2 === 1)
        return { left: Math.min(...xs), right: Math.max(...xs), y: (Math.min(...ys) + Math.max(...ys)) / 2 }
      })
      return onRow(boxes, y)
    }

    function expectApart(a: Box, b: Box) {
      expect(a.right <= b.left || a.left >= b.right).toBe(true)
    }

    it('writes the value inside its bar, clear of the whisker, when there is no room past it', () => {
      renderBpc(container, bandSource('whisker'))
      const label = labelBox('-24')
      const bar = rectAt('.bc-bar-grouped', label.y)
      expect(label.left).toBeGreaterThanOrEqual(bar.left)
      expect(label.right).toBeLessThanOrEqual(bar.right)
      expectApart(label, whiskerAt(label.y))
    })

    it.each(['20', '-24', '-4', '-6'])('keeps the value %s off the stripes', (text) => {
      renderBpc(container, bandSource('stripes'))
      const label = labelBox(text)
      expectApart(label, rectAt('.bc-overlay-stripes', label.y))
    })

    it('keeps an explicit inside value off the stripes', () => {
      renderBpc(container, bandSource('stripes', 'valueLabelPosition = "inside"'))
      const label = labelBox('-24')
      expectApart(label, rectAt('.bc-overlay-stripes', label.y))
    })

    it('outlines a value that has to sit on the stripes', () => {
      const source = `chart bar-grouped {
        valueLabels = true
        valueLabelPosition = "inside"
        data {
          series = "North","Low","High"
          "Mali" = 20,1,30
        }
        overlay "Low" "High" {
          bar = "North"
          pattern = stripes
        }
      }`
      renderBpc(container, source)
      const label = container.querySelector('.bc-value-label')!
      const bar = container.querySelector('.bc-bar-grouped')!
      expect(label.getAttribute('paint-order')).toBe('stroke')
      expect(label.getAttribute('stroke')).toBe(bar.getAttribute('fill'))
    })

    it.each(['whisker', 'stripes'])('outlines the value of a short bar when its %s fills the room past it', (pattern) => {
      const source = `chart bar-grouped {
        valueLabels = true
        data {
          series = "North","Low","High"
          "Mali" = -4,-30,-1
          "Niger" = 20,18,22
        }
        overlay "Low" "High" {
          bar = "North"
          pattern = ${pattern}
        }
      }`
      renderBpc(container, source)
      const box = labelBox('-4')
      const bar = rectAt('.bc-bar-grouped', box.y)
      const label = container.querySelector('.bc-value-label[paint-order="stroke"]')
      expect(box.right).toBeLessThanOrEqual(bar.left)
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(label?.textContent).toBe('-4')
    })

    it('writes the value of the longest bar past its end and inside the chart', () => {
      renderBpc(container, mainSource('valueLabelPosition = "outside"'))
      const label = labelBox('30')
      const bar = rectAt('.bc-bar-grouped', label.y)
      expect(label.left).toBeGreaterThan(bar.right)
      expect(label.right).toBeLessThanOrEqual(PLOT_WIDTH)
    })

    it('writes the value of a short bar that ends at the edge of the chart', () => {
      const source = `chart bar-grouped {
        valueLabels = true
        data {
          series = "North","South"
          "Mali" = -100,10
        }
      }`
      renderBpc(container, source)
      expect(labelBox('10').right).toBeLessThanOrEqual(PLOT_WIDTH)
    })

    it('keeps the value of a bar cut by the axis range inside the chart', () => {
      renderBpc(container, mainSource('valueLabelPosition = "outside"\n horizontalRangeMin = -30\n horizontalRangeMax = 20'))
      expect(labelBox('30').right).toBeLessThanOrEqual(PLOT_WIDTH)
    })

    it('keeps short values with the axis, the background and sorted bars', () => {
      renderBpc(container, mainSource('showHorizontalAxis = true\n horizontalLabelPosition = "outside"\n horizontalGridStyle = "solid"\n barBackground = true\n sortMode = "within-groups"'))
      const barHeight = Number(container.querySelector('.bc-bar-grouped')!.getAttribute('height'))
      expect(barHeight).toBeGreaterThan(11)
      expect(barHeight).toBeLessThan(14)
      const texts = Array.from(container.querySelectorAll('.bc-value-label')).map(node => node.textContent)
      expect(texts).toContain('-3')
      expect(texts).toContain('0')
    })
  })

  describe('values beside category names', () => {
    const CHART_WIDTH = 600
    let rectSpy: { mockRestore: () => void }

    beforeEach(() => {
      const rect = { x: 0, y: 0, top: 0, left: 0, right: CHART_WIDTH, bottom: 400, width: CHART_WIDTH, height: 400, toJSON: () => ({}) }
      rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect)
    })
    afterEach(() => rectSpy.mockRestore())

    const namedSource = (first: string, second: string, extra = '') => `chart bar-grouped {
      valueLabels = true
      ${extra}
      data {
        series = "North","South"
        "Democratic Republic of the Congo" = ${first}
        "Central African Republic" = ${second}
      }
    }`

    function expectWritten(texts: string[]) {
      const plot = container.querySelector('.bc-value-labels')!.parentElement!
      const [plotLeft] = plot.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
      const labels = Array.from(container.querySelectorAll('.bc-value-label'))
      expect(labels.map(label => label.textContent).sort()).toEqual([...texts].sort())
      for (const label of labels) {
        const x = plotLeft + Number(label.getAttribute('x'))
        const ink = estimateTextInk(label.textContent!)
        const right = label.getAttribute('text-anchor') === 'end' ? x : x + ink
        expect(right, `end of ${label.textContent}`).toBeLessThanOrEqual(CHART_WIDTH)
      }
    }

    it('writes the values of short bars when the names take room from the plot', () => {
      renderBpc(container, namedSource('-200,12.5', '-150,11.5'))
      expectWritten(['-200', '12.5', '-150', '11.5'])
    })

    it('writes the value of a bar a little shorter than the longest one', () => {
      renderBpc(container, namedSource('-200,20', '-150,19.25'))
      expectWritten(['-200', '20', '-150', '19.25'])
    })

    it('writes a value too long for its bar past the end of it', () => {
      renderBpc(container, namedSource('200,18.125', '150,10'))
      expectWritten(['200', '18.125', '150', '10'])
    })

    it('writes the values of short bars beside a legend on the left', () => {
      renderBpc(container, namedSource('-200,15.5', '-150,14.5', 'legendPosition = "left"'))
      expectWritten(['-200', '15.5', '-150', '14.5'])
    })

    it('writes the values of short bars when only their series has labels', () => {
      const data = {
        labels: ['Democratic Republic of the Congo', 'Central African Republic'],
        values: [],
        series: [{ name: 'North', values: [-200, -150] }, { name: 'South', values: [12.5, 11.5] }],
      }
      render(container, data, { valueLabels: false, seriesOverrides: [{ name: 'South', valueLabels: true }] })
      expectWritten(['12.5', '11.5'])
    })
  })
})
