import { describe, expect, it } from 'vitest'
import type { ChartOptions } from '../../types'
import { layersOf, parseLonLat, readMapConfig } from './config'

describe('readMapConfig', () => {
  it('reads view and defaults', () => {
    const config = readMapConfig({ basemap: 'world-countries', center: '10,15', zoom: '4', tilt: '30' } as ChartOptions)
    expect(config.view).toEqual({ center: [10, 15], zoom: 4, fit: undefined, crop: 'basemap', clip: undefined, tilt: 30 })
    expect(config.projection).toBe('equal-earth')
    expect(readMapConfig({} as ChartOptions).basemap).toBe('world-countries')
  })

  it('treats the empty registry defaults as unset', () => {
    const { view, projection } = readMapConfig({ projection: '', center: '', zoom: '', fit: '', clip: '', tilt: '' })
    expect(view).toEqual({ center: undefined, zoom: undefined, fit: undefined, crop: 'basemap', clip: undefined, tilt: 0 })
    expect(projection).toBe('equal-earth')
  })

  it('keeps an explicit zoom of 0', () => {
    expect(readMapConfig({ zoom: '0' }).view.zoom).toBe(0)
  })

  it.each(['-5000', '-1', '21', '40', '5000'])('ignores an out of range zoom of %s', (zoom) => {
    expect(readMapConfig({ zoom }).view.zoom).toBeUndefined()
  })

  it.each([['-10', 0], ['61', 60], ['90', 60], ['steep', 0]])('reads a tilt of %s as %d', (tilt, expected) => {
    expect(readMapConfig({ tilt }).view.tilt).toBe(expected)
  })

  it('reads the choices and ignores unknown ones', () => {
    const chosen = readMapConfig({ projection: 'mercator', crop: 'data', tiles: 'dark' })
    expect(chosen).toMatchObject({ projection: 'mercator', view: { crop: 'data' }, tiles: 'dark' })
    const unknown = readMapConfig({ projection: 'flat', crop: 'nope', tiles: 'nope' })
    expect(unknown).toMatchObject({ projection: 'equal-earth', view: { crop: 'basemap' }, tiles: 'none' })
  })

  it.each([
    ['on its own', {}, 'conic-equal-area'],
    ['over street tiles', { tiles: 'light' }, 'mercator'],
    ['over the relief', { relief: true }, 'mercator'],
    ['over street tiles, with a chosen projection', { tiles: 'light', projection: 'equal-earth' }, 'equal-earth'],
  ] as [string, ChartOptions, string][])('picks the projection of a hosted country %s', (_, options, projection) => {
    expect(readMapConfig({ basemap: 'gb:CAN-ADM1', ...options }).projection).toBe(projection)
  })

  it('turns the extras off by default', () => {
    const extras = { tiles: 'none', relief: false, buildings: false, scaleBar: false, interactive: false, layers: [] }
    expect(readMapConfig({})).toMatchObject(extras)
  })

  it('names the rows left out by default', () => {
    expect(readMapConfig({}).rowNotice).toBe(true)
  })
})

describe('parseLonLat', () => {
  it('rejects junk', () => {
    expect(parseLonLat('abc')).toBeUndefined()
    expect(parseLonLat('200,95')).toBeUndefined()
    expect(parseLonLat('2.35,')).toBeUndefined()
    expect(parseLonLat('1,2,3')).toBeUndefined()
    expect(parseLonLat(12)).toBeUndefined()
    expect(parseLonLat(undefined)).toBeUndefined()
    expect(parseLonLat('2.35, 48.85')).toEqual([2.35, 48.85])
  })
})

describe('layersOf', () => {
  it('keeps the visible layers of one kind, in order', () => {
    const layers = [
      { kind: 'marker', target: 'A', props: {} },
      { kind: 'regions', props: {} },
      { kind: 'marker', target: 'B', props: { visible: 'false' } },
      { kind: 'marker', target: 'C', props: { visible: 'true' } },
    ]
    const markers = layersOf(readMapConfig({ layers }), 'marker')
    expect(markers.map(layer => layer.target)).toEqual(['A', 'C'])
  })
})
