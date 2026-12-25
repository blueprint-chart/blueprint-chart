import { flushPromises, mount } from '@vue/test-utils'
import { loadBasemap } from '@blueprint-chart/lib'
import { listLayers } from '@/utils/map/layers'
import { WORLD } from '@/utils/map/testBasemap'
import { findButton, openLayer, optionTexts } from '@/utils/map/testMap'
import MapShapeSection from './MapShapeSection.vue'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, loadBasemap: vi.fn() }
})

const ZONE = JSON.stringify({ type: 'Polygon', coordinates: [[[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]] })
const LINE = JSON.stringify({ type: 'LineString', coordinates: [[0, 0], [10, 10]] })

async function open() {
  const wrapper = mount(MapShapeSection)
  await flushPromises()
  return wrapper
}

async function upload(wrapper: Awaited<ReturnType<typeof open>>, text: string) {
  const input = wrapper.find<HTMLInputElement>('#map-shape-upload')
  const file = { name: 'border.geojson', text: async () => text }
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
  await flushPromises()
}

describe('MapShapeSection', () => {
  beforeEach(() => {
    vi.mocked(loadBasemap).mockReset().mockResolvedValue(WORLD)
  })

  it('highlights a region of the basemap and styles it', async () => {
    const { layer } = openLayer('area')
    const wrapper = await open()
    expect(optionTexts(wrapper, '#map-shape-target')).toContain('Japan')
    await wrapper.find('#map-shape-target').setValue('Japan')
    await wrapper.find('#map-shape-fill').setValue('#ff0000')
    await wrapper.find('#map-shape-opacity').setValue('0.6')
    await wrapper.find('#map-shape-stroke').setValue('#00ff00')
    await wrapper.find('#map-shape-stroke-width').setValue('3')
    await wrapper.find('#map-shape-label').setValue('Here')
    const props = { fill: '#ff0000', opacity: 0.6, stroke: '#00ff00', strokeWidth: 3, label: 'Here' }
    expect(layer.value).toEqual({ kind: 'area', target: 'Japan', props })
  })

  it('draws a line from an uploaded file, which does not replace the basemap', async () => {
    const { layer, options } = openLayer('path')
    const wrapper = await open()
    expect(wrapper.find('#map-shape-target').exists()).toBe(false)
    await upload(wrapper, LINE)
    expect(layer.value.props.geometry).toBe('border')
    expect(wrapper.find<HTMLSelectElement>('#map-shape-geometry').element.value).toBe('border')
    expect(options.currentOptions.value.basemap).toBe('world-countries')
    await findButton(wrapper, 'Dashed').trigger('click')
    expect(layer.value.props.dash).toBe('dashed')
  })

  it('names an area after its uploaded geometry, not after the region it had', async () => {
    const { layer, layers } = openLayer('area', {}, 'Japan')
    const wrapper = await open()
    await upload(wrapper, ZONE)
    expect(layer.value.target).toBeUndefined()
    expect(layer.value.props.geometry).toBe('border')
    const area = listLayers(layers.value).find(({ kind }) => kind === 'area')
    expect(area?.name).toBe('Highlighted area: border')
  })

  it('forgets the file that another one replaces', async () => {
    const { layer, layers } = openLayer('path')
    const wrapper = await open()
    await upload(wrapper, LINE)
    await upload(wrapper, LINE)
    const geometries = layers.value.filter(({ kind }) => kind === 'geometry')
    expect(geometries).toHaveLength(1)
    const [path] = layers.value.filter(({ kind }) => kind === 'path')
    expect(path.props.geometry).toBe(geometries[0].target)
    expect(layer.value).toBe(path)
  })

  it('says when the file cannot be read', async () => {
    const { layers } = openLayer('path')
    const wrapper = await open()
    await upload(wrapper, 'nope')
    expect(wrapper.find('[role="alert"]').text()).toBe('This file is not valid JSON.')
    expect(layers.value.some(({ kind }) => kind === 'geometry')).toBe(false)
  })
})
