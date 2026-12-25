import { mount } from '@vue/test-utils'
import { openMap } from '@/utils/map/testMap'
import MapLayerAddMenu from './MapLayerAddMenu.vue'

async function open() {
  const wrapper = mount(MapLayerAddMenu, { global: { stubs: { teleport: true } }, attachTo: document.body })
  await wrapper.find('button').trigger('click')
  await vi.waitFor(() => expect(wrapper.find('.dropdown-item').exists()).toBe(true))
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof open>>

function disabledItems(wrapper: Wrapper): string[] {
  const disabled = wrapper.findAll('.dropdown-item').filter(item => item.classes('disabled'))
  return disabled.map(item => item.text())
}

describe('MapLayerAddMenu', () => {
  it('the add menu offers Regions, Symbols, Highlighted area, Line and Inset, and disables the ones that exist once (regions, symbols, inset)', async () => {
    const { addLayer, removeLayer } = openMap()
    const wrapper = await open()
    const items = wrapper.findAll('.dropdown-item').map(item => item.text())
    expect(items).toEqual(['Regions', 'Symbols', 'Highlighted area', 'Line', 'Inset'])
    expect(disabledItems(wrapper)).toEqual(['Regions'])

    for (const kind of ['symbols', 'area', 'path', 'inset']) {
      addLayer(kind)
    }
    await nextTick()
    expect(disabledItems(wrapper)).toEqual(['Regions', 'Symbols', 'Inset'])
    removeLayer('regions')
    await nextTick()
    expect(disabledItems(wrapper)).toEqual(['Symbols', 'Inset'])

    const area = wrapper.findAll('.dropdown-item').find(item => item.text() === 'Highlighted area')!
    await area.trigger('click')
    expect(wrapper.emitted('add')).toEqual([['area']])
    wrapper.unmount()
  })

  it('cannot add regions to a map without a basemap', async () => {
    const { options, removeLayer } = openMap()
    removeLayer('regions')
    options.setOption('basemap', 'none')
    const wrapper = await open()
    expect(disabledItems(wrapper)).toEqual(['Regions'])
    wrapper.unmount()
  })
})
