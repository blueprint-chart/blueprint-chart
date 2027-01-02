import { describe, expect, it } from 'vitest'
import * as d3 from 'd3'
import chroma from 'chroma-js'
import { checkCvdColors } from '../../colorblind'
import { DEFAULT_COLORS, listPalettes, resolvePalette } from '../../palettes'
import { buildColorScale, colorScaleSpec } from './color-scale'
import type { ColorScale, ColorScaleSpec } from './color-scale'
import { NO_DATA_FILL } from './legend'

const NEUTRAL = '#dededa'
const DARK_NEUTRAL = '#2a2a2a'
const PAGE = '#ffffff'
const DARK_PAGE = '#1c1c1c'
const DARK_NO_DATA = '#111111'
const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 100]
const seq: ColorScaleSpec = { kind: 'sequential', steps: 'quantile', classes: 5, colors: ['#eee', '#00f'] }
const div: ColorScaleSpec = { ...seq, kind: 'diverging', midpoint: 0, colors: ['#b2182b', NEUTRAL, '#2166ac'] }

function edges(scale: ColorScale): number[][] {
  return scale.bins.map(bin => [bin.from, bin.to])
}

function isReddish(color: string | undefined): boolean {
  const [red, , blue] = chroma(color ?? '').rgb()
  return red > blue
}

