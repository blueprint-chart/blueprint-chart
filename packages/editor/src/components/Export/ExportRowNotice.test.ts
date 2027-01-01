import { flushPromises, mount } from '@vue/test-utils'
import { ChartType, loadRowNotices } from '@blueprint-chart/lib'
import { useDslOutput } from '@/composables/useDslOutput'
import { useChartConfig } from '@/stores/chartConfig'
import { useScenes } from '@/stores/scenes'
import { findCheckbox, openMap } from '@/utils/map/testMap'
import ExportDownloadPanel from './ExportDownloadPanel.vue'
import ExportEmbedPanel from './ExportEmbedPanel.vue'
import ExportRowNotice from './ExportRowNotice.vue'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  const nameUnknown = async ({ labels }: { labels: string[] }) => labels.includes('Atlantis') ? [NOTICE] : []
  return { ...lib, loadRowNotices: vi.fn(nameUnknown) }
})

const NOTICE = '1 row not matched: Atlantis'
const ATLANTIS = '"Atlantis" = 1'
const SWITCH = 'Show this to readers'

async function openPanel(component: typeof ExportRowNotice | typeof ExportEmbedPanel | typeof ExportDownloadPanel = ExportRowNotice) {
  const wrapper = mount(component)
  await flushPromises()
  return wrapper
}

function addScene(override: Parameters<ReturnType<typeof useScenes>['update']>[1]) {
  const { scenes, add, update } = useScenes()
  add()
  update(scenes.value.length - 1, override)
}

describe('ExportRowNotice', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.mocked(loadRowNotices).mockClear()
    openMap()
  })

  it.each([
    ['embed', ExportEmbedPanel],
    ['download', ExportDownloadPanel],
  ])('warns about the rows left out in the %s panel', async (_, panel) => {
    useChartConfig()._base.data.value = ATLANTIS
    const wrapper = await openPanel(panel)
    expect(wrapper.find('.export-row-notice').text()).toContain(NOTICE)
  })

  it('says nothing when every row is on the map', async () => {
    const wrapper = await openPanel()
    expect(loadRowNotices).toHaveBeenCalled()
    expect(wrapper.find('.export-row-notice').exists()).toBe(false)
  })

  it('checks nothing for another type of chart', async () => {
    useChartConfig().chartType.value = ChartType.Line
    useChartConfig()._base.data.value = ATLANTIS
    await openPanel()
    expect(loadRowNotices).not.toHaveBeenCalled()
  })

  it('warns about the rows of a scene that is not on screen, once', async () => {
    addScene({ data: ATLANTIS })
    addScene({})
    const wrapper = await openPanel()
    expect(wrapper.findAll('li').map(item => item.text())).toEqual([NOTICE])
  })

  it('hides the notice from readers in the whole chart, and stays to show it again', async () => {
    addScene({ data: ATLANTIS })
    useScenes().setActive(0)
    const wrapper = await openPanel()
    const { generateDsl } = useDslOutput()
    expect(findCheckbox(wrapper, SWITCH).element.checked).toBe(true)

    await findCheckbox(wrapper, SWITCH).setValue(false)
    await flushPromises()
    expect(generateDsl().match(/rowNotice = \w+/g)).toEqual(['rowNotice = false'])
    expect(findCheckbox(wrapper, SWITCH).element.checked).toBe(false)
    expect(wrapper.text()).toContain(NOTICE)

    await findCheckbox(wrapper, SWITCH).setValue(true)
    expect(generateDsl().match(/rowNotice = \w+/g)).toEqual(['rowNotice = true'])
  })

  it('hides the notice of a map that comes after another type of chart', async () => {
    useChartConfig()._base.chartType.value = ChartType.Line
    addScene({ chartType: ChartType.Map, data: ATLANTIS })
    const wrapper = await openPanel()
    await findCheckbox(wrapper, SWITCH).setValue(false)
    expect(useDslOutput().generateDsl().match(/rowNotice = \w+/g)).toEqual(['rowNotice = false'])
    expect(findCheckbox(wrapper, SWITCH).element.checked).toBe(false)
  })

  it('also changes a scene with a choice of its own', async () => {
    addScene({ data: ATLANTIS, chartTypeOptions: { rowNotice: true } })
    const wrapper = await openPanel()
    await findCheckbox(wrapper, SWITCH).setValue(false)
    expect(useScenes().scenes.value[0].chartTypeOptions?.rowNotice).toBe(false)
  })
})
