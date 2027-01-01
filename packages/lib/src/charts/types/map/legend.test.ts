import * as d3 from 'd3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Anchor } from '../../../enums'
import { measureTextWidth } from '../../text-measure'
import type { ChartOptions } from '../../types'
import { buildColorScale, type ColorScaleSpec } from './color-scale'
import type { LegendContext } from './context'
import { colorLegendEntries, drawColorLegend, drawSizeLegend, layoutLegends, resolveLegendPosition, type ColorLegendOptions } from './legend'
import type { SymbolShapeName } from './symbol-shapes'

// The canvas stub of the test setup gives bold text the width of regular text.
vi.mock('../../text-measure', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../text-measure')>()
  const weightAware: typeof measureTextWidth = (text, fontSizePx, fontWeight) => {
    const width = original.measureTextWidth(text, fontSizePx)
    return fontWeight === 600 ? width * 1.5 : width
  }
  return { ...original, measureTextWidth: weightAware }
})

const COLORS = ['#ffffff', '#000000']
const VALUES = [10, 20, 30]
const WIDTH = 600
const HEIGHT = 400
const NO_INSET = { top: 0, right: 0, bottom: 0, left: 0 }

function scaleOf(values: (number | string)[], spec: Partial<ColorScaleSpec> = {}) {
  return buildColorScale(values, { kind: 'sequential', steps: 'quantize', classes: 2, colors: COLORS, ...spec })
}

describe('colorLegendEntries', () => {
  it('lists one entry per bin, then No data', () => {
    const entries = colorLegendEntries(scaleOf(VALUES), { noData: true })
    expect(entries.map(entry => entry.key)).toEqual(['0', '1', 'no-data'])
    expect(entries.map(entry => entry.label)).toEqual(['10 – 20', '20 – 30', 'No data'])
  })

  it('formats the bin edges with the number format', () => {
    const [first] = colorLegendEntries(scaleOf(VALUES), { numberFormat: '|.1f|%', noData: false })
    expect(first.label).toBe('10.0% – 20.0%')
  })

  it('gives computed edges the decimals of the data', () => {
    const labelsOf = (values: number[]) => {
      const scale = scaleOf(values, { classes: 3 })
      const entries = colorLegendEntries(scale, { noData: false })
      return entries.map(entry => entry.label)
    }
    expect(labelsOf([0, 4, 10])).toEqual(['0 – 4', '4 – 7', '7 – 10'])
    expect(labelsOf([60, 67.7, 84])).toEqual(['60.0 – 68.0', '68.0 – 76.0', '76.0 – 84.0'])
  })

  it('writes the breaks of the author as they are', () => {
    const scale = scaleOf([1, 5000], { steps: 'custom', breaks: [12.345, 1234.5] })
    const labels = colorLegendEntries(scale, { noData: false }).map(entry => entry.label)
    expect(labels).toEqual(['1 – 12.345', '12.345 – 1,234.5', '1,234.5 – 5,000'])
  })

  it('writes a bin holding a single value once', () => {
    const [only] = colorLegendEntries(scaleOf([5]), { noData: false })
    expect(only.label).toBe('5')
  })

  it('prefixes the keys, so that each legend covers its own marks', () => {
    const entries = colorLegendEntries(scaleOf(VALUES), { noData: true, keyPrefix: 'symbols-0-' })
    expect(entries.map(entry => entry.key)).toEqual(['symbols-0-0', 'symbols-0-1', 'symbols-0-no-data'])
  })

  it('lists the categories', () => {
    const entries = colorLegendEntries(scaleOf(['Red', 'Blue'], { kind: 'categorical' }), { noData: false })
    expect(entries).toEqual([
      { key: 'Red', label: 'Red', color: '#ffffff' },
      { key: 'Blue', label: 'Blue', color: '#000000' },
    ])
  })
})