describe('buildColorScale', () => {
  it('quantize makes equal intervals', () => {
    const scale = buildColorScale(v, { ...seq, steps: 'quantize', classes: 3 })
    expect(edges(scale)).toEqual([[1, 34], [34, 67], [67, 100]])
  })

  it('quantile puts about the same count in each bin', () => {
    const scale = buildColorScale(v, seq)
    const colors = v.map(value => scale.color(value))
    const counts = scale.bins.map(bin => colors.filter(color => color === bin.color).length)
    expect(counts).toEqual([2, 2, 2, 2, 2])
  })

  it('quantile keeps tied values apart from the rest', () => {
    const scale = buildColorScale([0, 0, 0, 0, 0, 0, 0, 5], seq)
    expect(scale.bins).toHaveLength(2)
    expect(scale.color(0)).not.toBe(scale.color(5))
  })

  it('natural breaks isolate the outlier', () => {
    const scale = buildColorScale(v, { ...seq, steps: 'natural', classes: 2 })
    expect(scale.bins).toHaveLength(2)
    expect(scale.color(9)).toBe(scale.color(1))
    expect(scale.color(9)).not.toBe(scale.color(100))
  })

  it('natural breaks find the clusters of a large column', () => {
    const values = d3.range(6000).map(index => (index % 3) * 1000 + (index % 7))
    const scale = buildColorScale(values, { ...seq, steps: 'natural', classes: 3 })
    expect(edges(scale)).toEqual([[0, 503], [503, 1503], [1503, 2006]])
  })

  it('custom breaks are used as given', () => {
    const scale = buildColorScale(v, { ...seq, steps: 'custom', breaks: [50, 5] })
    expect(edges(scale)).toEqual([[1, 5], [5, 50], [50, 100]])
  })

  it('custom breaks beyond the data extend the outer bins', () => {
    const scale = buildColorScale([12, 18], { ...seq, steps: 'custom', breaks: [0, 10, 20, 30] })
    expect(edges(scale)).toEqual([[0, 10], [10, 20], [20, 30]])
    expect(scale.color(12)).toBe(scale.bins[1].color)
  })

  it('custom breaks keep their colors when the data changes', () => {
    const spec: ColorScaleSpec = { ...seq, steps: 'custom', breaks: [5, 50] }
    const wide = buildColorScale([1, 100], spec)
    const low = buildColorScale([1, 40], spec)
    const high = buildColorScale([10, 100], spec)
    expect(edges(low)).toEqual([[1, 5], [5, 50]])
    expect(edges(high)).toEqual([[5, 50], [50, 100]])
    expect(low.color(30)).toBe(wide.color(30))
    expect(high.color(30)).toBe(wide.color(30))
  })

  it('custom breaks equal to the only value leave one bin', () => {
    const scale = buildColorScale([7, 7], { ...seq, steps: 'custom', breaks: [7] })
    expect(edges(scale)).toEqual([[7, 7]])
  })

  it('colors the bins from the first stop to the last', () => {
    const scale = buildColorScale(v, seq)
    expect(scale.bins[0].color).toBe('#eeeeee')
    expect(scale.bins[4].color).toBe('#0000ff')
  })

  it('continuous interpolates and exposes a ramp', () => {
    const scale = buildColorScale(v, { ...seq, steps: 'continuous' })
    expect(scale.bins).toEqual([])
    expect(scale.domain).toEqual([1, 100])
    expect(scale.color(1)).toBe('#eeeeee')
    expect(scale.color(1)).toBe(scale.ramp[0])
    expect(scale.color(100)).toBe('#0000ff')
    expect(scale.color(100)).toBe(scale.ramp.at(-1))
  })

  it('diverging centres on the midpoint', () => {
    const scale = buildColorScale([-10, 0, 30], { ...div, steps: 'continuous' })
    expect(scale.color(0)).toBe(NEUTRAL)
    expect(isReddish(scale.color(-10))).toBe(true)
    expect(isReddish(scale.color(30))).toBe(false)
  })

  it('places the neutral color of an off-centre ramp at the midpoint', () => {
    const scale = buildColorScale([-10, 30], { ...div, steps: 'continuous' })
    const middle = (scale.ramp.length - 1) / 2
    expect(isReddish(scale.ramp[0])).toBe(true)
    expect(isReddish(scale.ramp[middle])).toBe(false)
    expect(scale.ramp[middle]).not.toBe(NEUTRAL)
  })

  it('diverging bins take the hue of their side of the midpoint', () => {
    const scale = buildColorScale([-1, 1, 2, 3, 4, 5, 6, 7, 8, 9], { ...div, steps: 'custom', breaks: [0, 3, 6] })
    const sides = scale.bins.map(bin => isReddish(bin.color))
    expect(sides).toEqual([true, false, false, false])
    expect(scale.bins[3].color).toBe('#2166ac')
  })

  it('diverging bins spanning the midpoint are neutral', () => {
    const scale = buildColorScale([-3, 3], { ...div, steps: 'custom', breaks: [-1, 1] })
    expect(scale.bins.map(bin => bin.color)).toEqual(['#b2182b', NEUTRAL, '#2166ac'])
  })

  describe.each(['quantile', 'quantize', 'natural'] as const)('diverging %s classes', (steps) => {
    const spec: ColorScaleSpec = { ...div, steps }
    const changes = [-6, -2, -1, 1, 2, 3, 5, 9, 14, 20]

    it('never hold both signs', () => {
      const scale = buildColorScale(changes, spec)
      const mixed = edges(scale).filter(([from, to]) => from < 0 && to > 0)
      expect(mixed).toEqual([])
      expect(scale.bins).toHaveLength(5)
      expect(isReddish(scale.color(-1))).toBe(true)
      expect(isReddish(scale.color(1))).toBe(false)
    })

    it('break at a midpoint other than zero', () => {
      const scale = buildColorScale(v, { ...spec, midpoint: 5.5 })
      expect(scale.bins.map(bin => bin.from)).toContain(5.5)
    })

    it('stay on one side when the midpoint is beyond the values', () => {
      const scale = buildColorScale(v, spec)
      expect(edges(scale)).toEqual(edges(buildColorScale(v, { ...seq, steps })))
    })
  })

  it('leaves no class empty when it breaks at the midpoint', () => {
    const values = [-90, -80, -70, -60, 1, 50, 60, 70, 80, 90]
    const scale = buildColorScale(values, div)
    const colors = new Set(values.map(value => scale.color(value)))
    expect(colors.size).toBe(scale.bins.length)
  })

  it('keeps the single class of a diverging scale that asks for one', () => {
    const scale = buildColorScale([-6, 20], { ...div, classes: 1 })
    expect(edges(scale)).toEqual([[-6, 20]])
  })

  describe('default limits', () => {
    const rates = [60.1, 63.4, 66.5, 67.7, 70.3, 72.9, 74.2, 77.5, 80.4, 84.8]
    const decimalsIn = (value: number) => String(value).split('.')[1]?.length ?? 0

    function expectColorsToMatchLimits(scale: ColorScale, values: number[]) {
      for (const value of values) {
        const { from, to } = scale.bins.find(({ color }) => color === scale.color(value))!
        expect(value).toBeGreaterThanOrEqual(from)
        expect(value).toBeLessThanOrEqual(to)
      }
    }

    it.each(['quantile', 'quantize', 'natural'] as const)('%s limits have the precision of the data', (steps) => {
      const scale = buildColorScale(rates, { ...seq, steps })
      expect(scale.decimals).toBe(1)
      expect(scale.bins).toHaveLength(5)
      expect(Math.max(...edges(scale).flat().map(decimalsIn))).toBe(1)
      expectColorsToMatchLimits(scale, rates)
    })

    it('shorten computed numbers without moving a value to another class', () => {
      const values = rates.map(rate => rate / 7)
      const scale = buildColorScale(values, seq)
      const counts = scale.bins.map(({ color }) => values.filter(value => scale.color(value) === color).length)
      expect(scale.decimals).toBe(3)
      expect(counts).toEqual([2, 2, 2, 2, 2])
      expectColorsToMatchLimits(scale, values)
    })

    it('take more decimals when values are too close to tell apart', () => {
      const values = [0.12341, 0.12342, 0.12343, 900]
      const scale = buildColorScale(values, { ...seq, classes: 4 })
      const colors = new Set(values.map(value => scale.color(value)))
      expect(colors.size).toBe(4)
      expect(scale.decimals).toBe(5)
    })

    it('ignore the noise of computed decimals', () => {
      const noisy = 0.1 + 0.2
      const scale = buildColorScale([0.1, noisy, 0.7], { ...seq, classes: 3 })
      expect(scale.decimals).toBe(1)
      expect(scale.color(noisy)).toBe(scale.bins[1].color)
    })

    it('keep the midpoint of the author as written', () => {
      const scale = buildColorScale(v, { ...div, midpoint: 5.5 })
      expect(scale.bins.map(({ from }) => from)).toContain(5.5)
      expect(scale.decimals).toBe(1)
    })

    it('round the middle of the data when it is the midpoint', () => {
      const values = [60.1, 63.4, 70.2, 84.8]
      const spec = colorScaleSpec({ scale: 'diverging' }, DEFAULT_COLORS, values)
      expect(spec.midpoint).toBe(72.5)
      expect(buildColorScale(values, spec).decimals).toBe(1)
    })

    it('leave the breaks of the author alone', () => {
      const scale = buildColorScale([1, 100], { ...seq, steps: 'custom', breaks: [12.345, 50] })
      expect(edges(scale)).toEqual([[1, 12.345], [12.345, 50], [50, 100]])
      expect(scale.decimals).toBeUndefined()
    })
  })

  it('categorical assigns palette colors in first-seen order', () => {
    const spec: ColorScaleSpec = { ...seq, kind: 'categorical', colors: ['#111111', '#222222'] }
    const scale = buildColorScale(['a', undefined, 'b', '', 'a', 'c'], spec)
    expect(scale.categories).toEqual([
      { label: 'a', color: '#111111' },
      { label: 'b', color: '#222222' },
      { label: 'c', color: '#a0a0a0' },
    ])
    expect(scale.color('a')).toBe('#111111')
    expect(scale.color('unknown')).toBeUndefined()
    expect(scale.color('')).toBeUndefined()
    expect(scale.bins).toEqual([])
    expect(scale.domain).toEqual([0, 0])
  })

  it.each(['Blueprint', 'BlueprintBold'])('keeps the gray of the extra categories apart from "No data" and the colors of %s', (name) => {
    const colors = resolvePalette(name)!
    const labels = colors.map((_, index) => `category ${index}`)
    const scale = buildColorScale([...labels, 'extra'], { ...seq, kind: 'categorical', colors })
    const gray = scale.color('extra')!
    const [lightNoData] = NO_DATA_FILL.match(/#\w+/)!
    const others = [...colors, lightNoData, DARK_NO_DATA]
    const issues = others.flatMap(color => checkCvdColors([gray, color]))
    expect(issues).toEqual([])
  })

  it.each(['#a0a0a0', '#c79f9f'])('takes another gray for the extra categories when the palette has %s', (color) => {
    const spec: ColorScaleSpec = { ...seq, kind: 'categorical', colors: [color] }
    const scale = buildColorScale(['a', 'a', 'b', 'c'], spec)
    const [, other] = scale.categories
    expect(other.label).toBe('Other')
    expect(scale.color('c')).toBe(other.color)
    expect(checkCvdColors([color, other.color])).toEqual([])
    expect(checkCvdColors([DARK_NO_DATA, other.color])).toEqual([])
  })

  it('takes the least similar gray when the palette is close to all of them', () => {
    const spec: ColorScaleSpec = { ...seq, kind: 'categorical', colors: ['#a0a0a0', '#7c7c7c', '#454545'] }
    const scale = buildColorScale(['a', 'b', 'c', 'd', 'e'], spec)
    expect(scale.color('e')).toBe('#3d3d3d')
  })

  it.each(['Other', 'other', 'OTHER'])('puts a common category named "%s" in the group', (name) => {
    const spec: ColorScaleSpec = { ...seq, kind: 'categorical', colors: ['#111111', '#dd2222'] }
    const scale = buildColorScale([name, name, name, 'a', 'b', 'c'], spec)
    const labels = scale.categories.map(category => category.label)
    expect(labels).toEqual(['a', 'b', 'Other'])
    expect(scale.grouped).toEqual([name, 'c'])
  })

  it('puts every spelling of "Other" in one group', () => {
    const spec: ColorScaleSpec = { ...seq, kind: 'categorical', colors: ['#111111', '#dd2222'] }
    const scale = buildColorScale(['Other', 'a', 'other'], spec)
    const labels = scale.categories.map(category => category.label)
    expect(labels).toEqual(['a', 'Other'])
    expect(scale.color('Other')).toBe(scale.color('other'))
  })

  it('returns undefined for missing and non-numeric values in a numeric scale', () => {
    const scale = buildColorScale([1, undefined, 'n/a', 3], seq)
    expect(scale.color(undefined)).toBeUndefined()
    expect(scale.color('n/a')).toBeUndefined()
    expect(scale.color(Number.NaN)).toBeUndefined()
    expect(scale.domain).toEqual([1, 3])
  })

  it('survives an empty column', () => {
    const scale = buildColorScale([], seq)
    expect(scale.domain).toEqual([0, 0])
    expect(scale.bins).toEqual([])
    expect(scale.ramp.length).toBeGreaterThanOrEqual(2)
  })

  it.each(['quantize', 'quantile', 'natural'] as const)('%s never makes more bins than distinct values', (steps) => {
    const single = buildColorScale([7, 7, 7], { ...seq, steps })
    expect(edges(single)).toEqual([[7, 7]])
    expect(single.color(7)).toMatch(/^#/)
    const pair = buildColorScale([1, 2], { ...seq, steps, classes: 9 })
    expect(pair.bins).toHaveLength(2)
  })
})

describe('colorScaleSpec', () => {
  it('never builds a rainbow by default', () => {
    const spec = colorScaleSpec({}, DEFAULT_COLORS, v)
    expect(spec).toMatchObject({ kind: 'sequential', steps: 'quantile', classes: 5 })
    expect(spec.colors).toHaveLength(2)
    expect(chroma(spec.colors[0]).luminance()).toBeGreaterThan(0.8)
    expect(spec.colors[1]).toBe(DEFAULT_COLORS[0])
  })

  it('auto-picks categorical for a text column', () => {
    const spec = colorScaleSpec({}, DEFAULT_COLORS, ['a', 'b'])
    expect(spec.kind).toBe('categorical')
    expect(spec.colors).toEqual(DEFAULT_COLORS)
  })

  it.each(['sequential', 'diverging'])('keeps a text column categorical when the scale is %s', (scale) => {
    const spec = colorScaleSpec({ scale }, DEFAULT_COLORS, ['a', 'b'])
    expect(spec).toEqual(colorScaleSpec({}, DEFAULT_COLORS, ['a', 'b']))
  })

  it('auto-picks diverging when values cross zero', () => {
    const spec = colorScaleSpec({}, DEFAULT_COLORS, [-5, 3])
    expect(spec).toMatchObject({ kind: 'diverging', midpoint: 0 })
    expect(spec.colors).toEqual([DEFAULT_COLORS[0], NEUTRAL, DEFAULT_COLORS[1]])
  })

  it('keeps the neutral color apart from the page and from no data', () => {
    const [, neutral] = colorScaleSpec({}, DEFAULT_COLORS, [-5, 3]).colors
    const [noData] = NO_DATA_FILL.match(/#\w+/)!
    expect(chroma.contrast(neutral, PAGE)).toBeGreaterThan(1.3)
    expect(chroma.contrast(neutral, noData)).toBeGreaterThan(1.3)
  })

  it('reads every layer prop', () => {
    const props = { scale: 'diverging', steps: 'custom', classes: '4', breaks: '5, 50', midpoint: '20', palette: 'Egypt' }
    const [first, second] = resolvePalette('Egypt')!
    expect(colorScaleSpec(props, DEFAULT_COLORS, v)).toEqual({
      kind: 'diverging', steps: 'custom', classes: 4, breaks: [5, 50], midpoint: 20, colors: [first, NEUTRAL, second],
    })
  })

  it('reads a single numeric break', () => {
    const spec = colorScaleSpec({ steps: 'custom', breaks: 5 }, DEFAULT_COLORS, v)
    expect(spec.breaks).toEqual([5])
  })

  it('falls back to the defaults on unknown props', () => {
    const props = { scale: 'nope', steps: 'nope', classes: 0, palette: 'nope' }
    expect(colorScaleSpec(props, DEFAULT_COLORS, v)).toEqual(colorScaleSpec({}, DEFAULT_COLORS, v))
  })

  it.each(listPalettes().map(({ name, colors }) => [name, colors[0]]))('goes from low to high contrast on a dark ground, with the color of the author as is (%s)', (palette, first) => {
    const { colors } = colorScaleSpec({ palette }, DEFAULT_COLORS, v, true)
    const [low, high] = colors.map(color => chroma.contrast(color, DARK_PAGE))
    expect(colors).toContain(first)
    expect(high).toBeGreaterThan(2.5)
    expect(high / low).toBeGreaterThan(2)
  })

  const tintedPalettes = listPalettes().filter(({ colors: [first] }) => chroma.contrast(first, DARK_PAGE) >= 2.5)

  it.each(tintedPalettes.map(({ name }) => name))('keeps the dark tint apart from missing data (%s)', (palette) => {
    const { colors: [tint] } = colorScaleSpec({ palette }, DEFAULT_COLORS, v, true)
    expect(chroma.contrast(tint, DARK_NO_DATA)).toBeGreaterThan(1.4)
  })

  it.each(listPalettes().map(({ name }) => name))('keeps both sides of a diverging scale apart from its middle on a dark ground (%s)', (palette) => {
    const props = { palette, scale: 'diverging' }
    const { colors } = colorScaleSpec(props, DEFAULT_COLORS, v, true)
    const [low, middle, high] = colors
    const hasDarkEnd = [low, high].some(color => chroma.contrast(color, DARK_PAGE) < 2.5)
    if (hasDarkEnd) {
      expect(colors).toEqual(colorScaleSpec(props, DEFAULT_COLORS, v).colors)
      return
    }
    const contrasts = [low, high].map(color => chroma.contrast(color, middle))
    expect(middle).toBe(DARK_NEUTRAL)
    expect(Math.min(...contrasts)).toBeGreaterThan(2)
  })

  it('completes missing or invalid chart colors', () => {
    const diverging = colorScaleSpec({}, [DEFAULT_COLORS[0]], [-5, 3])
    expect(diverging.colors).toEqual([DEFAULT_COLORS[0], NEUTRAL, DEFAULT_COLORS[1]])
    const sequential = colorScaleSpec({}, ['not-a-color'], v)
    expect(sequential.colors[1]).toBe(DEFAULT_COLORS[0])
  })
})
