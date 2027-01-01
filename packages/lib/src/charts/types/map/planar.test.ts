import { describe, expect, it } from 'vitest'
import type { ChartOptions, LayerConfig } from '../../types'
import { readMapConfig } from './config'
import { toPlanarConfig } from './planar'

type Props = LayerConfig['props']

function layer(kind: string, props: Props = {}): LayerConfig {
  return { kind, props }
}

function planarConfigOf(options: ChartOptions) {
  const config = readMapConfig(options)
  return toPlanarConfig(config)
}

describe('toPlanarConfig', () => {
  it('keeps what stands on the regions, without a notice', () => {
    const layers = [layer('regions'), layer('symbols'), layer('area', { regions: 'FRA' }), layer('pattern')]
    const { config, notices } = planarConfigOf({ layers })
    expect(config.layers).toEqual(layers)
    expect(notices).toEqual([])
  })

  it.each([
    ['Markers', layer('marker', { at: '2,48' })],
    ['Insets', layer('inset')],
    ['Paths', layer('path')],
    ['Areas with a geometry', layer('area', { geometry: 'zone' })],
    ['Symbols placed by coordinates', layer('symbols', { at: 'lonlat' })],
    ['Symbols placed by coordinates', layer('symbols', { at: 'place' })],
  ])('leaves out what needs coordinates: %s, %j', (subject, left) => {
    const regions = layer('regions')
    const { config, notices } = planarConfigOf({ layers: [regions, left] })
    expect(config.layers).toEqual([regions])
    expect(notices).toEqual([`${subject} need a geographic basemap`])
  })

  it('turns off the tiles, the relief, the buildings and the tilt, and keeps the rest of the view', () => {
    const { config } = planarConfigOf({ tiles: 'light', relief: true, buildings: true, tilt: '30', fit: 'FRA' })
    expect(config).toMatchObject({ tiles: 'none', relief: false, buildings: false, view: { tilt: 0, fit: 'FRA' } })
  })

  it.each([
    ['Relief needs', { relief: true }],
    ['Tilt needs', { tilt: '30' }],
    ['Buildings need', { buildings: true }],
  ])('says "%s" for a subject alone', (start, options) => {
    const { notices } = planarConfigOf(options)
    expect(notices).toEqual([`${start} a geographic basemap`])
  })

  it('names everything left out once, in a single message', () => {
    const layers = [layer('marker'), layer('marker'), layer('path')]
    const { notices } = planarConfigOf({ layers, relief: true })
    expect(notices).toEqual(['Markers, paths and relief need a geographic basemap'])
  })

  it('leaves out a hidden layer without a notice', () => {
    const { config, notices } = planarConfigOf({ layers: [layer('marker', { visible: 'false' })] })
    expect(config.layers).toEqual([])
    expect(notices).toEqual([])
  })
})
