import { EditorView } from '@codemirror/view'
import { flushPromises, mount } from '@vue/test-utils'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartHistory } from '@/stores/chartHistory'
import { useChartSession } from '@/stores/chartSession'
import { useDataTable } from '@/stores/dataTable'
import ChartEditDsl from './ChartEditDsl.vue'

const BROKEN = 'chart map {\n  title = "Broken map"\n  region { }\n  data {\n    "France" = 5\n  }\n}'
const FIXED = BROKEN.replace('region', 'regions')

describe('the code editor of a chart opened with a syntax error', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function openBroken() {
    const id = useChartSession().createFromUnparsed(BROKEN)
    const history = useChartHistory()
    const wrapper = mount(ChartEditDsl, { attachTo: document.body })
    await flushPromises()
    const view = EditorView.findFromDOM(wrapper.element as HTMLElement)!

    async function write(code: string) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } })
      vi.advanceTimersByTime(200)
      await flushPromises()
    }

    const readStored = () => localStorage.getItem(`blueprint-chart:${id}`)
    return { history, readStored, wrapper, write }
  }

  it('stores the code that is still broken, and the chart once it is fixed', async () => {
    const { readStored, wrapper, write } = await openBroken()
    await write(`${BROKEN}\n`)
    expect(readStored()).toBe(`${BROKEN}\n`)

    await write(FIXED)
    expect(readStored()).toContain('regions {')
    expect(useChartConfig().title.value).toBe('Broken map')
    wrapper.unmount()
  })

  it('does not undo the fix into an empty chart', async () => {
    const { history, readStored, wrapper, write } = await openBroken()
    await write(FIXED)
    expect(history.canUndo.value).toBe(false)

    await write(FIXED.replace('Broken map', 'Map'))
    history.undo()
    await flushPromises()
    expect(history.canUndo.value).toBe(false)
    expect(readStored()).toContain('title = "Broken map"')
    expect(readStored()).toContain('"France" = 5')
    wrapper.unmount()
  })

  it('does not undo new data into an empty chart', async () => {
    const { history, readStored, wrapper } = await openBroken()
    const { loadBpc, serialize } = useDataTable()
    loadBpc('"Japan" = 7')
    useChartConfig().data.value = serialize()
    await flushPromises()

    expect(readStored()).toContain('"Japan" = 7')
    expect(history.canUndo.value).toBe(false)
    wrapper.unmount()
  })
})
