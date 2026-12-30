import { useChartHistory } from '@/stores/chartHistory'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartSession } from '@/stores/chartSession'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useDataTable } from '@/stores/dataTable'
import { useDataTransforms } from '@/stores/dataTransforms'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { useDslOutput } from '@/composables/useDslOutput'
import { useDslSync } from '@/composables/useDslSync'
import { useMapViewOptions } from '@/composables/useMapViewOptions'
import { ChartType, TransformType } from '@blueprint-chart/lib'

// useChartHistory is tightly coupled to provide/inject (useChartConfig,
// useChartTypeOptions, useChartSession).  Instead of testing the composable
// directly we test the pure helper logic that drives it: pushState, undo,
// redo using an extracted in-memory model that mirrors the real
// SessionHistory / stack behaviour.

interface SessionHistory {
  undoStack: string[]
  redoStack: string[]
  currentState: string
}

const MAX_HISTORY = 100

function makeHistory(initial: string): SessionHistory {
  return { undoStack: [], redoStack: [], currentState: initial }
}

function pushState(h: SessionHistory, state: string) {
  if (state === h.currentState) {
    return
  }
  h.undoStack.push(h.currentState)
  if (h.undoStack.length > MAX_HISTORY) {
    h.undoStack.shift()
  }
  h.redoStack.length = 0
  h.currentState = state
}

function undo(h: SessionHistory): string | null {
  if (h.undoStack.length === 0) {
    return null
  }
  h.redoStack.push(h.currentState)
  h.currentState = h.undoStack.pop()!
  return h.currentState
}

function redo(h: SessionHistory): string | null {
  if (h.redoStack.length === 0) {
    return null
  }
  h.undoStack.push(h.currentState)
  h.currentState = h.redoStack.pop()!
  return h.currentState
}

describe('chart history undo/redo logic', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('starts with no undo/redo available', () => {
    const h = makeHistory('state-0')
    expect(h.undoStack).toHaveLength(0)
    expect(h.redoStack).toHaveLength(0)
  })

  it('pushes state onto undo stack', () => {
    const h = makeHistory('state-0')
    pushState(h, 'state-1')
    expect(h.currentState).toBe('state-1')
    expect(h.undoStack).toEqual(['state-0'])
    expect(h.redoStack).toEqual([])
  })

  it('ignores push of identical state', () => {
    const h = makeHistory('state-0')
    pushState(h, 'state-0')
    expect(h.undoStack).toHaveLength(0)
    expect(h.currentState).toBe('state-0')
  })

  it('undo restores previous state', () => {
    const h = makeHistory('state-0')
    pushState(h, 'state-1')
    pushState(h, 'state-2')

    const restored = undo(h)
    expect(restored).toBe('state-1')
    expect(h.currentState).toBe('state-1')
    expect(h.redoStack).toEqual(['state-2'])
  })

  it('undo returns null when nothing to undo', () => {
    const h = makeHistory('state-0')
    expect(undo(h)).toBeNull()
    expect(h.currentState).toBe('state-0')
  })

  it('redo restores undone state', () => {
    const h = makeHistory('state-0')
    pushState(h, 'state-1')
    undo(h)

    const restored = redo(h)
    expect(restored).toBe('state-1')
    expect(h.currentState).toBe('state-1')
    expect(h.undoStack).toEqual(['state-0'])
  })

  it('redo returns null when nothing to redo', () => {
    const h = makeHistory('state-0')
    expect(redo(h)).toBeNull()
  })

  it('new push clears redo stack', () => {
    const h = makeHistory('state-0')
    pushState(h, 'state-1')
    pushState(h, 'state-2')
    undo(h)
    expect(h.redoStack).toHaveLength(1)

    pushState(h, 'state-3')
    expect(h.redoStack).toHaveLength(0)
  })

  it('multiple undo/redo round-trips preserve order', () => {
    const h = makeHistory('A')
    pushState(h, 'B')
    pushState(h, 'C')
    pushState(h, 'D')

    undo(h) // D -> C
    undo(h) // C -> B
    expect(h.currentState).toBe('B')

    redo(h) // B -> C
    expect(h.currentState).toBe('C')

    redo(h) // C -> D
    expect(h.currentState).toBe('D')

    undo(h) // D -> C
    undo(h) // C -> B
    undo(h) // B -> A
    expect(h.currentState).toBe('A')
    expect(undo(h)).toBeNull() // nothing left
  })

  it('caps undo stack at MAX_HISTORY', () => {
    const h = makeHistory('state-0')
    for (let i = 1; i <= MAX_HISTORY + 10; i++) {
      pushState(h, `state-${i}`)
    }
    expect(h.undoStack).toHaveLength(MAX_HISTORY)
    // Oldest entries should have been shifted off
    expect(h.undoStack[0]).toBe('state-10')
  })
})

