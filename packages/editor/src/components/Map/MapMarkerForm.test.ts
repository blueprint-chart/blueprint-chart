import { mount } from '@vue/test-utils'
import { findButton, openLayer } from '@/utils/map/testMap'
import MapMarkerForm from './MapMarkerForm.vue'

describe('MapMarkerForm', () => {
  it('edits style, icon, color, size, label position and callout', async () => {
    const { layer } = openLayer('marker', { at: '2,48' }, 'Paris')
    const wrapper = mount(MapMarkerForm)
    expect(wrapper.find('.map-icon-picker').exists()).toBe(false)
    await findButton(wrapper, 'Icon').trigger('click')
    await findButton(wrapper, 'Train').trigger('click')
    await wrapper.find('#map-marker-color').setValue('#c0392b')
    await wrapper.find('#map-marker-size').setValue('10')
    await wrapper.find('#map-marker-label-position').setValue('NE')
    await wrapper.find('#map-marker-callout').setValue('true')
    expect(layer.value.props).toEqual({ at: '2,48', style: 'icon', icon: 'train', color: '#c0392b', size: 10, labelPosition: 'NE', callout: 'true' })

    await wrapper.find('#map-marker-label-position').setValue('auto')
    await wrapper.find('#map-marker-callout').setValue('auto')
    expect(layer.value.props).not.toHaveProperty('labelPosition')
    expect(layer.value.props).not.toHaveProperty('callout')
  })

  it('renaming a marker keeps its properties and rejects a duplicate name', async () => {
    const { layer, layers, addLayer } = openLayer('marker', { at: '2,48', color: 'red' }, 'Paris')
    addLayer('marker', 'Rome')
    const wrapper = mount(MapMarkerForm)
    const name = wrapper.find<HTMLInputElement>('#map-marker-name')
    const rename = (text: string) => name.setValue(text)
    await rename(' Lutetia ')
    expect(layer.value).toEqual({ kind: 'marker', target: 'Lutetia', props: { at: '2,48', color: 'red' } })
    expect(name.element.value).toBe('Lutetia')

    await rename('Rome')
    expect(layer.value.target).toBe('Lutetia')
    expect(wrapper.text()).toContain('Another marker has this name.')
    await rename(' ')
    expect(layer.value.target).toBe('Lutetia')
    expect(wrapper.text()).toContain('Enter a name.')
    expect(layers.value).toHaveLength(3)
  })

  it('forgets a rejected name when another marker takes the same position', async () => {
    const { layers } = openLayer('marker', {}, 'Paris')
    const wrapper = mount(MapMarkerForm)
    const name = wrapper.find<HTMLInputElement>('#map-marker-name')
    await name.setValue(' ')
    layers.value = layers.value.map(layer => layer.target === 'Paris' ? { ...layer, target: 'Rome' } : layer)
    await nextTick()
    expect(name.element.value).toBe('Rome')
    expect(wrapper.text()).not.toContain('Enter a name.')
  })

  it('does not rename on the way to a longer name', async () => {
    const { layer } = openLayer('marker', {}, 'Paris')
    const wrapper = mount(MapMarkerForm)
    const name = wrapper.find<HTMLInputElement>('#map-marker-name')
    name.element.value = 'P'
    await name.trigger('input')
    expect(layer.value.target).toBe('Paris')
    await name.trigger('change')
    expect(layer.value.target).toBe('P')
  })
})
