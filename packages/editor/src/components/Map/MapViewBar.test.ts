import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { getReaderView, setReaderView } from '@blueprint-chart/lib'
import PreviewChart from '@/components/Preview/PreviewChart.vue'
import { useDslOutput } from '@/composables/useDslOutput'
import { useScenes } from '@/stores/scenes'
import { findButton, openMap } from '@/utils/map/testMap'

describe('MapViewBar', () => {
  let wrapper: VueWrapper
  let map: ReturnType<typeof openMap>

  const canvas = () => wrapper.find<HTMLElement>('.preview-chart').element
  const controls = () => wrapper.find('.bc-map__controls')
  const buttons = () => wrapper.findAll('.map-view-bar button')

  async function settle() {
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve))
  }

  async function pan() {
    setReaderView(canvas(), { center: [2, 48], zoom: 4 })
    await nextTick()
  }

  beforeEach(async () => {
    map = openMap()
    map.options.setOption('basemap', 'none')
    map.options.setOption('projection', 'mercator')
    wrapper = mount(PreviewChart, { attachTo: document.body })
    await settle()
  })

  afterEach(() => {
    useScenes().stopPlayback()
    wrapper.unmount()
  })

  it('panning the preview makes the view bar appear with "Set this view for the scene"', async () => {
    useScenes().add()
    useScenes().setActive(0)
    await settle()
    expect(buttons()).toHaveLength(0)
    await pan()
    expect(findButton(wrapper, 'Set this view for the scene').exists()).toBe(true)
  })

  it('with no scene selected the button reads "Set this view for the chart"', async () => {
    await pan()
    await findButton(wrapper, 'Set this view for the chart').trigger('click')
    await settle()
    expect(map.options.currentOptions.value).toMatchObject({ center: '2,48', zoom: '4' })
    expect(buttons()).toHaveLength(0)
  })

  it('resets the canvas', async () => {
    await pan()
    await findButton(wrapper, 'Reset').trigger('click')
    expect(getReaderView(canvas())).toBeUndefined()
    expect(buttons()).toHaveLength(0)
  })

  it('is announced and its buttons are keyboard reachable', async () => {
    const status = wrapper.find('.map-view-bar [role="status"]')
    expect(status.text()).toBe('')
    await pan()
    expect(status.text()).toBe('The view has changed')
    expect(buttons()).toHaveLength(2)
    expect(buttons().every(button => button.attributes('tabindex') !== '-1')).toBe(true)
    await findButton(wrapper, 'Reset').trigger('click')
    expect(document.activeElement).toBe(canvas())
  })

  it('the preview is pannable even when interactive is off, and "interactive" is not added to the BPC', async () => {
    expect(controls().exists()).toBe(true)
    await pan()
    expect(getReaderView(canvas())).toMatchObject({ center: [2, 48], zoom: 4 })
    expect(map.options.currentOptions.value.interactive).toBe(false)
    expect(useDslOutput().generateDsl()).not.toContain('interactive = true')
  })

  it('a map with a fixed view is only pannable when interactive is on', async () => {
    map.options.setOption('projection', 'albers-usa')
    await settle()
    expect(controls().exists()).toBe(false)
    await pan()
    expect(getReaderView(canvas())).toBeUndefined()

    map.options.setOption('interactive', true)
    await settle()
    expect(controls().exists()).toBe(true)
  })

  it('blocks panning while the scenes play', async () => {
    const { add, startPlayback, stopPlayback } = useScenes()
    add()
    await pan()
    startPlayback(() => ({ autoplay: false, sceneDuration: 3, loop: false }))
    await settle()
    expect(controls().exists()).toBe(false)
    expect(buttons()).toHaveLength(0)
    setReaderView(canvas(), { center: [2, 48], zoom: 4 })
    expect(getReaderView(canvas())).toBeUndefined()

    stopPlayback()
    await settle()
    expect(controls().exists()).toBe(true)
  })
})
