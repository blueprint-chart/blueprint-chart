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

  describe('beside what the map shows', () => {
    const BAR_WIDTH = 260
    const BAR_HEIGHT = 40

    interface Screen {
      width: number
      /** Of the SVG, under the title. */
      mapTop: number
      legend: DOMRect
      controls: DOMRect
      previewTop?: number
    }

    function stubLayout({ width, mapTop, legend, controls, previewTop = 0 }: Screen) {
      const boxes: [string, DOMRect][] = [
        ['preview-chart', new DOMRect(0, previewTop, width, 500)],
        ['bc-map', new DOMRect(0, mapTop, width, 400)],
        ['bc-map__legend', legend],
        ['bc-map__controls', controls],
        ['map-view-bar', new DOMRect((width - BAR_WIDTH) / 2, 0, BAR_WIDTH, BAR_HEIGHT)],
      ]
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const box = boxes.find(([name]) => this.classList.contains(name))
        return box?.[1] ?? new DOMRect()
      })
    }

    afterEach(() => {
      vi.restoreAllMocks()
    })

    const desktop: Screen = { width: 640, mapTop: 0, legend: new DOMRect(0, 0, 600, 24), controls: new DOMRect(596, 48, 32, 104) }
    const phone: Screen = { width: 325, mapTop: 60, legend: new DOMRect(0, 60, 310, 70), controls: new DOMRect(217, 424, 104, 32) }

    it.each<[string, Screen]>([
      ['a legend at the top, on desktop', desktop],
      ['a title and a legend on two lines, on a phone', phone],
      ['a legend in a corner', { ...phone, legend: new DOMRect(12, 72, 120, 90) }],
      ['buttons in a row at the top', { ...phone, legend: new DOMRect(0, 420, 310, 24), controls: new DOMRect(209, 72, 104, 32) }],
      ['no legend', { ...desktop, mapTop: 60, legend: new DOMRect() }],
    ])('covers neither the title, the legend nor the zoom buttons: %s', async (_, screen) => {
      stubLayout(screen)
      await pan()
      await settle()
      const bar = wrapper.find<HTMLElement>('.map-view-bar').element
      const top = parseFloat(bar.style.top)
      const left = (screen.width - BAR_WIDTH) / 2
      expect(top).toBeGreaterThanOrEqual(screen.mapTop)
      expect(top + BAR_HEIGHT).toBeLessThanOrEqual(screen.mapTop + 400)
      for (const box of [screen.legend, screen.controls]) {
        const isBeside = box.right <= left || box.left >= left + BAR_WIDTH
        const isAboveOrBelow = box.bottom <= top || box.top >= top + BAR_HEIGHT
        expect(isBeside || isAboveOrBelow).toBe(true)
      }
    })

    it('stays on the map beside a legend as tall as the map', async () => {
      stubLayout({ ...phone, legend: new DOMRect(0, 60, 120, 395) })
      await pan()
      await settle()
      const bar = wrapper.find<HTMLElement>('.map-view-bar').element
      const top = parseFloat(bar.style.top)
      expect(top).toBeGreaterThanOrEqual(phone.mapTop)
      expect(top + BAR_HEIGHT).toBeLessThanOrEqual(phone.mapTop + 400)
    })

    it('is placed from its own parent when the preview is further down the page', async () => {
      const PAGE_TOP = 150
      const PARENT_PADDING = 16
      const mapTop = PAGE_TOP + 60
      const legend = new DOMRect(0, mapTop, 310, 70)
      stubLayout({ ...phone, mapTop, legend, previewTop: PAGE_TOP })
      vi.spyOn(canvas(), 'offsetTop', 'get').mockReturnValue(PARENT_PADDING)
      await pan()
      await settle()
      const bar = wrapper.find<HTMLElement>('.map-view-bar').element
      const gap = 8
      expect(bar.style.top).toBe(`${PARENT_PADDING + 60 + 70 + gap}px`)
    })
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