describe('chart history during scene playback', () => {
  const loopSettings = { autoplay: false, sceneDuration: 1, loop: true }

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function startLoopingScenes() {
    useChartSession().newChart()
    const history = useChartHistory()
    const scenes = useScenes()
    scenes.add()
    scenes.add()
    scenes.update(0, { properties: { title: 'Scene one' } })
    scenes.update(1, { properties: { title: 'Scene two' } })
    await nextTick()
    scenes.startPlayback(() => loopSettings)
    return { history, scenes }
  }

  it('records no step while scenes play, even when looping', async () => {
    const { history } = await startLoopingScenes()

    for (let step = 0; step < 6; step++) {
      vi.advanceTimersByTime(1000)
      await nextTick()
    }

    expect(history.canUndo.value).toBe(false)
  })

  it('records an edit made while scenes play', async () => {
    const { history } = await startLoopingScenes()
    vi.advanceTimersByTime(1000)
    await nextTick()

    useChartConfig().title.value = 'Edited during playback'
    await nextTick()

    expect(history.canUndo.value).toBe(true)
  })

  it('records an edit made once playback stops as a single step', async () => {
    const { history, scenes } = await startLoopingScenes()
    vi.advanceTimersByTime(1000)
    await nextTick()
    scenes.stopPlayback()
    await nextTick()

    const config = useChartConfig()
    config.title.value = 'Edited after playback'
    await nextTick()
    expect(history.canUndo.value).toBe(true)

    history.undo()
    await nextTick()
    expect(history.canUndo.value).toBe(false)
  })
})

describe('chart history overlays', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('undo restores the previous overlays', async () => {
    useChartSession().newChart()
    const history = useChartHistory()
    const config = useChartConfig()
    config.overlays.value = [{ columns: ['A'] }]
    await nextTick()
    config.overlays.value = [{ columns: ['A', 'B'], title: 'Band' }]
    await nextTick()

    history.undo()
    await nextTick()

    expect(config.overlays.value).toEqual([{ columns: ['A'] }])
  })
})

