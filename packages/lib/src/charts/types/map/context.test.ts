import { describe, expect, it } from 'vitest'
import type { ChartOptions } from '../../types'
import { findMapLegend, isExplorable, orderedMapLayers, raiseLayerGroup, registerMapLayer, registerMapLegend } from './context'
import { flatContext } from './test-helpers'

describe('isExplorable', () => {
  const isMapExplorable = (options: ChartOptions) => isExplorable(flatContext([], options))

  it('is true on a page, also for a thumbnail with controls', () => {
    expect(isMapExplorable({})).toBe(true)
    expect(isMapExplorable({ frame: null, interactive: true })).toBe(true)
  })

  it('is false for a thumbnail', () => {
    expect(isMapExplorable({ frame: null })).toBe(false)
  })

  it('is false for an export', () => {
    const ctx = flatContext([], { interactive: true })
    const container = document.createElement('div')
    container.dataset.bcStatic = ''
    container.append(ctx.svg)
    expect(isExplorable(ctx)).toBe(false)
  })
})

describe('registerMapLayer', () => {
  it('lists the layers in ascending order, each kind once', () => {
    const draw = () => {}
    registerMapLayer('top', draw, 30)
    registerMapLayer('moved', draw, 40)
    registerMapLayer('bottom', draw, 10, true)
    registerMapLayer('moved', draw, 20)
    expect(orderedMapLayers()).toEqual([
      { kind: 'bottom', draw, order: 10, always: true },
      { kind: 'moved', draw, order: 20, always: false },
      { kind: 'top', draw, order: 30, always: false },
    ])
  })
})

describe('registerMapLegend', () => {
  it('finds the legend of a kind of layer', () => {
    const draw = () => {}
    registerMapLegend('regions', draw)
    expect(findMapLegend('regions')).toBe(draw)
    expect(findMapLegend('symbols')).toBeUndefined()
  })
})

describe('raiseLayerGroup', () => {
  it('adds a group the pointer goes through', () => {
    const { overlay } = flatContext([])
    const group = raiseLayerGroup(overlay, 'bc-map__dots', false)!
    expect(overlay.lastElementChild).toBe(group)
    expect(group.getAttribute('class')).toBe('bc-map__dots')
    expect(group.getAttribute('pointer-events')).toBe('none')
  })

  it('raises the group of the previous scene, even for an empty layer', () => {
    const { overlay } = flatContext([])
    const carried = raiseLayerGroup(overlay, 'bc-map__dots', false)
    raiseLayerGroup(overlay, 'bc-map__lines', false)
    expect(raiseLayerGroup(overlay, 'bc-map__dots', true)).toBe(carried)
    expect(overlay.lastElementChild).toBe(carried)
    expect(overlay.childElementCount).toBe(2)
  })

  it('adds no group for an empty layer', () => {
    const { overlay } = flatContext([])
    expect(raiseLayerGroup(overlay, 'bc-map__dots', true)).toBeUndefined()
    expect(overlay.childElementCount).toBe(0)
  })
})