describe('layoutLegends', () => {
  let svg: SVGSVGElement

  beforeEach(() => {
    document.body.replaceChildren()
    svg = d3.select(document.body).append('svg').node()!
  })

  function legendContext(options: ChartOptions, width = WIDTH): LegendContext {
    const legend = d3.select(svg).append('g').node()!
    const config = { layers: [] } as unknown as LegendContext['config']
    const data = { labels: [], values: [] }
    return { svg, legend, width, height: HEIGHT, basemap: undefined, data, config, options }
  }

  function layout(options: ChartOptions, legends: Partial<ColorLegendOptions>[] = [{}], width?: number) {
    const ctx = legendContext(options, width)
    for (const legendOptions of legends) {
      drawColorLegend(ctx, scaleOf(VALUES), { noData: true, ...legendOptions })
    }
    return layoutLegends(ctx)
  }

  const background = () => svg.querySelector('rect.bc-map__legend__background')

  function origins(): [number, number][] {
    const blocks = [...svg.querySelectorAll('.bc-map__legend__block')]
    return blocks.map((block) => {
      const [x, y] = block.getAttribute('transform')!.match(/-?[\d.]+/g)!
      return [Number(x), Number(y)]
    })
  }

  function backgroundBox() {
    const [x, y, width, height] = ['x', 'y', 'width', 'height'].map(name => Number(background()!.getAttribute(name)))
    return { left: x, top: y, right: x + width, bottom: y + height }
  }

  it.each(['top', 'bottom', 'left', 'right'] as const)('reserves room on the %s side only', (legendPosition) => {
    const { [legendPosition]: reserved, ...others } = layout({ legendPosition })
    expect(reserved).toBeGreaterThanOrEqual(20)
    expect(Object.values(others)).toEqual([0, 0, 0])
    expect(background()).toBeNull()
  })

  it('side positions reserve space so the legend never overlaps the map', () => {
    const left = layout({ legendPosition: 'left' })
    const right = layout({ legendPosition: 'right' })
    const [[leftX], [rightX]] = origins()
    expect(leftX).toBeLessThan(0)
    expect(leftX).toBeGreaterThanOrEqual(-left.left)
    expect(rightX).toBeGreaterThan(WIDTH - right.right)
  })

  it.each([
    ['top-left', [0, WIDTH / 2], [0, HEIGHT / 2]],
    ['top-right', [WIDTH / 2, WIDTH], [0, HEIGHT / 2]],
    ['bottom-left', [0, WIDTH / 2], [HEIGHT / 2, HEIGHT]],
    ['bottom-right', [WIDTH / 2, WIDTH], [HEIGHT / 2, HEIGHT]],
  ] as const)('%s floats the legend over the map with a background', (legendPosition, [minX, maxX], [minY, maxY]) => {
    expect(layout({ legendPosition }, [{ title: 'Rate' }])).toEqual(NO_INSET)
    const box = backgroundBox()
    expect(box.left).toBeGreaterThan(minX)
    expect(box.right).toBeLessThan(maxX)
    expect(box.top).toBeGreaterThan(minY)
    expect(box.bottom).toBeLessThan(maxY)
    const [[x, y]] = origins()
    expect(x).toBeGreaterThan(box.left)
    expect(y).toBeGreaterThan(box.top)
  })

  it.each(['top', 'bottom', 'left', 'right', 'top-left', 'bottom-right'] as const)('several legends stack without overlapping (%s)', (legendPosition) => {
    layout({ legendPosition }, [{ title: 'First' }, { title: 'Second' }])
    const [first, second] = origins()
    expect(second[0]).toBe(first[0])
    expect(second[1]).toBeGreaterThanOrEqual(first[1] + 40)
  })

  it('reserves room for every legend of the stack', () => {
    const single = layout({}, [{ title: 'First' }])
    const stacked = layout({}, [{ title: 'First' }, { title: 'Second' }])
    expect(stacked.top).toBeGreaterThanOrEqual(single.top + 40)
  })

  it.each(['top', 'bottom', 'left', 'right', 'top-left', 'bottom-right'] as const)('leaves out a %s legend taller than its room', (legendPosition) => {
    const legends = Array.from({ length: 8 }, (_, index) => ({ title: `Legend ${index}` }))
    expect(layout({ legendPosition }, legends)).toEqual(NO_INSET)
    expect(origins()).toEqual([])
    expect(background()).toBeNull()
  })

  it('the anchor moves a side legend along the map', () => {
    layout({ legendPosition: 'left', legendAnchor: Anchor.Start })
    layout({ legendPosition: 'left', legendAnchor: Anchor.End })
    const [start, end] = origins()
    expect(start[1]).toBe(0)
    expect(end[1]).toBe(HEIGHT - 60)
  })

  it('reserves an extra row for the title', () => {
    const plain = layout({})
    const titled = layout({}, [{ title: 'Rate' }])
    expect(titled.top).toBeGreaterThan(plain.top)
  })

  it('reserves the bold width of the title beside the map', () => {
    const title = 'Life expectancy'
    const inset = layout({ legendPosition: 'right' }, [{ title }])
    expect(inset.right).toBeGreaterThanOrEqual(measureTextWidth(title, 12, 600))
  })

  describe('size legend', () => {
    const sizeLegends = () => [...svg.querySelectorAll('.bc-map__legend__size')]
    const labelYs = () => [...svg.querySelectorAll('.bc-map__legend__size text')].map(text => Number(text.getAttribute('y')))

    function layoutSizes(options: ChartOptions, maxRadius: number, title?: string, shape: SymbolShapeName = 'circle') {
      const ctx = legendContext(options)
      const radius = (value: number) => maxRadius * Math.sqrt(value / 8)
      drawSizeLegend(ctx, [1, 4, 8], radius, { title, shape })
      return layoutLegends(ctx)
    }

    it('reserves room for the largest circle and its title', () => {
      expect(layoutSizes({}, 30).top).toBeGreaterThanOrEqual(60)
      expect(layoutSizes({}, 30, 'People').top).toBeGreaterThanOrEqual(80)
    })

    it('reserves the height of the tallest spike, and no more width than it needs', () => {
      expect(layoutSizes({}, 30, undefined, 'spike').top).toBeGreaterThanOrEqual(120)
      const circles = layoutSizes({ legendPosition: 'right' }, 30)
      const spikes = layoutSizes({ legendPosition: 'right' }, 30, undefined, 'spike')
      expect(circles.right - spikes.right).toBeCloseTo(60 - 7)
    })

    it('rests every spike on the same base', () => {
      layoutSizes({}, 30, undefined, 'spike')
      const spikes = [...svg.querySelectorAll('.bc-map__legend__size path')]
      const bases = spikes.map(spike => spike.getAttribute('transform'))
      expect(bases).toEqual(Array(3).fill('translate(3.5,120)'))
    })

    it('keeps the values readable when the circles are small', () => {
      const inset = layoutSizes({}, 4)
      const [first, second, third] = labelYs()
      expect(second - first).toBeGreaterThanOrEqual(12)
      expect(third - second).toBeGreaterThanOrEqual(12)
      expect(inset.top).toBeGreaterThan(third - first)
    })

    it('follows the anchor along the map', () => {
      layoutSizes({ legendAnchor: Anchor.Start }, 30)
      layoutSizes({ legendAnchor: Anchor.End }, 30)
      const lefts = sizeLegends().map((group) => {
        const [x] = group.getAttribute('transform')!.match(/-?[\d.]+/g)!
        return Number(x)
      })
      expect(lefts[0]).toBe(0)
      expect(lefts[1]).toBeGreaterThan(WIDTH / 2)
    })

    it('draws nothing without a value', () => {
      const ctx = legendContext({})
      drawSizeLegend(ctx, [], () => 0, { title: 'People', shape: 'circle' })
      expect(layoutLegends(ctx)).toEqual(NO_INSET)
    })
  })

  it('reserves nothing when there is nothing to explain', () => {
    const ctx = legendContext({ legendPosition: 'top-left' })
    drawColorLegend(ctx, scaleOf([]), { title: 'Rate', noData: false })
    expect(layoutLegends(ctx)).toEqual(NO_INSET)
    expect(ctx.legend.childElementCount).toBe(0)
  })

  it.each(['left', 'right', 'top-left', 'bottom-right'] as const)('on a container narrower than 480 px a %s legend reflows above the map', (legendPosition) => {
    const inset = layout({ legendPosition }, [{}], 479)
    expect(inset.top).toBeGreaterThan(0)
    expect({ ...inset, top: 0 }).toEqual(NO_INSET)
    expect(background()).toBeNull()
  })
})

describe('resolveLegendPosition', () => {
  it('only keeps top and bottom on a narrow container', () => {
    expect(resolveLegendPosition('right', 479)).toBe('top')
    expect(resolveLegendPosition('right', 480)).toBe('right')
    expect(resolveLegendPosition('bottom-left', 479)).toBe('top')
    expect(resolveLegendPosition('bottom', 300)).toBe('bottom')
  })

  it('falls back to the top', () => {
    expect(resolveLegendPosition(undefined, 600)).toBe('top')
    expect(resolveLegendPosition('middle', 600)).toBe('top')
  })
})