describe('chart history of scenes', () => {
  const VIEW = { center: '2,48', zoom: '3' }

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  async function openMapWithScene() {
    const session = useChartSession()
    session.newChart()
    const history = useChartHistory()
    const config = useChartConfig()
    const scenes = useScenes()
    useMapLayers()
    await nextTick()
    config.chartType.value = ChartType.Map
    await nextTick()
    scenes.add()
    scenes.setActive(0)
    await nextTick()
    return { session, history, config, scenes, scene: () => scenes.scenes.value[0] }
  }

  it('undoes and redoes the view of a scene, not the type of the chart', async () => {
    const { history, config, scene } = await openMapWithScene()
    useMapViewOptions().setView(VIEW)
    await nextTick()

    history.undo()
    await nextTick()
    expect(config._base.chartType.value).toBe(ChartType.Map)
    expect(scene().chartTypeOptions).toBeUndefined()

    history.redo()
    await nextTick()
    expect(config._base.chartType.value).toBe(ChartType.Map)
    expect(scene().chartTypeOptions).toEqual(VIEW)
  })

  it('undoes and redoes the title of a scene, not the title of the chart', async () => {
    const { history, config, scene } = await openMapWithScene()
    config.title.value = 'Scene title'
    await nextTick()

    history.undo()
    await nextTick()
    expect(scene().properties).toBeUndefined()

    history.redo()
    await nextTick()
    expect(scene().properties).toEqual({ title: 'Scene title' })
    expect(config._base.title.value).toBe('')
  })

  it('undoes and redoes the type of a scene, with the options it carries over', async () => {
    const { history, config, scenes, scene } = await openMapWithScene()
    scenes.setActive(-1)
    useChartTypeOptions().setOption('legend', false)
    await nextTick()
    scenes.setActive(0)
    config.chartType.value = ChartType.BarVertical
    await nextTick()
    const typed = { ...scene() }

    history.undo()
    await nextTick()
    expect(scene()).not.toHaveProperty('chartType')
    expect(scene().chartTypeOptions).toBeUndefined()

    history.redo()
    await nextTick()
    expect(scene()).toEqual(typed)
    expect(config._base.chartType.value).toBe(ChartType.Map)
  })

  it('undoes the colors of a scene and keeps its transforms', async () => {
    const { history, config, scenes, scene } = await openMapWithScene()
    const transforms = [{ id: '0', type: TransformType.Parse, config: {} }]
    config.colorizes.value = [{ target: 'A', color: 'red' }]
    await nextTick()
    scenes.update(0, { transforms })

    history.undo()
    await nextTick()
    expect(scene().colorizes).toBeUndefined()
    expect(scene().transforms).toEqual(transforms)
    expect(config._base.colorizes.value).toEqual([])
  })

  it('records no step when a scene is added, selected or removed', async () => {
    const { history, config, scenes } = await openMapWithScene()
    config.title.value = 'Scene title'
    await nextTick()
    scenes.setActive(-1)
    await nextTick()
    scenes.remove(0)
    await nextTick()

    history.undo()
    await nextTick()
    expect(config._base.chartType.value).toBe(ChartType.BarVertical)
    expect(history.canUndo.value).toBe(false)
  })

  it('keeps a scene added since the undone edit', async () => {
    const { history, scenes } = await openMapWithScene()

    history.undo()
    await nextTick()
    expect(scenes.scenes.value).toHaveLength(1)
  })

  it('never gives a scene the changes of another one when its chart is opened again', async () => {
    const { session, history, config, scenes } = await openMapWithScene()
    const titles = () => scenes.scenes.value.map(({ properties }) => properties?.title)
    async function reopen() {
      session.save()
      const id = session.sessionId.value
      session.prepareNew()
      await nextTick()
      session.load(id)
      await nextTick()
    }
    scenes.add()
    scenes.add()
    const names = ['One', 'Two', 'Three']
    names.forEach((title, index) => scenes.update(index, { properties: { title } }))
    await nextTick()
    await reopen()
    config.title.value = 'Chart title'
    await nextTick()
    scenes.remove(0)
    await nextTick()
    await reopen()

    history.undo()
    await nextTick()
    expect(config._base.title.value).toBe('')
    expect(titles()).toEqual(['Two', 'Three'])
  })

  describe('edited as code', () => {
    it('undoes and redoes the removal of the data in the table too', async () => {
      const { history } = await openMapWithScene()
      const { rows, sourceFormat } = useDataTable()
      const { applyDsl } = useDslSync()
      applyDsl('chart map { data { "France" = 5 } }')
      await nextTick()
      applyDsl('chart map { }')
      await nextTick()
      expect(rows.value).toEqual([])

      history.undo()
      await nextTick()
      expect(rows.value).toEqual([['France', '5']])
      expect(sourceFormat.value).toBe('bpc')

      history.redo()
      await nextTick()
      expect(rows.value).toEqual([])
    })

    async function writeCode(title: string, sceneTitles: string[]) {
      const blocks = sceneTitles.map(sceneTitle => `scene { title = "${sceneTitle}" }`)
      const code = `chart map { title = "${title}" regions { } ${blocks.join(' ')} }`
      const result = useDslSync().applyDsl(code)
      expect(result.success).toBe(true)
      await nextTick()
    }

    async function openCode(sceneTitles: string[]) {
      const { history, config, scenes } = await openMapWithScene()
      await writeCode('Chart', sceneTitles)
      const titles = () => scenes.scenes.value.map(({ properties }) => properties?.title)
      return { history, config, titles }
    }

    it.each([
      ['removed', ['Two', 'Three']],
      ['inserted', ['Zero', 'One', 'Two', 'Three']],
    ])('never gives a scene the changes of another one when a scene is %s', async (_change, sceneTitles) => {
      const { history, config, titles } = await openCode(['One', 'Two', 'Three'])
      await writeCode('Edited', ['One', 'Two', 'Three'])
      await writeCode('Edited', sceneTitles)

      history.undo()
      await nextTick()
      expect(titles()).toEqual(sceneTitles)
      expect(config._base.title.value).toBe('Chart')

      history.redo()
      await nextTick()
      expect(titles()).toEqual(sceneTitles)
      expect(config._base.title.value).toBe('Edited')
    })

    it('undoes a change made to the code of a scene', async () => {
      const { history, titles } = await openCode(['One', 'Two'])
      await writeCode('Chart', ['One', 'Second'])

      history.undo()
      await nextTick()
      expect(titles()).toEqual(['One', 'Two'])
    })

    it('undoes the last title change of a scene when the one before it is removed', async () => {
      const { history, titles } = await openCode(['One', 'Two', 'Three'])
      await writeCode('Chart', ['One', 'Two', 'Last'])
      await writeCode('Chart', ['Two', 'Last'])

      history.undo()
      await nextTick()
      expect(titles()).toEqual(['Two', 'Three'])
    })
  })

  describe('with a scene added at the end of the code', () => {
    async function addSceneInCode(sceneCode = 'scene { title = "Added" }') {
      const { compact, generateDsl } = useDslOutput()
      compact.value = true
      const code = generateDsl()
      const end = code.lastIndexOf('}')
      const result = useDslSync().applyDsl(`${code.slice(0, end)}${sceneCode}\n}`)
      expect(result.success).toBe(true)
      await nextTick()
    }

    it('undoes the last title change of a scene that was there before', async () => {
      const { history, config, scenes, scene } = await openMapWithScene()
      config.colorizes.value = [{ target: 'A', color: 'red' }]
      config.title.value = 'First'
      await nextTick()
      config.title.value = 'Second'
      await nextTick()
      scenes.update(0, { transforms: [{ id: 'step', type: TransformType.Parse, config: { column: 'A' } }] })
      await nextTick()
      await addSceneInCode()

      history.undo()
      await nextTick()
      expect(scene().properties).toEqual({ title: 'First' })
      expect(scenes.scenes.value).toHaveLength(2)
    })

    it('undoes the last title change of a scene when the chart title has quotes', async () => {
      const { history, config, scene } = await openMapWithScene()
      config._base.title.value = 'Sales of "A"'
      await nextTick()
      config.title.value = 'First'
      await nextTick()
      config.title.value = 'Second'
      await nextTick()
      await addSceneInCode()

      history.undo()
      await nextTick()
      expect(scene().properties).toEqual({ title: 'First' })
    })

    it('records no step when the code only leaves out default options', async () => {
      const { session } = await openMapWithScene()
      session.save()
      const id = session.sessionId.value
      setActivePinia(createPinia())
      const history = useChartHistory()
      useChartSession().load(id)
      await nextTick()
      expect(Object.keys(useChartTypeOptions().store.map)).not.toHaveLength(0)
      await addSceneInCode()

      expect(history.canUndo.value).toBe(false)
    })

    it('keeps the undone steps when the code only leaves out default options', async () => {
      const { history, config, scenes } = await openMapWithScene()
      scenes.setActive(-1)
      useChartTypeOptions().setOption('legend', true)
      await nextTick()
      config.title.value = 'Chart'
      await nextTick()
      history.undo()
      await nextTick()
      await addSceneInCode()

      expect(history.canRedo.value).toBe(true)
    })

    it('records a single step for a real change that also leaves out default options', async () => {
      const { history, config, scenes } = await openMapWithScene()
      scenes.setActive(-1)
      useChartTypeOptions().setOption('legend', true)
      await nextTick()
      await addSceneInCode('title = "Chart"')
      expect(config._base.title.value).toBe('Chart')

      history.undo()
      await nextTick()
      expect(config._base.title.value).toBe('')
      expect(config._base.chartType.value).toBe(ChartType.Map)
    })
  })

  it('undoes the change of the right scene after the scenes are reordered', async () => {
    const { history, config, scenes } = await openMapWithScene()
    const titles = () => scenes.scenes.value.map(({ properties }) => properties?.title)
    scenes.add()
    scenes.update(1, { properties: { title: 'Two' } })
    await nextTick()
    config.title.value = 'One'
    await nextTick()
    scenes.reorder(0, 1)
    await nextTick()
    expect(titles()).toEqual(['Two', 'One'])

    history.undo()
    await nextTick()
    expect(titles()).toEqual(['Two', undefined])
  })

  it('keeps what a scene changes when its chart is opened again', async () => {
    const { session, history, config, scenes, scene } = await openMapWithScene()
    config.title.value = 'Scene title'
    await nextTick()
    scenes.setActive(-1)
    config.title.value = 'Chart title'
    await nextTick()
    session.save()
    const id = session.sessionId.value
    session.prepareNew()
    await nextTick()
    session.load(id)
    await nextTick()

    history.undo()
    await nextTick()
    expect(config._base.title.value).toBe('')
    expect(scene().properties).toEqual({ title: 'Scene title' })
  })
})

