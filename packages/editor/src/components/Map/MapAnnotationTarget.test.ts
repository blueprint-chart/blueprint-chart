import { flushPromises, mount } from '@vue/test-utils'
import { loadBasemap, type Basemap } from '@blueprint-chart/lib'
import { WORLD } from '@/utils/map/testBasemap'
import { findButton, openMap, optionTexts } from '@/utils/map/testMap'
import MapAnnotationTarget from './MapAnnotationTarget.vue'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, loadBasemap: vi.fn() }
})

const LABELS = ['France', 'Japan']
const WORLD_NAMES = ['France', 'Greece', 'Iran', 'Iraq', 'Japan', 'Niger', 'Nigeria']

function withNames(names: string[]): Basemap {
  const features = names.map((name, index) => {
    const id = `0100${index}`
    return { ...WORLD.features[0], properties: { id, name, fips: id } }
  })
  return { ...WORLD, features }
}

describe('MapAnnotationTarget', () => {
  let map: ReturnType<typeof openMap>

  async function open(target = 'France') {
    const wrapper = mount(MapAnnotationTarget, {
      props: {
        'modelValue': target,
        'labels': LABELS,
        'onUpdate:modelValue': (modelValue: string) => wrapper.setProps({ modelValue }),
      },
      attachTo: document.body,
    })
    await flushPromises()
    return wrapper
  }

  beforeEach(() => {
    vi.mocked(loadBasemap).mockReset().mockResolvedValue(WORLD)
    map = openMap()
  })

  afterEach(() => {
    document.body.replaceChildren()
  })

  it('lists every region of the basemap, with or without data', async () => {
    const wrapper = await open()
    expect(optionTexts(wrapper, 'select')).toEqual(WORLD_NAMES)
    await wrapper.find('select').setValue('Niger')
    expect(wrapper.emitted('update:modelValue')).toEqual([['Niger']])
  })

  it.each([
    ['FRA', 'FRA'],
    ['2.35,48.85', '48.85, 2.35'],
  ])('shows a target that is not the name of a region (%s)', async (target, text) => {
    const wrapper = await open(target)
    expect(optionTexts(wrapper, 'select')).toEqual([...WORLD_NAMES, text])
    expect(wrapper.find('select').element.value).toBe(target)
  })

  it('targets regions by id when their name is shared or missing', async () => {
    const counties = withNames(['Lee', 'Orange', 'Lee', ''])
    vi.mocked(loadBasemap).mockResolvedValue(counties)
    const wrapper = await open('Orange')
    const options = wrapper.findAll('option').map(option => [option.element.value, option.text()])
    expect(options).toEqual([
      ['01003', '01003'],
      ['01000', 'Lee (01000)'],
      ['01002', 'Lee (01002)'],
      ['Orange', 'Orange'],
    ])
  })

  it('lists the data labels when the basemap cannot be loaded', async () => {
    vi.mocked(loadBasemap).mockRejectedValue(new Error('offline'))
    const wrapper = await open()
    expect(optionTexts(wrapper, 'select')).toEqual(LABELS)
  })

  it('takes a place by its coordinates, latitude first as typed and longitude first as written', async () => {
    const wrapper = await open()
    await findButton(wrapper, 'Use a place').trigger('click')
    expect(wrapper.text()).not.toContain('Place on map')
    await wrapper.find('input[type="search"]').setValue('48.85, 2.35')
    await wrapper.find('.map-place-search__results__item__place').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')).toEqual([['2.35,48.85']])
    expect(wrapper.find('select').element.value).toBe('2.35,48.85')
    expect(wrapper.find('input[type="search"]').exists()).toBe(false)
    expect(document.activeElement).toBe(findButton(wrapper, 'Use a place').element)
  })

  it('takes no place on a tile grid', async () => {
    map.options.setOption('basemap', 'us-states-hex')
    const wrapper = await open()
    expect(wrapper.text()).not.toContain('Use a place')
  })
})
