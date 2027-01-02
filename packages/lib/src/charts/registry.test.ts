import { describe, it, expect } from 'vitest'
import { registerChart, getChart, getChartOptions, listCharts } from './registry'
import type { ChartRenderer } from './types'
import { ChartType, ChartOptionType, DirectLabelMode, SortMode } from '../enums'

describe('registry', () => {
  it('lists all registered chart types', () => {
    const charts = listCharts()
    expect(charts).toContain(ChartType.BarVertical)
    expect(charts).toContain(ChartType.BarHorizontal)
    expect(charts).toContain(ChartType.Line)
    expect(charts).toContain(ChartType.LineMulti)
    expect(charts).toContain(ChartType.Donut)
    expect(charts).toContain(ChartType.Pie)
    expect(charts).toContain(ChartType.Area)
    expect(charts).toContain(ChartType.AreaStacked)
    expect(charts).toContain(ChartType.ColumnStacked)
    expect(charts).toContain(ChartType.BarStacked)
  })

  it('includes aliases in the chart list', () => {
    const charts = listCharts()
    expect(charts).toContain(ChartType.VerticalBar)
    expect(charts).toContain(ChartType.HorizontalBar)
  })

  it('getChart returns a renderer function for a known chart type', () => {
    const renderer = getChart(ChartType.BarVertical)
    expect(renderer).toBeDefined()
    expect(typeof renderer).toBe('function')
  })

  it('getChart returns undefined for an unknown chart type', () => {
    expect(getChart('nonexistent-chart')).toBeUndefined()
  })

  it('getChartOptions returns option definitions for a known chart type', () => {
    const options = getChartOptions(ChartType.BarVertical)
    expect(options.length).toBeGreaterThan(0)
    const keys = options.map(o => o.key)
    expect(keys).toContain('colors')
    expect(keys).toContain('colorPalette')
    expect(keys).toContain('autoContrast')
  })

  it('getChartOptions returns an empty array for an unknown chart type', () => {
    expect(getChartOptions('nonexistent-chart')).toEqual([])
  })

  it('registerChart adds a new chart type that can be retrieved', () => {
    const mockRenderer = (() => {}) as unknown as ChartRenderer
    const mockOptions = [{ key: 'testOpt', type: ChartOptionType.Boolean, label: 'Test' }]
    registerChart('__test-chart__', mockRenderer, mockOptions)

    expect(listCharts()).toContain('__test-chart__')
    expect(getChart('__test-chart__')).toBe(mockRenderer)
    expect(getChartOptions('__test-chart__')).toEqual(mockOptions)
  })

  it('line-multi has direct labelling option defaulting to auto', () => {
    const options = getChartOptions(ChartType.LineMulti)
    const directLabel = options.find(o => o.key === 'directLabelling')
    expect(directLabel).toBeDefined()
    expect(directLabel!.default).toBe(DirectLabelMode.Auto)
  })

  it('area-stacked does not default directLabelling to auto', () => {
    const options = getChartOptions(ChartType.AreaStacked)
    const directLabel = options.find(o => o.key === 'directLabelling')
    expect(directLabel).toBeDefined()
    expect(directLabel!.default).not.toBe(DirectLabelMode.Auto)
  })

  it('area-stacked has stacked option defaulting to true', () => {
    const options = getChartOptions(ChartType.AreaStacked)
    const opt = options.find(o => o.key === 'stacked')
    expect(opt).toBeDefined()
    expect(opt!.default).toBe(true)
  })

  it('area-stacked has stackPercent option defaulting to false', () => {
    const options = getChartOptions(ChartType.AreaStacked)
    const opt = options.find(o => o.key === 'stackPercent')
    expect(opt).toBeDefined()
    expect(opt!.default).toBe(false)
  })

  it('area-stacked has areaLines option defaulting to true', () => {
    const options = getChartOptions(ChartType.AreaStacked)
    const opt = options.find(o => o.key === 'areaLines')
    expect(opt).toBeDefined()
    expect(opt!.default).toBe(true)
  })

  it('area-stacked has areaSortMode option defaulting to none', () => {
    const options = getChartOptions(ChartType.AreaStacked)
    const opt = options.find(o => o.key === 'areaSortMode')
    expect(opt).toBeDefined()
    expect(opt!.default).toBe(SortMode.None)
  })

  it('area-stacked has areaFillOpacity option', () => {
    const options = getChartOptions(ChartType.AreaStacked)
    const opt = options.find(o => o.key === 'areaFillOpacity')
    expect(opt).toBeDefined()
  })

  it('bar-vertical has legend and legendPosition options', () => {
    const keys = getChartOptions(ChartType.BarVertical).map(o => o.key)
    expect(keys).toContain('legend')
    expect(keys).toContain('legendPosition')
  })

  it('bar-horizontal has directLabelling defaulting to auto, plus legend and legendPosition', () => {
    const options = getChartOptions(ChartType.BarHorizontal)
    const keys = options.map(o => o.key)
    const directLabel = options.find(o => o.key === 'directLabelling')
    expect(directLabel?.default).toBe(DirectLabelMode.Auto)
    expect(keys).toContain('legend')
    expect(keys).toContain('legendPosition')
  })

  it.each([ChartType.BarMulti, ChartType.ColumnStacked, ChartType.BarStacked, ChartType.BarSplit, ChartType.BarGrouped])('%s has barGap option', (chartType) => {
    const keys = getChartOptions(chartType).map(o => o.key)
    expect(keys).toContain('barGap')
  })

  it('area has areaFillOpacity option defaulting to the renderer fill', () => {
    const opt = getChartOptions(ChartType.Area).find(o => o.key === 'areaFillOpacity')
    expect(opt?.default).toBe('0.25')
  })

  it('area-stacked does not have stackMode option', () => {
    const options = getChartOptions(ChartType.AreaStacked)
    const keys = options.map(o => o.key)
    expect(keys).not.toContain('stackMode')
  })

  it.each([ChartType.Line, ChartType.LineMulti, ChartType.Area])('%s does not have valueLabelPosition option', (chartType) => {
    const options = getChartOptions(chartType)
    const keys = options.map(o => o.key)
    expect(keys).not.toContain('valueLabelPosition')
  })

  it.each([ChartType.BarVertical, ChartType.BarHorizontal, ChartType.BarMulti])('%s has valueLabelPosition option', (chartType) => {
    const options = getChartOptions(chartType)
    const keys = options.map(o => o.key)
    expect(keys).toContain('valueLabelPosition')
  })

  it.each([ChartType.Pie, ChartType.Donut])('%s has verticalNumberFormat option', (chartType) => {
    expect(getChartOptions(chartType).map(o => o.key)).toContain('verticalNumberFormat')
  })

  it.each([ChartType.Line, ChartType.LineMulti])('%s has valueLabelPoints and valueLabelEvery options', (chartType) => {
    expect(getChartOptions(chartType).map(o => o.key)).toEqual(expect.arrayContaining(['valueLabelPoints', 'valueLabelEvery']))
  })

  it('column-stacked has showTotal option', () => {
    expect(getChartOptions(ChartType.ColumnStacked).map(o => o.key)).toContain('showTotal')
  })

  it('pie has displayAsPercentage defaulting to true', () => {
    const options = getChartOptions(ChartType.Pie)
    const opt = options.find(o => o.key === 'displayAsPercentage')
    expect(opt).toBeDefined()
    expect(opt!.default).toBe(true)
  })

  it('registers scatter with its mapping, trend and scale options', () => {
    const defs = getChartOptions('scatter')
    const byKey = Object.fromEntries(defs.map(d => [d.key, d]))
    expect(byKey.x.default).toBe('')
    expect(byKey.trend.default).toBe('')
    expect(byKey.showLabels.default).toBe(false)
    expect(byKey.tooltips.default).toBe(true)
    expect(byKey.horizontalScaleType.choices!.map(c => c.value)).toEqual(['linear', 'log', 'symlog'])
    expect(byKey.verticalScaleType.choices!.map(c => c.value)).toEqual(['linear', 'log', 'symlog'])
  })

  it('keeps "log" choices unchanged on other charts', () => {
    const line = getChartOptions('line').find(d => d.key === 'verticalScaleType')!
    expect(line.choices!.map(c => c.value)).toEqual(['linear', 'log'])
  })

  it('registers dot-plot with mapping, arrows and its sort choices', () => {
    const byKey = Object.fromEntries(getChartOptions('dot-plot').map(d => [d.key, d]))
    expect(byKey.dotStyle.default).toBe('dumbbell')
    expect(byKey.dotStyle.choices!.map(c => c.value)).toEqual(['dumbbell', 'range'])
    expect(byKey.low.default).toBe('')
    expect(byKey.high.default).toBe('')
    expect(byKey.arrows.default).toBe('none')
    expect(byKey.arrows.choices!.map(c => c.value)).toEqual(['none', 'forward', 'backward', 'both'])
    expect(byKey.sortMode.default).toBe('value')
    expect(byKey.sortMode.choices!.map(c => c.value)).toEqual(['none', 'value', 'gap', 'change'])
    expect(byKey.sortReverse.default).toBe(false)
    expect(byKey.horizontalScaleType.choices!.map(c => c.value)).toEqual(['linear', 'log'])
    expect(byKey.tooltips.default).toBe(true)
  })

  it('only a map can float its legend in a corner', () => {
    const positionsOf = (type: string) => {
      const def = getChartOptions(type).find(d => d.key === 'legendPosition')!
      return def.choices!.map(c => c.value)
    }
    const sides = ['top', 'bottom', 'left', 'right']
    expect(positionsOf('map')).toEqual([...sides, 'top-left', 'top-right', 'bottom-left', 'bottom-right'])
    expect(positionsOf('donut')).toEqual(sides)
  })

  it('registers map with its view, basemap and layer options', () => {
    const defs = getChartOptions('map')
    const defaults = Object.fromEntries(defs.map(d => [d.key, d.default]))
    expect(defaults).toMatchObject({ legend: true, tooltips: true })
    expect(defaults).toMatchObject({ basemap: 'world-countries', projection: '', crop: 'basemap', tiles: 'none' })
    expect(defaults).toMatchObject({ center: '', zoom: '', fit: '', clip: '', tilt: '0', leaveOff: '' })
    expect(defaults).toMatchObject({ relief: false, buildings: false, scaleBar: false, interactive: false })
    const projection = defs.find(d => d.key === 'projection')!
    expect(projection.choices!.map(c => c.value)).toEqual(['', 'equal-earth', 'natural-earth', 'mercator', 'albers-usa', 'conic-conformal', 'conic-equal-area', 'orthographic'])
  })
})