describe('chart history of transforms', () => {
  const DATA = 'data { series = "2020" "A" = 1 "B" = 2 }'
  const TRANSPOSED = `chart bar-vertical { ${DATA} transform transpose { } }`

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  async function writeCode(code: string) {
    const { success } = useDslSync().applyDsl(code)
    expect(success).toBe(true)
    await nextTick()
  }

  async function openTransposed() {
    useChartSession().newChart()
    const history = useChartHistory()
    await nextTick()
    await writeCode(TRANSPOSED)
    return history
  }

  function stepTypes() {
    return useDataTransforms().steps.value.map(({ type }) => type)
  }

  it('undoes and redoes the removal of the data with its transforms', async () => {
    const history = await openTransposed()
    await writeCode('chart map { }')
    expect(stepTypes()).toEqual([])

    history.undo()
    await nextTick()
    expect(stepTypes()).toEqual([TransformType.Transpose])
    expect(useDataTable().rows.value).toEqual([['A', '1'], ['B', '2']])

    history.redo()
    await nextTick()
    expect(stepTypes()).toEqual([])
  })

  it('undoes the removal of a transform alone', async () => {
    const history = await openTransposed()
    await writeCode(`chart bar-vertical { ${DATA} }`)

    history.undo()
    await nextTick()
    expect(stepTypes()).toEqual([TransformType.Transpose])
  })

  it.each([
    ['another number of columns', 'series = "2021","2022" "C" = 3,4'],
    ['another column name', 'series = "2021" "A" = 1 "B" = 2'],
  ])('gives a restored transform its own table after data with %s', async (_change, data) => {
    const history = await openTransposed()
    await writeCode(`chart bar-vertical { data { ${data} } }`)

    history.undo()
    await nextTick()
    const { columns, rows } = useDataTable()
    expect(stepTypes()).toEqual([TransformType.Transpose])
    expect(columns.value).toEqual(['label', '2020'])
    expect(rows.value).toEqual([['A', '1'], ['B', '2']])
  })

  it('records no step when the same transforms get new ids', async () => {
    const history = await openTransposed()
    const { steps, hydrate } = useDataTransforms()
    const renumbered = steps.value.map(step => ({ ...step, id: '9' }))
    hydrate(renumbered)
    await nextTick()

    history.undo()
    await nextTick()
    expect(stepTypes()).toEqual([])
  })

  it('restores the transforms of the chart while those of a scene are edited', async () => {
    const history = await openTransposed()
    await writeCode(`chart bar-vertical { ${DATA} }`)
    const transforms = useDataTransforms()
    transforms.enterScene([{ id: '1', type: TransformType.Sort, config: {} }])
    await nextTick()

    history.undo()
    await nextTick()
    expect(stepTypes()).toEqual([TransformType.Sort])
    transforms.exitScene()
    expect(stepTypes()).toEqual([TransformType.Transpose])
  })
})

