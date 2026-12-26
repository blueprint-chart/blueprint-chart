import type { EffectScope } from 'vue'
import { ChartType } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { drawMarkers, point } from '@/utils/map/testPreview'
import { openMap } from '@/utils/map/testMap'
import { useMarkerPlacement } from './useMarkerPlacement'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  const { lonLatOfPixel } = await import('@/utils/map/testPreview')
  return { ...lib, mapLonLatAt: lonLatOfPixel }
})

describe('useMarkerPlacement', () => {
  let scope: EffectScope
  let container: HTMLElement
  let map: ReturnType<typeof openMap>

  const markers = () => map.layers.value.filter(({ kind }) => kind === 'marker')

  function open() {
    return scope.run(() => useMarkerPlacement(ref(container)))!
  }

  beforeEach(() => {
    map = openMap()
    container = drawMarkers([])
    scope = effectScope()
  })

  afterEach(() => scope.stop())

  it('"Place on map" then a click on the preview adds a marker there and selects it', () => {
    const { placing, startPlacing } = open()
    const svg = container.querySelector('svg')!
    point(svg, 'click', 20, 480)
    expect(markers()).toEqual([])

    startPlacing()
    point(svg, 'click', 20, 480)
    expect(markers()).toEqual([{ kind: 'marker', target: 'Marker', props: { at: '2,48' } }])
    expect(map.pickedIndex.value).toBe(map.layers.value.length - 1)
    expect(placing.value).toBe(false)

    startPlacing()
    point(svg, 'click', 30, 480)
    expect(markers().map(({ target }) => target)).toEqual(['Marker', 'Marker 2'])
  })

  it('Escape cancels, and is not seen by the rest of the page', () => {
    const { placing, startPlacing } = open()
    const onKeydown = vi.fn()
    window.addEventListener('keydown', onKeydown)
    const press = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    startPlacing()
    press()
    expect(placing.value).toBe(false)
    expect(onKeydown).not.toHaveBeenCalled()
    press()
    expect(onKeydown).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', onKeydown)
    point(container.querySelector('svg')!, 'click', 20, 480)
    expect(markers()).toEqual([])
  })

  it('keeps waiting after a click on the zoom buttons or out of the map', () => {
    const { placing, startPlacing } = open()
    startPlacing()
    point(container.querySelector('[role="button"]')!, 'click', 20, 480)
    point(container.querySelector('svg')!, 'click', -5, 480)
    expect(markers()).toEqual([])
    expect(placing.value).toBe(true)
  })

  it.each<[string, () => void]>([
    ['the chart is no longer a map', () => {
      useChartConfig().chartType.value = ChartType.BarVertical
    }],
    ['the basemap has no coordinates', () => map.options.setOption('basemap', 'us-states-hex')],
    ['the map is empty', () => {
      useChartConfig().data.value = ''
    }],
  ])('stops when %s', async (_, change) => {
    const { placing, startPlacing } = open()
    startPlacing()
    await nextTick()
    expect(placing.value).toBe(true)
    change()
    await nextTick()
    expect(placing.value).toBe(false)
  })

  it('stops when the preview closes', () => {
    const { placing, startPlacing } = open()
    startPlacing()
    scope.stop()
    expect(placing.value).toBe(false)
  })
})
