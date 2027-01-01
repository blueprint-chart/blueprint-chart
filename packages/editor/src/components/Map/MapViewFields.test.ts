import { mount } from '@vue/test-utils'
import { useDslOutput } from '@/composables/useDslOutput'
import { useDslSync } from '@/composables/useDslSync'
import { useScenes } from '@/stores/scenes'
import { findButton, findCheckbox, openMap } from '@/utils/map/testMap'
import MapViewFields from './MapViewFields.vue'

describe('MapViewFields', () => {
  function open() {
    const { options } = openMap()
    const wrapper = mount(MapViewFields)
    const field = (name: string) => wrapper.find<HTMLInputElement>(`#map-view-${name}`)
    async function type(name: string, text: string) {
      await field(name).setValue(text)
      await field(name).trigger('change')
    }
    return { wrapper, options, field, type }
  }

  it('edits the center, the zoom and the tilt of the active scene', async () => {
    const { options, field, type } = open()
    options.setOption('center', '10,10')
    useScenes().add()
    useScenes().setActive(0)
    await nextTick()
    expect(field('center').element.value).toBe('10, 10')
    await type('center', '48.85, 2.35')
    await type('zoom', '5.5')
    await field('tilt').setValue('45')
    expect(useScenes().scenes.value[0].chartTypeOptions).toEqual({ center: '2.35,48.85', zoom: '5.5', tilt: '45' })
    expect(options.baseOptions.value).toMatchObject({ center: '10,10', zoom: '' })
  })

  it('reads and shows the center latitude first, as the marker search does', async () => {
    const { wrapper, options, field, type } = open()
    expect(wrapper.find('label[for="map-view-center"]').text()).toBe('Center (latitude, longitude)')
    await type('center', '48.85, 2.35')
    expect(options.currentOptions.value.center).toBe('2.35,48.85')
    expect(field('center').element.value).toBe('48.85, 2.35')
    await type('center', '')
    expect(options.currentOptions.value.center).toBe('')
  })

  it('keeps what is set in a scene, even when the scene inherits the same', async () => {
    const { options, field, type } = open()
    options.setOption('zoom', '4')
    useScenes().add()
    useScenes().setActive(0)
    await nextTick()
    await type('zoom', '5')
    await type('zoom', '4')
    await field('tilt').setValue('45')
    await field('tilt').setValue('0')
    expect(useScenes().scenes.value[0].chartTypeOptions).toEqual({ zoom: '4', tilt: '0' })
  })

  it('says why a view typed in the BPC is refused', async () => {
    const { wrapper } = open()
    useDslSync().applyDsl('chart map { basemap = "none" scene { center = "200,95" zoom = "99" } }')
    useScenes().setActive(0)
    await nextTick()
    expect(wrapper.text()).toContain('Enter a latitude and a longitude, such as 48.85, 2.35.')
    expect(wrapper.text()).toContain('Enter a number from 0 to 20.')
  })

  it('refuses a center of the BPC that is valid only in the other order', async () => {
    const { wrapper, options, field } = open()
    options.setOption('center', '10,120')
    await nextTick()
    expect(field('center').element.value).toBe('120, 10')
    expect(wrapper.text()).toContain('Enter a latitude and a longitude, such as 48.85, 2.35.')
  })

  it('refuses what is out of range, and says why', async () => {
    const { wrapper, options, type } = open()
    for (const center of ['10, 200', '95, 10', '10', 'Paris']) {
      await type('center', center)
      expect(wrapper.text()).toContain('Enter a latitude and a longitude, such as 48.85, 2.35.')
    }
    for (const zoom of ['21', '-1', 'close']) {
      await type('zoom', zoom)
      expect(wrapper.text()).toContain('Enter a number from 0 to 20.')
    }
    expect(options.currentOptions.value).toMatchObject({ center: '', zoom: '' })
    await type('zoom', '20')
    expect(wrapper.text()).not.toContain('Enter a number')
    expect(options.currentOptions.value.zoom).toBe('20')
  })

  it('keeps the tilt between 0 and 60', async () => {
    const { wrapper, options, field } = open()
    expect(field('tilt').attributes()).toMatchObject({ min: '0', max: '60' })
    await field('tilt').setValue('45')
    const box = wrapper.find('input[aria-label="Tilt"]')
    await box.setValue('abc')
    expect(options.currentOptions.value.tilt).toBe('45')
    await box.setValue('90')
    expect(options.currentOptions.value.tilt).toBe('60')
  })

  it('drops a refused text when another scene opens', async () => {
    const { field, type } = open()
    useScenes().add()
    await type('zoom', 'close')
    useScenes().setActive(0)
    await nextTick()
    expect(field('zoom').element.value).toBe('')
  })

  it('goes back to the automatic view', async () => {
    const { wrapper, options, type } = open()
    expect(wrapper.find('.map-view-fields__clear').exists()).toBe(false)
    await type('center', '2,48')
    await findButton(wrapper, 'Fit automatically').trigger('click')
    expect(options.currentOptions.value.center).toBe('')
    expect(wrapper.find('.map-view-fields__clear').exists()).toBe(false)
  })

  it('zooms to the data, whatever the view was', async () => {
    const { wrapper, options, type } = open()
    await type('center', '2,48')
    await type('zoom', '5')
    await findCheckbox(wrapper, 'Zoom to data').setValue(true)
    expect(options.currentOptions.value).toMatchObject({ crop: 'data', center: '', zoom: '' })
    expect(useDslOutput().generateDsl()).toContain('crop = "data"')
    await findCheckbox(wrapper, 'Zoom to data').setValue(false)
    expect(useDslOutput().generateDsl()).not.toContain('crop = "data"')
  })

  it.each([['center', '2,48'], ['zoom', '5']])('no longer says it zooms to the data once a %s wins over it', async (name, text) => {
    const { wrapper, type } = open()
    const checkbox = findCheckbox(wrapper, 'Zoom to data')
    await checkbox.setValue(true)
    await type(name, text)
    expect(checkbox.element.checked).toBe(false)
    await findButton(wrapper, 'Fit automatically').trigger('click')
    expect(checkbox.element.checked).toBe(true)
  })

  it('shows the whole map in a scene of a map zoomed to its data', async () => {
    const { wrapper, options } = open()
    options.setOption('crop', 'data')
    useScenes().add()
    useScenes().setActive(0)
    await nextTick()
    const checkbox = findCheckbox(wrapper, 'Zoom to data')
    expect(checkbox.element.checked).toBe(true)
    await checkbox.setValue(false)
    expect(useScenes().scenes.value[0].chartTypeOptions).toEqual({ crop: 'basemap' })
    expect(options.baseOptions.value.crop).toBe('data')
  })

  it('keeps the tilt only for a map with a fixed view', async () => {
    const { wrapper, options, field } = open()
    options.setOption('projection', 'albers-usa')
    await nextTick()
    expect(field('center').exists()).toBe(false)
    expect(field('zoom').exists()).toBe(false)
    expect(field('tilt').exists()).toBe(true)
    expect(wrapper.text()).toContain('This map always shows its whole area.')
  })
})
