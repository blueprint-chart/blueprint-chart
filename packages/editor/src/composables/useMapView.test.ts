import type { EffectScope } from 'vue'
import { getReaderView, setReaderView } from '@blueprint-chart/lib'
import { useDslOutput } from '@/composables/useDslOutput'
import { useDslSync } from '@/composables/useDslSync'
import { useScenes } from '@/stores/scenes'
import { openMap } from '@/utils/map/testMap'
import { useChartPreview } from './useChartPreview'
import { useMapView } from './useMapView'

describe('useMapView', () => {
  let scope: EffectScope
  let container: HTMLElement
  let map: ReturnType<typeof openMap>
  let view: ReturnType<typeof useMapView>

  const optionsOf = (index: number) => useScenes().scenes.value[index].chartTypeOptions
  const dsl = () => useDslOutput().generateDsl()

  /** Lets the preview render, then the composable see what it drew. */
  async function settle() {
    await nextTick()
    await new Promise(resolve => setTimeout(resolve))
  }

  function preview() {
    container = document.createElement('div')
    document.body.replaceChildren(container)
    scope = effectScope()
    view = scope.run(() => {
      const target = ref(container)
      useChartPreview(target, { interactive: ref(true) })
      return useMapView(target)
    })!
  }

  async function open() {
    localStorage.clear()
    map = openMap()
    map.options.setOption('basemap', 'none')
    map.options.setOption('projection', 'mercator')
    preview()
    await settle()
  }

  function pan(center: [number, number] = [2.123456, 48.987654], zoom = 4.26) {
    setReaderView(container, { center, zoom })
  }

  beforeEach(open)
  afterEach(() => scope.stop())

  it('is pending once the canvas has moved', () => {
    expect(view.pending.value).toBeUndefined()
    pan()
    expect(view.pending.value).toMatchObject({ zoom: 4.26 })
  })

  it('saves center (4 decimals) and zoom (1 decimal) to the chart when no scene is active', async () => {
    pan()
    view.saveView()
    await settle()
    expect(map.options.currentOptions.value).toMatchObject({ center: '2.1235,48.9877', zoom: '4.3' })
    expect(view.pending.value).toBeUndefined()
    expect(dsl()).toContain('center = "2.1235,48.9877"\n  zoom = "4.3"')
  })

  it('saves to the active scene only', async () => {
    const { add, setActive } = useScenes()
    map.options.setOption('center', '10,10')
    add()
    add()
    setActive(1)
    map.options.setOption('zoom', '6')
    setActive(0)
    await settle()
    pan()
    view.saveView()
    await settle()
    expect(optionsOf(0)).toEqual({ center: '2.1235,48.9877', zoom: '4.3', tilt: '0' })
    expect(optionsOf(1)).toEqual({ zoom: '6' })
    expect(map.options.baseOptions.value.center).toBe('10,10')
    expect(view.pending.value).toBeUndefined()
  })

  describe('a scene saved with the zoom it inherits', () => {
    const saved = { center: '20,30', zoom: '4', tilt: '0' }

    async function frameScene(index: number, center: [number, number], zoom: number) {
      useScenes().setActive(index)
      await settle()
      pan(center, zoom)
      view.saveView()
      await settle()
    }

    async function frameTwoScenes() {
      useScenes().add()
      useScenes().add()
      await frameScene(0, [10, 10], 4)
      await frameScene(1, [20, 30], 4)
    }

    it('keeps its view when an earlier scene is framed again', async () => {
      await frameTwoScenes()
      await frameScene(0, [10, 10], 6)
      expect(optionsOf(0)).toMatchObject({ zoom: '6' })
      expect(optionsOf(1)).toEqual(saved)
      useScenes().setActive(1)
      expect(map.options.currentOptions.value).toMatchObject(saved)
    })

    it('keeps its view when an earlier scene fits automatically', async () => {
      await frameTwoScenes()
      useScenes().setActive(0)
      view.clearView()
      expect(optionsOf(1)).toEqual(saved)
    })

    it('keeps its view when the zoom and the tilt of the chart change', async () => {
      map.options.setOption('zoom', '4')
      useScenes().add()
      await frameScene(0, [20, 30], 4)
      useScenes().setActive(-1)
      map.options.setOption('zoom', '7')
      map.options.setOption('tilt', '40')
      expect(optionsOf(0)).toEqual(saved)
    })

    it('has its whole view in the BPC, which is read back', async () => {
      await frameTwoScenes()
      const source = dsl()
      const lastScene = source.split('scene {').at(-1)
      expect(lastScene).toMatch(/center = "20,30"\s+zoom = "4"\s+tilt = "0"/)
      useDslSync().applyDsl(source)
      expect(optionsOf(1)).toEqual(saved)
    })
  })

  it('keeps the zoom of a very small map in the range the map accepts', async () => {
    map.options.setOption('zoom', '0')
    await settle()
    pan([1, 1], -2)
    view.saveView()
    expect(map.options.currentOptions.value.zoom).toBe('0')
  })

  it('reset returns the canvas to the saved view', () => {
    map.options.setOption('center', '10,10')
    pan()
    view.resetView()
    expect(getReaderView(container)).toBeUndefined()
    expect(view.pending.value).toBeUndefined()
    expect(map.options.currentOptions.value.center).toBe('10,10')
  })

  it('clear removes center and zoom, also of a scene loaded from its BPC', async () => {
    const source = 'chart map { basemap = "none" projection = "mercator" marker "Paris" { at = "2,48" } scene "One" { center = "1,2" zoom = 5 tilt = 30 } }'
    useDslSync().applyDsl(source)
    useScenes().setActive(0)
    await settle()
    pan()
    view.clearView()
    await settle()
    expect(view.pending.value).toBeUndefined()
    expect(optionsOf(0)).toEqual({ tilt: '30' })
    expect(dsl()).not.toMatch(/center|zoom/)
  })

  it('clear overrides the view a scene inherits, which would come back otherwise', () => {
    map.options.setOption('center', '10,10')
    useScenes().add()
    useScenes().setActive(0)
    view.clearView()
    expect(optionsOf(0)).toEqual({ center: '' })
  })

  it('selecting another scene clears the pending view and shows that scene\'s view', async () => {
    const { add, setActive } = useScenes()
    add()
    pan()
    expect(view.pending.value).toBeDefined()
    setActive(0)
    await settle()
    expect(view.pending.value).toBeUndefined()
    expect(getReaderView(container)).toBeUndefined()
  })

  it('has nothing to save for a projection with a fixed view', async () => {
    map.options.setOption('projection', 'albers-usa')
    await settle()
    pan([-98, 39], 6)
    expect(getReaderView(container)).toBeDefined()
    expect(view.pending.value).toBeUndefined()
  })
})