describe('chart history of typed text', () => {
  const PAUSE_MS = 5000

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function setTitle(title: string) {
    useChartConfig().title.value = title
    await nextTick()
    vi.advanceTimersByTime(200)
  }

  async function typeTitle(title: string, from = '') {
    for (let length = from.length + 1; length <= title.length; length++) {
      await setTitle(title.slice(0, length))
    }
  }

  async function openChart() {
    useChartSession().newChart()
    const history = useChartHistory()
    await setTitle('First')
    vi.advanceTimersByTime(PAUSE_MS)
    return { history, config: useChartConfig() }
  }

  it('undoes and redoes in one step the letters typed over a title', async () => {
    const { history, config } = await openChart()
    await typeTitle('Second')

    history.undo()
    await nextTick()
    expect(config.title.value).toBe('First')

    history.redo()
    await nextTick()
    expect(config.title.value).toBe('Second')
  })

  it('undoes in one step the letters typed in the empty title of a scene', async () => {
    const { history, config } = await openChart()
    const scenes = useScenes()
    scenes.add()
    scenes.setActive(0)
    await nextTick()
    await typeTitle('Scene')

    history.undo()
    await nextTick()
    expect(scenes.scenes.value[0].properties).toBeUndefined()
    expect(config._base.title.value).toBe('First')
  })

  it('undoes in one step the letters deleted from a title', async () => {
    const { history, config } = await openChart()
    await setTitle('Firs')
    await setTitle('Fir')

    history.undo()
    await nextTick()
    expect(config.title.value).toBe('First')
  })

  it('keeps the letters typed before a pause', async () => {
    const { history, config } = await openChart()
    await typeTitle('One')
    vi.advanceTimersByTime(PAUSE_MS)
    await typeTitle('One two', 'One')

    history.undo()
    await nextTick()
    expect(config.title.value).toBe('One')
  })

  it('keeps the letters typed in another field', async () => {
    const { history, config } = await openChart()
    await typeTitle('One')
    config.byline.value = 'B'
    await nextTick()
    config.byline.value = 'By'
    await nextTick()

    history.undo()
    await nextTick()
    expect(config.byline.value).toBe('')
    expect(config.title.value).toBe('One')
  })

  it('records a letter typed right after an undo as its own step', async () => {
    const { history, config } = await openChart()
    await typeTitle('Second')
    history.undo()
    await nextTick()
    await setTitle('First!')
    expect(history.canRedo.value).toBe(false)

    history.undo()
    await nextTick()
    expect(config.title.value).toBe('First')
  })

  it('leaves nothing to undo when a typed letter is deleted', async () => {
    const { history, config } = await openChart()
    await setTitle('First!')
    await setTitle('First')

    history.undo()
    await nextTick()
    expect(config.title.value).toBe('')
  })

  it('records a letter typed after a deleted one', async () => {
    const { history, config } = await openChart()
    await setTitle('First!')
    await setTitle('First')
    await setTitle('First?')

    history.undo()
    await nextTick()
    expect(config.title.value).toBe('First')
  })
})
