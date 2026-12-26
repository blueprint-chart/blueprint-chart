import type { LayerConfig } from '@blueprint-chart/lib'
import { joinOverrides, overrideLayer, splitOverrides } from './sceneLayers'

const path = (props: LayerConfig['props'] = {}): LayerConfig => ({ kind: 'path', props })
const symbols = (props: LayerConfig['props'] = {}): LayerConfig => ({ kind: 'symbols', props })

describe('scene layers', () => {
  const inherited = [symbols({ size: 'Total' }), path({ label: 'North' }), path({ label: 'South' })]

  it('keeps an empty block before the one of the second layer of a kind, as the map pairs them by position', () => {
    const own = overrideLayer(inherited, [], 2, 'visible', 'false', 'true')
    expect(own).toEqual([path(), path({ visible: 'false' })])
    expect(splitOverrides(inherited, own)).toEqual([symbols(), path(), path({ visible: 'false' })])
    expect(overrideLayer(inherited, own, 2, 'visible', 'true', 'true')).toEqual([])
  })

  it('leaves the other overrides and the layers the scene adds alone', () => {
    const added: LayerConfig = { kind: 'area', target: 'Mali', props: {} }
    const own = overrideLayer(inherited, [added, symbols({ size: 'Rate' })], 0, 'visible', 'false', 'true')
    expect(own).toEqual([symbols({ size: 'Rate', visible: 'false' }), added])
  })

  it('joins back what it splits', () => {
    const own = [symbols({ size: 'Rate' }), path(), path({ label: 'Border' }), path({ label: 'New' })]
    const overrides = splitOverrides(inherited, own)
    expect(joinOverrides(overrides, inherited.length)).toEqual(own)
  })
})
