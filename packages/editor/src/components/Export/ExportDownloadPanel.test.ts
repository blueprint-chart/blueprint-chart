import { mount } from '@vue/test-utils'
import { useChartConfig } from '@/stores/chartConfig'
import { useScenes } from '@/stores/scenes'
import { openMap } from '@/utils/map/testMap'
import ExportDownloadPanel from './ExportDownloadPanel.vue'

const SCENE = '.export-download-panel__scene'

describe('ExportDownloadPanel', () => {
  beforeEach(() => {
    openMap()
    useChartConfig()._base.title.value = 'Rates'
  })

  it('names the scene that the pictures show', async () => {
    const { add, update, setActive } = useScenes()
    add()
    add()
    update(1, { properties: { title: 'Rates in Asia' } })
    const wrapper = mount(ExportDownloadPanel)
    expect(wrapper.find(SCENE).text()).toContain('PNG and SVG show scene 1 of 3 only: “Rates”.')
    setActive(1)
    await nextTick()
    expect(wrapper.find(SCENE).text()).toContain('PNG and SVG show scene 3 of 3 only: “Rates in Asia”.')
    expect(wrapper.find(SCENE).text()).toContain('BPC holds them all.')
  })

  it('numbers a scene without a title', () => {
    useChartConfig()._base.title.value = ''
    useScenes().add()
    const wrapper = mount(ExportDownloadPanel)
    expect(wrapper.find(SCENE).text()).toContain('PNG and SVG show scene 1 of 2 only.')
  })

  it('says nothing about scenes for a chart without any', () => {
    const wrapper = mount(ExportDownloadPanel)
    expect(wrapper.find(SCENE).exists()).toBe(false)
  })
})
