import { LAYER_KINDS } from '@blueprint-chart/lib'
import { EDITABLE_KINDS, listLayers } from './layers'

const WITHOUT_ROW = ['geometry', 'pattern']
const LAYERS = LAYER_KINDS.map(kind => ({ kind, props: {} }))

describe('map layers of the panel', () => {
  it('lists every kind of layer but those that draw nothing by themselves', () => {
    const listed = listLayers(LAYERS).map(({ kind }) => kind)
    const expected = LAYER_KINDS.filter(kind => !WITHOUT_ROW.includes(kind))
    expect(new Set(listed)).toEqual(new Set(expected))
  })

  it('lists the layers from back to front', () => {
    const listed = listLayers(LAYERS).map(({ kind }) => kind)
    expect(listed).toEqual(['regions', 'area', 'path', 'symbols', 'marker', 'inset'])
  })

  it('offers every kind it lists but the markers, in the order of the list', () => {
    const offered = EDITABLE_KINDS.map(({ kind }) => kind)
    expect(offered).toEqual(['regions', 'symbols', 'area', 'path', 'inset'])
  })
})
