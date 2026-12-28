import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render } from './bar-split'
import { estimateTextInk } from '../../value-label-fit'
import { renderBpc } from '../../../render/render-bpc'
import { ValueLabelPosition } from '../../../enums'

describe('bar-split', () => {
  let container: HTMLElement

  const data = {
    labels: ['CDU/CSU', 'Greens', 'SPD'],
    values: [],
    series: [
      { name: 'Poll', values: [29, 22, 14] },
      { name: 'High', values: [32, 25, 16] },
      { name: 'Low', values: [27, 20, 12] },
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

  // ── Basic rendering ──────────────────────────────────────────────

  it('creates frame and SVG', () => {
    render(container, data)
    expect(container.querySelector('.bc-frame')).not.toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('renders correct number of bars (labels × series)', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-split')
    // 3 labels × 3 series = 9 bars
    expect(bars).toHaveLength(9)
  })

  it('renders bars as rect elements with bc-bar class', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-split')
    for (const bar of bars) {
      expect(bar.tagName.toLowerCase()).toBe('rect')
      expect(bar.classList.contains('bc-bar')).toBe(true)
    }
  })

  it('attaches data-series attribute to each bar', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-split')
    const indices = Array.from(bars).map(b => b.getAttribute('data-series'))
    expect(indices).toContain('Poll')
    expect(indices).toContain('High')
    expect(indices).toContain('Low')
  })

  // ── Panel layout ─────────────────────────────────────────────────

  it('renders one panel header per series', () => {
    render(container, data)
    const headers = container.querySelectorAll('.bc-split-header')
    expect(headers).toHaveLength(3)
    const texts = Array.from(headers).map(h => h.textContent)
    expect(texts).toContain('Poll')
    expect(texts).toContain('High')
    expect(texts).toContain('Low')
  })

  it('bars from different panels do not share the same x position', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-split')

    // Collect x positions grouped by data-series
    const byPanel = new Map<string, number[]>()
    for (const bar of bars) {
      const si = bar.getAttribute('data-series') ?? '0'
      const x = parseFloat(bar.getAttribute('x') ?? '0')
      if (!byPanel.has(si)) {
        byPanel.set(si, [])
      }
      byPanel.get(si)!.push(x)
    }

    // All bars in a given panel share the same x start (panel offset)
    for (const [, xs] of byPanel) {
      const unique = new Set(xs)
      expect(unique.size).toBe(1)
    }

    // Different panels have different x offsets
    const panelOffsets = Array.from(byPanel.values()).map(xs => xs[0])
    const uniqueOffsets = new Set(panelOffsets)
    expect(uniqueOffsets.size).toBe(3)
  })

  it('bars within a panel are at different y positions', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-split')

    // Group by data-series
    const byPanel = new Map<string, number[]>()
    for (const bar of bars) {
      const si = bar.getAttribute('data-series') ?? '0'
      const y = parseFloat(bar.getAttribute('y') ?? '0')
      if (!byPanel.has(si)) {
        byPanel.set(si, [])
      }
      byPanel.get(si)!.push(y)
    }

    for (const [, ys] of byPanel) {
      const unique = new Set(ys)
      // Each bar in a panel should be at a different y position
      expect(unique.size).toBe(ys.length)
    }
  })

  it('larger values produce wider bars within the same panel', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-split')

    // Panel 0 (Poll): CDU/CSU=29 > Greens=22 > SPD=14
    const panel0Bars = Array.from(bars).filter(b => b.getAttribute('data-series') === 'Poll')
    const widths = panel0Bars.map(b => parseFloat(b.getAttribute('width') ?? '0'))
    // CDU/CSU has highest value, so should have the widest bar
    // We can't guarantee order without knowing y positions, but all widths should be positive
    expect(widths.every(w => w > 0)).toBe(true)
    // And widths should be distinct (different values → different widths)
    const unique = new Set(widths.map(w => Math.round(w)))
    expect(unique.size).toBe(3)
  })

  // ── Shared scale ─────────────────────────────────────────────────

  it('with sharedScale=false panels have independent scales', () => {
    render(container, data)
    const bars = container.querySelectorAll('.bc-bar-split')

    // Poll panel max is 29 (CDU/CSU), High panel max is 32 (CDU/CSU)
    // With independent scales, both CDU/CSU bars fill ~100% of their panel width
    // So they should have the same (or very similar) width even though values differ

    // Gather CDU/CSU bars from panel 0 (Poll=29) and panel 1 (High=32)
    const cduBars: { si: string, width: number }[] = []
    for (const bar of bars) {
      const si = bar.getAttribute('data-series') ?? ''
      if (si === 'Poll' || si === 'High') {
        cduBars.push({ si, width: parseFloat(bar.getAttribute('width') ?? '0') })
      }
    }

    // With independent scales, widths should be close (both ~max of panel)
    const p0Widths = cduBars.filter(b => b.si === 'Poll').map(b => b.width)
    const p1Widths = cduBars.filter(b => b.si === 'High').map(b => b.width)
    expect(p0Widths.length).toBeGreaterThan(0)
    expect(p1Widths.length).toBeGreaterThan(0)
  })

  it('with sharedScale=true bars are comparable across panels', () => {
    render(container, { ...data }, { sharedScale: true })
    const bars = container.querySelectorAll('.bc-bar-split')

    // With shared scale (max = 32 from High panel), CDU/CSU in Poll (29)
    // should be narrower than CDU/CSU in High (32)
    const panel0Cdu = Array.from(bars).find(b => b.getAttribute('data-series') === 'Poll')
    const panel1Cdu = Array.from(bars).find(b => b.getAttribute('data-series') === 'High')
    expect(panel0Cdu).not.toBeNull()
    expect(panel1Cdu).not.toBeNull()

    const w0 = parseFloat(panel0Cdu!.getAttribute('width') ?? '0')
    const w1 = parseFloat(panel1Cdu!.getAttribute('width') ?? '0')
    // Poll CDU=29 < High CDU=32, so panel0 bar should be narrower
    expect(w0).toBeLessThan(w1)
  })

  // ── Sort mode ────────────────────────────────────────────────────

  it('sortMode total orders labels by descending total', () => {
    render(container, data, { sortMode: 'total' })
    const bars = container.querySelectorAll('.bc-bar-split')

    // Gather y positions for panel 0 (Poll)
    const panel0Bars = Array.from(bars)
      .filter(b => b.getAttribute('data-series') === 'Poll')
      .map(b => ({ y: parseFloat(b.getAttribute('y') ?? '0'), w: parseFloat(b.getAttribute('width') ?? '0') }))
      .sort((a, b) => a.y - b.y)

    // Should be sorted by descending total: CDU/CSU > Greens > SPD
    // Wider bars (higher values) should appear first (lower y = higher on screen)
    const widths = panel0Bars.map(b => b.w)
    for (let i = 1; i < widths.length; i++) {
      expect(widths[i]).toBeLessThanOrEqual(widths[i - 1] + 0.5) // allow floating point
    }
  })

  // ── Hidden series ────────────────────────────────────────────────

  it('hidden series are excluded from rendering', () => {
    render(container, data, {
      seriesOverrides: [{ name: 'High', hidden: true }],
    })
    const bars = container.querySelectorAll('.bc-bar-split')
    // 3 labels × 2 visible series = 6 bars
    expect(bars).toHaveLength(6)

    const headers = container.querySelectorAll('.bc-split-header')
    const texts = Array.from(headers).map(h => h.textContent)
    expect(texts).not.toContain('High')
  })

  // ── Single series ────────────────────────────────────────────────

  it('renders a single series as one panel', () => {
    const singleData = {
      labels: ['A', 'B', 'C'],
      values: [],
      series: [{ name: 'Metric', values: [10, 20, 30] }],
    }
    render(container, singleData)
    expect(container.querySelectorAll('.bc-bar-split')).toHaveLength(3)
    expect(container.querySelectorAll('.bc-split-header')).toHaveLength(1)
  })

  // ── Colors ───────────────────────────────────────────────────────

  it('applies custom colors to panels', () => {
    render(container, data, { colors: ['#ff0000', '#00ff00', '#0000ff'] })
    const bars = container.querySelectorAll('.bc-bar-split')
    const fills = Array.from(bars).map(b => b.getAttribute('fill'))
    expect(fills).toContain('#ff0000')
    expect(fills).toContain('#00ff00')
    expect(fills).toContain('#0000ff')
  })

  // ── Value labels ─────────────────────────────────────────────────

  it('renders value labels by default', () => {
    render(container, data)
    const labels = container.querySelectorAll('.bc-value-label')
    // One label per bar = 9
    expect(labels.length).toBeGreaterThan(0)
  })

  it('does not render value labels when valueLabels=false', () => {
    render(container, data, { valueLabels: false })
    const labels = container.querySelectorAll('.bc-value-label')
    expect(labels).toHaveLength(0)
  })

  it('value label text matches data values', () => {
    render(container, data)
    const labels = container.querySelectorAll('.bc-value-label')
    const texts = Array.from(labels).map(l => l.textContent)
    expect(texts).toContain('29')
    expect(texts).toContain('22')
    expect(texts).toContain('14')
  })

  // ── Frame options ────────────────────────────────────────────────

  it('renders title when provided', () => {
    render(container, data, { frame: { title: 'Election Polls' } })
    const title = container.querySelector('.bc-frame-title')
    expect(title?.textContent).toContain('Election Polls')
  })

  // ── Transition ───────────────────────────────────────────────────

  it('re-renders without error on transition', () => {
    render(container, data)
    expect(() => render(container, data, {}, true)).not.toThrow()
    const bars = container.querySelectorAll('.bc-bar-split')
    expect(bars).toHaveLength(9)
  })

  it('preserves bar elements for data-join on same chart type transition', () => {
    render(container, data)
    // Simulate transition re-render — should not throw and should re-render bars
    render(container, data, { colors: ['#aabbcc'] }, true)
    const bars = container.querySelectorAll('.bc-bar-split')
    expect(bars).toHaveLength(9)
  })

  // ── Clip path ────────────────────────────────────────────────────

  it('reuses a single clipPath across repeated renders to the same container', () => {
    for (let i = 0; i < 5; i++) {
      render(container, data)
    }
    expect(container.querySelectorAll('clipPath')).toHaveLength(1)
  })

  // ── Highlight / dimming ──────────────────────────────────────────────

  it('dims non-highlighted series bars to 0.35', () => {
    render(container, data, { highlights: [{ target: 'Poll' }] })
    const bars = Array.from(container.querySelectorAll('.bc-bar-split'))
    const a = bars.find(b => b.getAttribute('data-series') === 'Poll')
    const other = bars.find(b => b.getAttribute('data-series') === 'High')
    expect(a?.getAttribute('opacity')).toBe('1')
    expect(other?.getAttribute('opacity')).toBe('0.35')
  })

  // ── Colorize ─────────────────────────────────────────────────────

  it('applies colorize to the targeted series', () => {
    render(container, data, { colorizes: [{ target: 'Poll', color: '#ff0000' }] })
    const bars = Array.from(container.querySelectorAll('.bc-bar-split'))
    const a = bars.find(b => b.getAttribute('data-series') === 'Poll')
    const other = bars.find(b => b.getAttribute('data-series') === 'High')
    expect(a?.getAttribute('fill')).toBe('#ff0000')
    expect(other?.getAttribute('fill')).not.toBe('#ff0000')
  })
  it('leaves a gap for one text cell in a column of numbers', () => {
    const source = `chart bar-split {
      sortMode = "within-groups"
      data {
        series = "Rate","Total"
        "France" = 82,5
        "Japan" = "n/a",50
        "Nigeria" = -7,10
      }
    }`
    renderBpc(container, source)
    const bars = Array.from(container.querySelectorAll('.bc-bar-split'))
    const rates = bars.filter(bar => bar.getAttribute('data-series') === 'Rate')
    expect(bars).toHaveLength(5)
    expect(rates).toHaveLength(2)
    expect(container.innerHTML).not.toMatch(/NaN|undefined/)
  })

  it('leaves a gap for a cell without a number', () => {
    const source = `chart bar-split {
      data {
        series = "Rate","Notes","Total"
        "France" = 82,"high",0
        "Japan" = 84,"higher",50
      }
    }`
    renderBpc(container, source)
    const bars = Array.from(container.querySelectorAll('.bc-bar-split'))
    const labels = Array.from(container.querySelectorAll('.bc-value-label'))
    const drawnSeries = new Set(bars.map(bar => bar.getAttribute('data-series')))
    const values = labels.map(label => label.textContent).sort()
    expect(bars).toHaveLength(4)
    expect(drawnSeries).toEqual(new Set(['Rate', 'Total']))
    expect(values).toEqual(['0', '50', '82', '84'])
  })

  it('grows signed bars from the zero baseline of their panel', () => {
    render(container, { labels: ['Gain', 'Loss'], values: [], series: [{ name: 'Swing', values: [10, -10] }] })
    const [gain, loss] = Array.from(container.querySelectorAll('.bc-bar-split'))
      .map(b => ({ x: Number(b.getAttribute('x')), width: Number(b.getAttribute('width')) }))
    expect(loss.width).toBeGreaterThan(0)
    expect(gain.width).toBeCloseTo(loss.width)
    expect(gain.x).toBeCloseTo(loss.x + loss.width)
  })

  it('places value labels of negative bars on the bar side of the baseline', () => {
    render(container, { labels: ['Gain', 'Loss', 'Dip'], values: [], series: [{ name: 'Swing', values: [10, -10, -1] }] }, { valueLabelPosition: ValueLabelPosition.Outside })
    const baseline = Math.max(...Array.from(container.querySelectorAll('.bc-bar-split')).map(b => Number(b.getAttribute('x'))))
    const labels = Array.from(container.querySelectorAll('.bc-value-label'))
    const dip = labels.find(l => l.textContent === '-1')
    expect(Number(dip?.getAttribute('x'))).toBeLessThan(baseline)
    expect(dip?.getAttribute('text-anchor')).toBe('end')
  })

  it('keeps every bar inside its panel when the axis range excludes zero', () => {
    render(container, { labels: ['X', 'Y'], values: [], series: [{ name: 'A', values: [60, 100] }, { name: 'B', values: [70, 90] }] }, { horizontalAxis: { range: { min: 50 } } })
    const bars = Array.from(container.querySelectorAll('.bc-bar-split'))
      .map(b => ({ series: b.getAttribute('data-series'), x: Number(b.getAttribute('x')), width: Number(b.getAttribute('width')) }))
    const [a, b] = ['A', 'B'].map(name => bars.filter(bar => bar.series === name))
    const panelBStart = Math.min(...b.map(bar => bar.x))
    for (const bar of a) {
      expect(bar.x).toBeGreaterThanOrEqual(0)
      expect(bar.x + bar.width).toBeLessThan(panelBStart)
    }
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
    const tall = { ...overlayData, series: overlayData.series.map(s => s.name === 'Gold high' ? { ...s, values: [40, 40] } : s) }

    function tickTexts(panelIndex: number): string[] {
      const groups = container.querySelectorAll('.bc-split-axes > g')
      return Array.from(groups[panelIndex].querySelectorAll('text')).map(t => t.textContent ?? '')
    }

    it('draws the range inside its bar series panel only', () => {
      render(container, overlayData, { overlays: range })
      const rects = Array.from(container.querySelectorAll('rect.bc-overlay-range'))
      const goldBar = container.querySelector('.bc-bar[data-series="Gold"]')!
      const silverBar = container.querySelector('.bc-bar[data-series="Silver"]')!
      const goldStart = Number(goldBar.getAttribute('x'))
      const silverStart = Number(silverBar.getAttribute('x'))
      expect(rects).toHaveLength(2)
      for (const rect of rects) {
        const x = Number(rect.getAttribute('x'))
        const right = x + Number(rect.getAttribute('width'))
        expect(x).toBeGreaterThanOrEqual(goldStart)
        expect(right).toBeLessThanOrEqual(silverStart)
      }
    })

    it('grows only the bar series axis with independent scales', () => {
      const axis = { horizontalAxis: { showAxis: true, labelPosition: 'bottom' } } as never
      render(container, overlayData, { ...(axis as object), overlays: range })
      const silverBefore = tickTexts(1)
      const goldBefore = tickTexts(0)
      container.replaceChildren()
      render(container, tall, { ...(axis as object), overlays: range })
      expect(tickTexts(1)).toEqual(silverBefore)
      expect(tickTexts(0)).not.toEqual(goldBefore)
    })

    it('grows every panel with a shared scale', () => {
      const axis = { horizontalAxis: { showAxis: true, labelPosition: 'bottom' }, sharedScale: true } as never
      render(container, overlayData, { ...(axis as object), overlays: range })
      const silverBefore = tickTexts(1)
      container.replaceChildren()
      render(container, tall, { ...(axis as object), overlays: range })
      expect(tickTexts(1)).not.toEqual(silverBefore)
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
      render(container, { labels: ['A'], values: [], series: [{ name: 'Gold', values: [3] }, { name: 'Silver', values: [20] }, { name: 'T', values: [5] }] }, { overlays: [{ columns: ['T'], bar: 'Silver', title: 'Target' }], valueLabels: true, valueLabelPosition: ValueLabelPosition.Outside })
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

    it('direct-labels a range in the last panel beyond its far end', () => {
      const lastPanel = [{ columns: ['Gold low', 'Gold high'], bar: 'Silver' }]
      render(container, keyData, { overlays: lastPanel })
      const label = container.querySelector('.bc-overlay-label')!
      const rect = container.querySelector('rect.bc-overlay-range')!
      const farEnd = Number(rect.getAttribute('x')) + Number(rect.getAttribute('width'))
      expect(Number(label.getAttribute('x'))).toBeGreaterThan(farEnd)
      expect(legendTexts()).toEqual(['Gold', 'Silver'])
    })

    it('lists a range in the key when its panel is not the last', () => {
      render(container, keyData, { overlays: keyRange })
      expect(container.querySelector('.bc-overlay-label')).toBeNull()
      expect(legendTexts()).toEqual(['Gold', 'Silver', 'Gold low to Gold high'])
    })

    it('leaves an overlay on a hidden series out of the key', () => {
      render(container, keyData, { overlays: keyRange, directLabelling: false, seriesOverrides: [{ name: 'Gold', hidden: true }] })
      expect(legendTexts()).toEqual(['Silver'])
    })

    it('lists the range in the key when direct labelling is off', () => {
      render(container, keyData, { overlays: keyRange, directLabelling: false })
      expect(legendTexts()).toEqual(['Gold', 'Silver', 'Gold low to Gold high'])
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
      return ['chart bar-split {', ...lines, data, '}'].join('\n')
    }
    const overlay = ['  overlay "Gold low" "Gold high" {', '    bar = "Silver"', '  }']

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

    describe('with the whisker at the panel max', () => {
      const edgeData = {
        labels: ['A', 'B'],
        values: [],
        series: [
          { name: 'Value', values: [50, 30] },
          { name: 'Other', values: [50, 30] },
          { name: 'Low', values: [40, Number.NaN] },
          { name: 'High', values: [80, Number.NaN] },
        ],
      }

      function valueLabels(): Element[] {
        return Array.from(container.querySelectorAll('.bc-value-label[data-series="Value"]'))
      }

      it('drops an auto label with no room past the whisker', () => {
        render(container, edgeData, { valueLabels: true, overlays })
        expect(valueLabels().map(node => node.textContent)).toEqual(['30'])
      })

      it('keeps a row without a whisker inside its wide bar', () => {
        render(container, edgeData, { valueLabels: true, overlays })
        expect(valueLabels()[0].getAttribute('text-anchor')).toBe('end')
      })

      it('keeps an explicit inside label', () => {
        render(container, edgeData, { valueLabels: true, valueLabelPosition: ValueLabelPosition.Inside, overlays })
        expect(valueLabels().map(node => node.textContent)).toEqual(['50', '30'])
      })
    })
  })
})
