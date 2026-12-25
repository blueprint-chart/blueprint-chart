import { flushPromises, mount } from '@vue/test-utils'
import MapBasemapUpload from './MapBasemapUpload.vue'

const square = (west: number) => ({
  type: 'Polygon',
  coordinates: [[[west, 0], [west, 1], [west + 1, 1], [west + 1, 0], [west, 0]]],
})
const point = { type: 'Point', coordinates: [2, 48] }
const line = { type: 'LineString', coordinates: [[2, 48], [3, 49]] }

function collection(...geometries: unknown[]): string {
  const features = geometries.map((geometry, i) => ({ type: 'Feature', properties: { name: `Area ${i}` }, geometry }))
  return JSON.stringify({ type: 'FeatureCollection', features })
}

function fileOf(content: string, name = 'communes.geojson') {
  const file = new File([content], name)
  return Object.assign(file, { text: vi.fn(() => Promise.resolve(content)) })
}

describe('MapBasemapUpload', () => {
  let frames: FrameRequestCallback[]

  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function paint() {
    await flushPromises()
    frames.splice(0).forEach(callback => callback(0))
    await flushPromises()
  }

  async function drop(file: File) {
    const wrapper = mount(MapBasemapUpload)
    await wrapper.find('.map-basemap-upload__zone').trigger('drop', { dataTransfer: { files: [file] } })
    return wrapper
  }

  async function upload(file: File) {
    const wrapper = await drop(file)
    await paint()
    await paint()
    return wrapper
  }

  it('emits the geometry under the file name without its extension', async () => {
    const wrapper = await upload(fileOf(collection(square(0), square(3))))
    const [[imported]] = wrapper.emitted<[{ name: string, topojson: string }]>('imported')!
    expect(imported.name).toBe('communes')
    expect(JSON.parse(imported.topojson).type).toBe('Topology')
  })

  it('reads a file picked with the file input', async () => {
    const wrapper = mount(MapBasemapUpload)
    const input = wrapper.find<HTMLInputElement>('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [fileOf(collection(square(0)))] })
    await input.trigger('change')
    await paint()
    await paint()
    expect(wrapper.emitted('imported')).toHaveLength(1)
  })

  it('shows the busy state for a painted frame before importing', async () => {
    const wrapper = await drop(fileOf(collection(square(0))))
    await paint()
    expect(wrapper.text()).toContain('Reading the file…')
    expect(wrapper.emitted('imported')).toBeUndefined()
    await paint()
    expect(wrapper.text()).not.toContain('Reading the file…')
    expect(wrapper.emitted('imported')).toHaveLength(1)
  })

  it('shows the feature count, the simplified size and any warning from the import', async () => {
    const wrapper = await upload(fileOf(collection(square(0), square(3), null)))
    const result = wrapper.find('.map-basemap-upload__result').text()
    expect(result).toMatch(/2 regions, \d+(\.\d)? KB/)
    expect(result).toContain('1 feature without a shape was left out.')
  })

  it.each([
    ['{"hello":"world"}', 'This file is not GeoJSON or TopoJSON.'],
    ['not json', 'This file is not valid JSON.'],
  ])('shows the import error for %s and emits nothing', async (content, message) => {
    const wrapper = await upload(fileOf(content))
    expect(wrapper.find('[role="alert"]').text()).toBe(message)
    expect(wrapper.emitted('imported')).toBeUndefined()
  })

  it.each([
    ['points', [point]],
    ['lines', [line]],
    ['points and lines', [point, line]],
  ])('a file of %s is refused as a basemap with an explanation', async (_, geometries) => {
    const wrapper = await upload(fileOf(collection(...geometries)))
    expect(wrapper.find('[role="alert"]').text()).toBe('This file only has points or lines. A basemap needs areas, such as countries or districts.')
    expect(wrapper.emitted('imported')).toBeUndefined()
  })

  it('accepts areas mixed with points', async () => {
    const wrapper = await upload(fileOf(collection(square(0), point)))
    expect(wrapper.emitted('imported')).toHaveLength(1)
  })

  it('refuses a file above 25 MB without reading it', async () => {
    const file = fileOf('{}')
    Object.defineProperty(file, 'size', { value: 25_000_001 })
    const wrapper = await upload(file)
    expect(wrapper.find('[role="alert"]').text()).toBe('This file is larger than 25 MB. Simplify it first.')
    expect(file.text).not.toHaveBeenCalled()
  })

  it('reports a file the browser cannot read', async () => {
    const file = fileOf('{}')
    file.text.mockRejectedValue(new Error('gone'))
    const wrapper = await upload(file)
    expect(wrapper.find('[role="alert"]').text()).toBe('This file could not be read.')
  })
})
